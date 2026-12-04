// In-memory copy of everything in IndexedDB, plus the merge rules sync uses.
//
// Data model:
//   deck   { id, name, description, updatedAt, deleted?, dirty?,
//            topics?, sourceVersion? }   (library decks: topic list, file version)
//   card   { id, deckId, front, back, key?, topic?, order, updatedAt, deleted? }
//   review { id, cardId, rating, ts, device, void? }
//
// Progress is never stored as "card X is due Friday". It is an append-only log
// of reviews; each card's schedule is recomputed by replaying its log. That is
// what makes phone/computer sync conflict-free: logs from both devices are
// merged by review id, and the replay gives the same answer everywhere.
// Undo marks a review `void` instead of deleting it, so a merge can't bring
// an undone review back.
//
// `dirty` on a deck is local-only (never uploaded): it means this device has
// changes to that deck the sync repo doesn't have yet.

import * as db from './db.js';

export const data = {
  decks: new Map(),
  cards: new Map(),
  reviews: new Map(),
};

// cardId -> non-void reviews sorted by time
export const reviewIndex = new Map();

let reviewSeq = 0; // bumped on every local change to this device's reviews

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export function deviceId() {
  let id = localStorage.getItem('deviceId');
  if (!id) {
    id = uid();
    localStorage.setItem('deviceId', id);
  }
  return id;
}

export async function loadAll() {
  for (const store of ['decks', 'cards', 'reviews']) {
    data[store].clear();
    for (const item of await db.getAll(store)) data[store].set(item.id, item);
  }
  reviewSeq = (await db.getMeta('reviewSeq')) || 0;
  rebuildIndex();
}

export function rebuildIndex() {
  reviewIndex.clear();
  for (const r of data.reviews.values()) {
    if (r.void) continue;
    if (!reviewIndex.has(r.cardId)) reviewIndex.set(r.cardId, []);
    reviewIndex.get(r.cardId).push(r);
  }
  for (const list of reviewIndex.values()) list.sort(byTs);
}

function byTs(a, b) {
  return a.ts - b.ts || (a.id < b.id ? -1 : 1);
}

function reindexCard(cardId) {
  const list = [];
  for (const r of data.reviews.values()) if (r.cardId === cardId && !r.void) list.push(r);
  list.sort(byTs);
  if (list.length) reviewIndex.set(cardId, list);
  else reviewIndex.delete(cardId);
}

export const getMeta = db.getMeta;
export const setMeta = db.setMeta;

// ---- queries ---------------------------------------------------------------

export function liveDecks() {
  return [...data.decks.values()]
    .filter((d) => !d.deleted)
    .sort((a, b) => a.name.localeCompare(b.name));
}

// deckId null = all decks
export function deckCards(deckId) {
  const live = new Set(liveDecks().map((d) => d.id));
  const out = [];
  for (const c of data.cards.values()) {
    if (c.deleted || !live.has(c.deckId)) continue;
    if (deckId && c.deckId !== deckId) continue;
    out.push(c);
  }
  return out;
}

export function ownReviews() {
  const me = deviceId();
  return [...data.reviews.values()].filter((r) => r.device === me);
}

// ---- local edits -----------------------------------------------------------

export async function putDeck(deck) {
  data.decks.set(deck.id, deck);
  await db.putMany('decks', [deck]);
}

export async function putCards(cards) {
  for (const c of cards) data.cards.set(c.id, c);
  await db.putMany('cards', cards);
}

async function bumpReviewSeq() {
  reviewSeq++;
  await db.setMeta('reviewSeq', reviewSeq);
}

export function currentReviewSeq() {
  return reviewSeq;
}

export async function addReview(cardId, rating) {
  const r = { id: uid(), cardId, rating, ts: Date.now(), device: deviceId() };
  data.reviews.set(r.id, r);
  reindexCard(cardId);
  await db.putMany('reviews', [r]);
  await bumpReviewSeq();
  return r;
}

export async function voidReview(id) {
  const r = data.reviews.get(id);
  if (!r || r.void) return null;
  const updated = { ...r, void: true };
  data.reviews.set(id, updated);
  reindexCard(r.cardId);
  await db.putMany('reviews', [updated]);
  await bumpReviewSeq();
  return updated;
}

export async function createDeck(name, cardPairs, { id = uid(), description = '', updatedAt = Date.now() } = {}) {
  const deck = { id, name, description, updatedAt, dirty: true };
  await putDeck(deck);
  await addCards(deck.id, cardPairs, updatedAt);
  return deck;
}

export async function addCards(deckId, cardPairs, updatedAt = Date.now()) {
  let order = 0;
  for (const c of data.cards.values()) if (c.deckId === deckId) order = Math.max(order, (c.order || 0) + 1);
  const cards = cardPairs.map((p, i) => ({
    id: p.id || uid(),
    deckId,
    front: p.front,
    back: p.back,
    order: order + i,
    updatedAt,
  }));
  await putCards(cards);
  await touchDeck(deckId);
  return cards;
}

async function touchDeck(deckId) {
  const d = data.decks.get(deckId);
  if (d) await putDeck({ ...d, updatedAt: Math.max(Date.now(), d.updatedAt + 1), dirty: true });
}

export async function deleteDeck(deckId) {
  const now = Date.now();
  const cards = [...data.cards.values()]
    .filter((c) => c.deckId === deckId && !c.deleted)
    .map((c) => ({ ...c, deleted: true, updatedAt: now }));
  await putCards(cards);
  const d = data.decks.get(deckId);
  await putDeck({ ...d, deleted: true, updatedAt: now, dirty: true });
}

// Adds a deck from the library (decks/index.json). Its cards keep their fixed
// ids, so progress on them comes back if the deck is removed and added again.
// A first add uses the deck file's fixed updatedAt (two devices adding it
// agree); re-adding a deleted deck needs a newer time to beat the deletion.
export async function addLibraryDeck(payload) {
  const src = payload.deck;
  const local = data.decks.get(src.id);
  if (local && !local.deleted) return false;
  const updatedAt = local ? Math.max(Date.now(), local.updatedAt + 1) : src.updatedAt;
  await putCards(payload.cards.map((c, i) => libraryCard(c, src.id, i, updatedAt)));
  await putDeck({ ...src, sourceVersion: src.updatedAt, updatedAt, dirty: true });
  return true;
}

function libraryCard(c, deckId, order, updatedAt) {
  return {
    id: c.id,
    deckId,
    front: c.front,
    back: c.back,
    ...(c.key ? { key: c.key } : {}), // names the word across decks, for "Share progress"
    ...(c.topic ? { topic: c.topic } : {}), // for the topic picker
    order,
    updatedAt,
  };
}

// Library decks added before versions were tracked all came from files dated this.
const FIRST_LIBRARY_VERSION = 1764763200000;

// Which version of a library deck this device has (the deck file's updatedAt).
export function libraryVersion(deckId) {
  const d = data.decks.get(deckId);
  if (!d || d.deleted) return null;
  return d.sourceVersion || FIRST_LIBRARY_VERSION;
}

// What updating a library deck to `payload` would change. Cards are matched by
// id, so reviews (and so progress) carry over to the new version.
export function libraryDiff(payload) {
  const deckId = payload.deck.id;
  const inNew = new Set(payload.cards.map((c) => c.id));
  const added = [];
  const changed = [];
  let kept = 0;
  for (const c of payload.cards) {
    const lc = data.cards.get(c.id);
    if (!lc || lc.deleted || lc.deckId !== deckId) added.push(c);
    else {
      kept++;
      if (lc.front !== c.front || lc.back !== c.back) changed.push(c);
    }
  }
  const removed = [...data.cards.values()].filter((c) => c.deckId === deckId && !c.deleted && !inNew.has(c.id));
  // A topic is new if none of its words were in the deck before.
  const oldTopics = new Set(((data.decks.get(deckId) || {}).topics || []).map((t) => t.id));
  const addedIds = new Set(added.map((c) => c.id));
  for (const c of payload.cards) if (!addedIds.has(c.id)) oldTopics.add(c.topic);
  const addedTopics = new Set(added.map((c) => c.topic));
  const newTopics = (payload.deck.topics || []).filter((t) => !oldTopics.has(t.id) && addedTopics.has(t.id));
  return { added, changed, removed, kept, newTopics };
}

// Brings an added library deck up to the version in `payload`: new cards are
// added, changed ones rewritten, dropped ones deleted. The deck keeps its name
// if it was renamed.
export async function updateLibraryDeck(payload) {
  const src = payload.deck;
  const local = data.decks.get(src.id);
  if (!local || local.deleted) return false;
  const now = Math.max(Date.now(), local.updatedAt + 1);
  const puts = [];
  payload.cards.forEach((c, i) => {
    const next = libraryCard(c, src.id, i, now);
    const lc = data.cards.get(c.id);
    const same = lc && !lc.deleted && lc.deckId === src.id &&
      ['front', 'back', 'key', 'topic', 'order'].every((k) => lc[k] === next[k]);
    if (!same) puts.push(next);
  });
  const inNew = new Set(payload.cards.map((c) => c.id));
  for (const c of data.cards.values()) {
    if (c.deckId === src.id && !c.deleted && !inNew.has(c.id)) puts.push({ ...c, deleted: true, updatedAt: now });
  }
  await putCards(puts);
  const { name, ...rest } = src;
  await putDeck({ ...local, ...rest, name: local.name, sourceVersion: src.updatedAt, updatedAt: now, dirty: true });
  return true;
}

export async function renameDeck(deckId, name) {
  const d = data.decks.get(deckId);
  await putDeck({ ...d, name, updatedAt: Date.now(), dirty: true });
}

// ---- sync payloads and merging -------------------------------------------

export function deckPayload(deckId) {
  const { dirty, ...deck } = data.decks.get(deckId);
  const cards = [...data.cards.values()].filter((c) => c.deckId === deckId);
  return { format: 'repaso-deck', version: 1, deck, cards };
}

// Last-writer-wins per deck and per card. Returns true if local data changed.
export async function mergeDeckPayload(payload) {
  if (!payload || !payload.deck) return false;
  let changed = false;
  let needsUpload = false;
  const remoteDeck = payload.deck;
  const local = data.decks.get(remoteDeck.id);

  const remoteCardIds = new Set();
  const toPut = [];
  for (const rc of payload.cards || []) {
    remoteCardIds.add(rc.id);
    const lc = data.cards.get(rc.id);
    if (!lc || rc.updatedAt > lc.updatedAt) toPut.push(rc);
    else if (lc.updatedAt > rc.updatedAt) needsUpload = true;
  }
  for (const lc of data.cards.values()) {
    if (lc.deckId === remoteDeck.id && !remoteCardIds.has(lc.id)) needsUpload = true;
  }
  if (toPut.length) {
    await putCards(toPut);
    changed = true;
  }

  let deck = local;
  if (!local || remoteDeck.updatedAt > local.updatedAt) {
    deck = { ...remoteDeck, dirty: false };
    changed = true;
  } else if (local.updatedAt > remoteDeck.updatedAt) {
    needsUpload = true;
  }
  deck = { ...deck, dirty: needsUpload || !!(local && local.dirty) };
  await putDeck(deck);
  return changed;
}

export async function markDeckClean(deckId, ifUpdatedAt) {
  const d = data.decks.get(deckId);
  if (d && d.updatedAt === ifUpdatedAt && d.dirty) await putDeck({ ...d, dirty: false });
}

// Union by review id; `void` wins. Returns true if local data changed.
export async function mergeReviews(list) {
  const me = deviceId();
  const toPut = [];
  let ownOutdated = false;
  for (const r of list) {
    const local = data.reviews.get(r.id);
    if (!local) toPut.push(r);
    else if (r.void && !local.void) toPut.push({ ...local, void: true });
    else if (local.void && !r.void && r.device === me) ownOutdated = true;
  }
  if (toPut.length) {
    for (const r of toPut) data.reviews.set(r.id, r);
    await db.putMany('reviews', toPut);
    rebuildIndex();
  }
  if (ownOutdated) await bumpReviewSeq();
  return toPut.length > 0;
}

// ---- backup ----------------------------------------------------------------

export function exportAll() {
  return {
    format: 'repaso-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    decks: [...data.decks.values()].map(({ dirty, ...d }) => d),
    cards: [...data.cards.values()],
    reviews: [...data.reviews.values()],
  };
}

export async function importBackup(backup) {
  if (!backup || backup.format !== 'repaso-backup') throw new Error('Not a Repaso backup file');
  for (const deck of backup.decks || []) {
    await mergeDeckPayload({ deck, cards: (backup.cards || []).filter((c) => c.deckId === deck.id) });
  }
  await mergeReviews(backup.reviews || []);
}
