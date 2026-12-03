// Phone <-> computer sync through a private GitHub repo, with no server of our own.
//
// Repo layout:
//   decks/<deckId>.json      one file per deck: { deck, cards }
//   reviews/<deviceId>.json  one file per device: that device's review log
//
// Each device only ever writes its own reviews file, so review logs never
// conflict. Deck files can be edited from several devices; those are merged
// card by card (newest edit wins) and retried if GitHub reports a conflict.
//
// The token is a fine-grained personal access token limited to that one repo
// (Contents: read and write). It is kept in this browser's localStorage.

import * as store from './store.js';

const API = 'https://api.github.com';
const CONFIG_KEY = 'syncConfig';

let config = JSON.parse(localStorage.getItem(CONFIG_KEY) || 'null');
let busy = false;
let again = false;
let timer = null;
const listeners = new Set();

export const status = {
  state: config ? 'idle' : 'off', // off | idle | syncing | error
  lastSync: Number(localStorage.getItem('lastSync')) || null,
  error: null,
};

export function getConfig() {
  return config;
}

export function setConfig(c) {
  config = c;
  if (c) localStorage.setItem(CONFIG_KEY, JSON.stringify(c));
  else localStorage.removeItem(CONFIG_KEY);
  setStatus(c ? 'idle' : 'off');
}

export function onChange(fn) {
  listeners.add(fn);
}

function setStatus(state, error = null) {
  status.state = state;
  status.error = error;
  for (const fn of listeners) fn({ type: 'status' });
}

// ---- GitHub API -------------------------------------------------------------

async function gh(method, path, body, cfg = config) {
  const res = await fetch(`${API}/repos/${cfg.owner}/${cfg.repo}${path}`, {
    method,
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    let msg = res.statusText;
    try {
      msg = (await res.json()).message || msg;
    } catch {}
    const err = new Error(`GitHub ${res.status}: ${msg}`);
    err.status = res.status;
    throw err;
  }
  return res.status === 204 ? {} : res.json();
}

function b64encode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function b64decode(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

async function listDir(dir) {
  const r = await gh('GET', `/contents/${dir}`);
  return Array.isArray(r) ? r : [];
}

// Read by blob sha: works for files over 1 MB, and blobs never change, so
// nothing can be stale.
async function readBlob(sha) {
  const blob = await gh('GET', `/git/blobs/${sha}`);
  return JSON.parse(b64decode(blob.content));
}

async function writeFile(path, obj, sha, message) {
  const r = await gh('PUT', `/contents/${path}`, {
    message,
    content: b64encode(JSON.stringify(obj, null, 1)),
    ...(sha ? { sha } : {}),
  });
  return r.content.sha;
}

// Write a file; if someone else changed it meanwhile, merge theirs in and retry.
async function writeMerged(path, makePayload, mergeRemote, sha, message) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await writeFile(path, makePayload(), sha, message);
    } catch (e) {
      if (e.status !== 409 && e.status !== 422) throw e;
      const meta = await gh('GET', `/contents/${path}`);
      if (meta) {
        await mergeRemote(await readBlob(meta.sha));
        sha = meta.sha;
      } else {
        sha = undefined;
      }
    }
  }
  throw new Error('Kept hitting conflicts; try syncing again.');
}

// ---- public API ---------------------------------------------------------------

export async function testConnection(cfg) {
  const repo = await gh('GET', '', null, cfg);
  if (!repo) throw new Error('Repo not found, or the token cannot see it.');
  if (repo.permissions && !repo.permissions.push) {
    throw new Error('The token can read this repo but not write to it. Give it Contents: Read and write.');
  }
  return { private: repo.private, fullName: repo.full_name };
}

// Debounced sync after local changes.
export function schedule(delay = 15000) {
  if (!config) return;
  clearTimeout(timer);
  timer = setTimeout(syncNow, delay);
}

export async function syncNow() {
  if (!config) return;
  clearTimeout(timer);
  if (busy) {
    again = true;
    return;
  }
  busy = true;
  setStatus('syncing');
  try {
    const changed = await runSync();
    status.lastSync = Date.now();
    localStorage.setItem('lastSync', String(status.lastSync));
    setStatus('idle');
    if (changed) for (const fn of listeners) fn({ type: 'data' });
  } catch (e) {
    console.error(e);
    setStatus('error', e.message || String(e));
  } finally {
    busy = false;
    if (again) {
      again = false;
      schedule(1000);
    }
  }
}

async function runSync() {
  const shas = (await store.getMeta('syncShas')) || {};
  let changed = false;

  // Decks: pull changed files, then push decks with local changes.
  const deckFiles = (await listDir('decks')).filter((f) => f.name.endsWith('.json'));
  const remoteDeckIds = new Set();
  for (const f of deckFiles) {
    remoteDeckIds.add(f.name.slice(0, -5));
    if (shas[f.path] === f.sha) continue;
    if (await store.mergeDeckPayload(await readBlob(f.sha))) changed = true;
    shas[f.path] = f.sha;
  }
  for (const d of [...store.data.decks.values()]) {
    if (!d.dirty && remoteDeckIds.has(d.id)) continue;
    const path = `decks/${d.id}.json`;
    const updatedAt = store.data.decks.get(d.id).updatedAt;
    shas[path] = await writeMerged(
      path,
      () => store.deckPayload(d.id),
      async (remote) => {
        if (await store.mergeDeckPayload(remote)) changed = true;
      },
      shas[path],
      `Update deck: ${d.name}`,
    );
    await store.markDeckClean(d.id, updatedAt);
  }

  // Reviews: pull every device's log, then push ours if it changed.
  const reviewFiles = (await listDir('reviews')).filter((f) => f.name.endsWith('.json'));
  for (const f of reviewFiles) {
    if (shas[f.path] === f.sha) continue;
    const remote = await readBlob(f.sha);
    if (await store.mergeReviews(remote.reviews || [])) changed = true;
    shas[f.path] = f.sha;
  }
  const myPath = `reviews/${store.deviceId()}.json`;
  const seq = store.currentReviewSeq();
  const syncedSeq = (await store.getMeta('syncedReviewSeq')) || 0;
  const haveRemote = reviewFiles.some((f) => f.path === myPath);
  if (seq !== syncedSeq || (!haveRemote && store.ownReviews().length)) {
    shas[myPath] = await writeMerged(
      myPath,
      () => ({ format: 'repaso-reviews', version: 1, device: store.deviceId(), deviceLabel: deviceLabel(), reviews: store.ownReviews() }),
      async (remote) => {
        if (await store.mergeReviews(remote.reviews || [])) changed = true;
      },
      shas[myPath],
      `Reviews from ${deviceLabel()}`,
    );
    await store.setMeta('syncedReviewSeq', seq);
  }

  await store.setMeta('syncShas', shas);
  return changed;
}

function deviceLabel() {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad/i.test(ua)) return 'iOS';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Mac/i.test(ua)) return 'Mac';
  return 'browser';
}
