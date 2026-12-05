import * as store from './store.js';
import * as S from './scheduler.js';
import { attachSwipe, flyOut } from './swipe.js';
import { parseRows, rowsToCards, looksLikeHeader, columnCount, columnLabels } from './importer.js';
import * as sync from './sync.js';
import { startTour, autoStartTour, tourOpen, topicsHint } from './tour-steps.js';
import { openStats } from './stats.js';

// The release this code belongs to. With each release bump it together with
// version.json and the cache name in sw.js (the app compares itself with
// version.json to offer "New version ready"), and add an entry to What's new.
const APP_VERSION = 24; // shown as "1.24"
const $ = (sel) => document.querySelector(sel);

const LEARN_AHEAD_MS = 20 * 60 * 1000; // show learning cards up to 20 min early if nothing else is due
const DAY_START_HOUR = 4; // a "day" for new-card limits starts at 4am
const SEED_DECKS = ['decks/spanish-top-500.json'];

// ---- settings ----------------------------------------------------------------

const settings = Object.assign(
  // topics: { [deckId]: [topic ids] } chosen in the topic sheet; none = all topics
  { gradeMode: 2, knownSwipe: false, newPerDay: 20, deckId: null, shareProgress: false, topics: {} },
  JSON.parse(localStorage.getItem('settings') || '{}'),
);
function saveSettings() {
  localStorage.setItem('settings', JSON.stringify(settings));
}

// ---- scheduling state ---------------------------------------------------------

// Progress is tracked per "state key". Normally that is the card id, so every
// deck keeps its own progress. With "Share progress" on, cards that name the
// same word (library cards carry a `key` such as "es-mesa-n"; frequency-deck
// cards use that as their id) pool their reviews: grading la mesa in one deck
// counts for every deck that has it. Reviews are still logged per card, so
// turning the setting off gives each deck its own history back.
const cardState = new Map(); // state key -> FSRS card (absent = never reviewed)
const keyReviews = new Map(); // state key -> its reviews, oldest first

function stateKey(c) {
  return settings.shareProgress ? c.key || c.id : c.id;
}

const byTs = (a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1);

function recomputeAll() {
  cardState.clear();
  keyReviews.clear();
  for (const [id, revs] of store.reviewIndex) {
    const c = store.data.cards.get(id);
    const k = c ? stateKey(c) : id;
    if (keyReviews.has(k)) keyReviews.set(k, [...keyReviews.get(k), ...revs].sort(byTs));
    else keyReviews.set(k, revs);
  }
  for (const [k, revs] of keyReviews) cardState.set(k, S.replay(revs));
}

function recompute(cardId) {
  const card = store.data.cards.get(cardId);
  const k = card ? stateKey(card) : cardId;
  let revs = store.reviewIndex.get(cardId) || [];
  if (k !== cardId) {
    revs = [];
    for (const c of store.data.cards.values()) {
      if (stateKey(c) === k) revs.push(...(store.reviewIndex.get(c.id) || []));
    }
    revs.sort(byTs);
  }
  if (revs.length) {
    keyReviews.set(k, revs);
    cardState.set(k, S.replay(revs));
  } else {
    keyReviews.delete(k);
    cardState.delete(k);
  }
}

function dayStart(now = Date.now()) {
  const d = new Date(now);
  if (d.getHours() < DAY_START_HOUR) d.setDate(d.getDate() - 1);
  d.setHours(DAY_START_HOUR, 0, 0, 0);
  return d.getTime();
}

let extraNew = { day: 0, n: 0 };

// No deckId = what you're studying now: the chosen deck, narrowed to the
// topics picked for it. With a deckId (deck list stats) = the whole deck.
function studyCards(deckId) {
  if (settings.deckId && !store.liveDecks().some((d) => d.id === settings.deckId)) settings.deckId = null;
  if (deckId !== undefined) return store.deckCards(deckId);
  const cards = store.deckCards(settings.deckId);
  const picked = activeTopics();
  return picked ? cards.filter((c) => picked.has(c.topic)) : cards;
}

// ---- topics (decks such as Essentials group their cards by topic) -------------

function deckTopics(deckId) {
  const d = deckId && store.data.decks.get(deckId);
  return d && d.topics && d.topics.length ? d.topics : null;
}

// The topics picked for the deck being studied, or null for all of them.
function activeTopics() {
  const all = deckTopics(settings.deckId);
  if (!all) return null;
  const picked = (settings.topics[settings.deckId] || []).filter((id) => all.some((t) => t.id === id));
  return picked.length ? new Set(picked) : null;
}

function topicSummary() {
  const picked = activeTopics();
  if (!picked) return 'All topics';
  const names = deckTopics(settings.deckId).filter((t) => picked.has(t.id)).map((t) => t.label);
  return names.length <= 2 ? names.join(' + ') : `${names[0]} + ${names.length - 1} more`;
}

let topicDraft = new Set();
const allTopicIds = () => (deckTopics(settings.deckId) || []).map((t) => t.id);

function openTopics() {
  const all = deckTopics(settings.deckId);
  if (!all) return;
  // "All topics" opens with every chip lit.
  topicDraft = new Set(activeTopics() || allTopicIds());
  const box = $('#topicChips');
  box.innerHTML = '';
  for (const t of all) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.dataset.id = t.id;
    b.textContent = t.label;
    b.onclick = () => {
      if (topicDraft.has(t.id)) topicDraft.delete(t.id);
      else topicDraft.add(t.id);
      renderTopicDraft();
    };
    box.append(b);
  }
  renderTopicDraft();
  $('#topicDialog').showModal();
}

function renderTopicDraft() {
  for (const b of $('#topicChips').children) {
    const on = topicDraft.has(b.dataset.id);
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
  }
  const everything = topicDraft.size === allTopicIds().length;
  $('#topicAllBtn').classList.toggle('on', everything);
  $('#topicAllBtn').setAttribute('aria-pressed', everything);
  const n = store.deckCards(settings.deckId).filter((c) => topicDraft.has(c.topic)).length;
  $('#topicGo').disabled = !topicDraft.size;
  $('#topicGo').textContent = !topicDraft.size ? 'Pick at least one topic'
    : `Study ${everything ? 'all ' : ''}${n.toLocaleString()} words`;
}

function applyTopics() {
  // Every topic picked is stored as "all", so topics added in a deck update are included.
  const picked = topicDraft.size === allTopicIds().length ? [] : [...topicDraft];
  settings.topics = { ...settings.topics, [settings.deckId]: picked };
  saveSettings();
  current = null;
  lastId = null;
  showNext();
}

function summarize(now = Date.now(), deckId) {
  const start = dayStart(now);
  const deckOrder = new Map(store.liveDecks().map((d, i) => [d.id, i]));
  let introducedToday = 0;
  const unseen = [];
  const learning = [];
  const review = [];
  const ahead = [];
  let nextDue = Infinity;
  let seen = 0;

  let cards = studyCards(deckId);
  if (settings.shareProgress) {
    // A word in two of the decks being studied is shown once.
    const keys = new Set();
    cards = cards
      .sort((a, b) => deckOrder.get(a.deckId) - deckOrder.get(b.deckId) || a.order - b.order)
      .filter((c) => !keys.has(stateKey(c)) && keys.add(stateKey(c)));
  }

  for (const c of cards) {
    const k = stateKey(c);
    const st = cardState.get(k);
    if (!st) {
      unseen.push(c);
      continue;
    }
    seen++;
    if (keyReviews.get(k)[0].ts >= start) introducedToday++;
    const due = S.dueTime(st);
    const isReview = st.state === S.State.Review;
    if (due <= now) (isReview ? review : learning).push({ c, due });
    else {
      nextDue = Math.min(nextDue, due);
      if (!isReview && due <= now + LEARN_AHEAD_MS) ahead.push({ c, due });
    }
  }
  unseen.sort((a, b) => deckOrder.get(a.deckId) - deckOrder.get(b.deckId) || a.order - b.order);
  const bonus = extraNew.day === start ? extraNew.n : 0;
  const newLeft = Math.max(0, settings.newPerDay + bonus - introducedToday);
  return {
    newCards: unseen.slice(0, newLeft),
    unseenTotal: unseen.length,
    learning,
    review,
    ahead,
    nextDue,
    total: unseen.length + seen,
  };
}

// ---- study session ----------------------------------------------------------

let current = null; // card record on screen
let cardEl = null;
let flipped = false;
let busy = false;
let lastId = null;
let shownCount = 0;
const undoStack = []; // { reviewId, cardId }

function pickNext() {
  const s = summarize();
  const byDue = (a, b) => a.due - b.due;
  const due = [...s.learning, ...s.review].sort(byDue);
  const notLast = (x) => (x.c || x).id !== lastId;
  const pool = due.filter(notLast);
  const newCard = s.newCards.find(notLast);

  // Mix new cards in: roughly every third card, or whenever nothing else is due.
  if (newCard && (shownCount % 3 === 2 || !pool.length)) return newCard;
  if (pool.length) return pool[0].c;
  const ahead = s.ahead.sort(byDue).filter(notLast);
  if (ahead.length) return ahead[0].c;
  // Only the card just answered is left: show it again rather than stopping.
  if (due.length) return due[0].c;
  if (s.newCards.length) return s.newCards[0];
  if (s.ahead.length) return s.ahead[0].c;
  return null;
}

function showNext() {
  const card = pickNext();
  if (card) renderCard(card);
  else renderDone();
  renderCounts();
}

function renderCard(card, { animate = true } = {}) {
  current = card;
  flipped = false;
  busy = false;
  shownCount++;
  $('#doneBox').classList.add('hidden');
  $('#stack').classList.remove('hidden', 'empty');
  if (cardEl) cardEl.remove();

  const deck = store.data.decks.get(card.deckId);
  const deckName = deck ? deck.name : '';
  cardEl = document.createElement('div');
  cardEl.className = 'flashcard' + (animate ? ' enter' : '');
  // Drop the entry animation once done so it can never fight the drag transform.
  cardEl.addEventListener('animationend', (e) => e.target.classList.remove('enter'), { once: true });
  cardEl.innerHTML = `
    <div class="inner">
      <div class="face front">
        <p class="eyebrow"></p>
        <div class="term"></div>
        <div class="tap-hint">Tap to reveal</div>
      </div>
      <div class="face back">
        <p class="eyebrow"></p>
        <div class="question"></div>
        <div class="term"></div>
      </div>
    </div>
    <div class="stamp left">Again</div>
    <div class="stamp up">Struggled</div>
    <div class="stamp right">Got it</div>`;
  // textContent, never innerHTML, for card text: imported cards are untrusted.
  // Studying a deck with topics: the label names the topics and opens the picker.
  const topical = card.deckId === settings.deckId && deckTopics(settings.deckId);
  cardEl.querySelectorAll('.eyebrow').forEach((e) => (e.textContent = topical ? topicSummary() : deckName));
  if (topical) {
    const label = cardEl.querySelector('.front .eyebrow');
    label.textContent = '';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'topic-btn';
    b.textContent = `${topicSummary()} ▾`;
    b.setAttribute('aria-label', `Topics: ${topicSummary()}. Change topics`);
    // Keep the press from reaching the card, which would flip or drag it.
    for (const ev of ['pointerdown', 'pointerup']) b.addEventListener(ev, (e) => e.stopPropagation());
    b.onclick = (e) => {
      e.stopPropagation();
      openTopics();
    };
    label.append(b);
    topicsHint();
  }
  const frontTerm = cardEl.querySelector('.front .term');
  frontTerm.textContent = card.front;
  sizeClass(frontTerm, card.front);
  cardEl.querySelector('.back .question').textContent = card.front;
  const backTerm = cardEl.querySelector('.back .term');
  backTerm.textContent = card.back;
  sizeClass(backTerm, card.back);

  attachSwipe(cardEl, {
    // Grading works before flipping too: skip the flip for cards you know cold.
    canSwipe: () => !busy,
    allowUp: () => settings.gradeMode === 3,
    onTap: () => (flipped ? null : flip()),
    onProgress: setTint,
    onSwipe: (dir) => grade(dir, true),
  });
  $('#stack').appendChild(cardEl);
  renderControls();
}

function sizeClass(el, text) {
  if (text.length > 120) el.classList.add('very-long');
  else if (text.length > 28) el.classList.add('long');
}

const TINTS = { left: 'var(--bad)', right: 'var(--good)', up: 'var(--warn)' };

function setTint(dir, strength) {
  if (!cardEl) return;
  cardEl.style.setProperty('--tint', dir ? TINTS[dir] : 'transparent');
  cardEl.style.setProperty('--tint-a', dir ? (strength * 0.18).toFixed(3) : 0);
  for (const d of ['left', 'right', 'up']) {
    cardEl.querySelector(`.stamp.${d}`).style.opacity = d === dir ? Math.min(1, strength * 1.2) : 0;
  }
}

function flip() {
  if (!current || flipped || busy) return;
  flipped = true;
  cardEl.classList.add('flipped');
  renderControls();
}

const DIR_RATING = { left: S.GRADES.forgot, up: S.GRADES.struggled, right: S.GRADES.gotIt };

// Settings → Grading → "Got it before flipping means I know it": grading Got it
// on a card you haven't flipped counts as Easy, so it comes back much later.
const knownNow = () => settings.knownSwipe && !flipped;
const rating = (dir) => (dir === 'right' && knownNow() ? S.GRADES.known : DIR_RATING[dir]);

async function grade(dir, alreadyFlown = false) {
  if (!current || busy) return;
  if (dir === 'up' && settings.gradeMode !== 3) return;
  busy = true;
  if (!alreadyFlown) {
    setTint(dir, 1);
    await flyOut(cardEl, dir);
  }
  const card = current;
  const review = await store.addReview(card.id, rating(dir));
  recompute(card.id);
  undoStack.push({ reviewId: review.id, cardId: card.id });
  if (undoStack.length > 50) undoStack.shift();
  lastId = card.id;
  sync.schedule();
  showNext();
}

async function undo() {
  if (busy || !current) return; // nothing on screen to undo into (e.g. all caught up)
  const last = undoStack.pop();
  if (!last) return;
  await store.voidReview(last.reviewId);
  recompute(last.cardId);
  sync.schedule();
  const card = store.data.cards.get(last.cardId);
  lastId = null;
  if (card && !card.deleted) renderCard(card);
  else showNext();
  renderCounts();
}

function renderControls() {
  const studying = !!current && $('#doneBox').classList.contains('hidden');
  $('#grades').classList.toggle('hidden', !studying);
  $('.grade.struggled').classList.toggle('hidden', settings.gradeMode !== 3);
  $('#undoBtn').disabled = !undoStack.length;
  $('#undoBtn').hidden = !studying; // not on the "All caught up" screen
  $('.grade.gotit span').textContent = knownNow() ? 'Known →' : 'Got it →';
  cardEl?.querySelector('.stamp.right')?.replaceChildren(knownNow() ? 'Known' : 'Got it');
  const touch = matchMedia('(pointer: coarse)').matches;
  // Same text on every card, so the controls never shift between cards.
  $('#swipeHint').textContent = !studying ? ''
    : touch ? 'Tap to flip · swipe to grade'
    : 'Space flips · arrow keys grade';

  if (studying) {
    const preview = S.previewDue(cardState.get(stateKey(current)));
    const now = Date.now();
    $('.grade.forgot small').textContent = fmtGap(preview[S.GRADES.forgot] - now);
    $('.grade.struggled small').textContent = fmtGap(preview[S.GRADES.struggled] - now);
    $('.grade.gotit small').textContent = fmtGap(preview[rating('right')] - now);
  }
}

function fmtGap(ms) {
  const m = Math.max(1, Math.round(ms / 60000));
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h`;
  const d = Math.round(h / 24);
  if (d < 31) return d === 1 ? '1 day' : `${d} days`;
  const mo = Math.round(d / 30.4);
  if (mo < 12) return `${mo} mo`;
  return `${(d / 365).toFixed(1).replace(/\.0$/, '')} yr`;
}

let doneTimer = null;

function renderDone() {
  current = null;
  if (cardEl) cardEl.remove();
  cardEl = null;
  $('#stack').classList.add('hidden');
  const box = $('#doneBox');
  box.classList.remove('hidden');
  const s = summarize();

  $('#moreNewBtn').classList.add('hidden');
  $('#emptyImportBtn').classList.add('hidden');
  $('#doneTopicsBtn').classList.toggle('hidden', !deckTopics(settings.deckId));
  $('#doneTopicsBtn').textContent = `Topics: ${topicSummary()} ▾`;
  if (!s.total) {
    $('#doneEyebrow').textContent = store.liveDecks().length ? 'Empty deck' : 'No decks yet';
    $('#doneTitle').textContent = 'Add some cards';
    $('#doneText').textContent = 'Paste a list or import a CSV / Quizlet export.';
    $('#emptyImportBtn').classList.remove('hidden');
  } else {
    $('#doneEyebrow').textContent = 'All caught up';
    $('#doneTitle').textContent = 'Nice work.';
    const parts = [];
    if (s.nextDue < Infinity) parts.push(`Next card due ${fmtWhen(s.nextDue)}.`);
    if (s.unseenTotal) parts.push(`${s.unseenTotal} new card${s.unseenTotal === 1 ? '' : 's'} left in ${activeTopics() ? 'these topics' : settings.deckId ? 'this deck' : 'your decks'}.`);
    $('#doneText').textContent = parts.join(' ');
    if (s.unseenTotal) $('#moreNewBtn').classList.remove('hidden');
  }
  renderControls();

  // Learning cards come due within minutes; pick them up without a reload.
  clearInterval(doneTimer);
  doneTimer = setInterval(() => {
    if (current || view !== 'study') return;
    if (pickNext()) showNext();
    else renderCounts();
  }, 30000);
}

function fmtWhen(ts) {
  const ms = ts - Date.now();
  if (ms < 24 * 3600 * 1000) return `in ${fmtGap(ms)}`;
  const d = new Date(ts);
  const days = Math.round((dayStart(ts) - dayStart()) / 86400000);
  if (days === 1) return 'tomorrow';
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

function renderCounts() {
  const s = summarize();
  const item = (n, cls, label) => `<span class="${n ? cls : 'zero'}">${n} ${label}</span>`;
  $('#counts').innerHTML =
    item(s.newCards.length, 'new', 'new') +
    // "Learning" includes cards coming back within the next few minutes.
    item(s.learning.length + s.ahead.length, 'learn', 'learning') +
    item(s.review.length, 'due', 'due');
}

// ---- views -------------------------------------------------------------------

let view = 'study';

function showView(name) {
  view = name;
  $('#studyView').classList.toggle('hidden', name !== 'study');
  $('#decksView').classList.toggle('hidden', name !== 'decks');
  $('#decksBtn').textContent = name === 'decks' ? 'Study' : 'Decks';
  if (name === 'decks') renderDeckList();
  else if (!current) showNext();
}

function renderDeckSelect() {
  const sel = $('#deckSelect');
  sel.innerHTML = '';
  sel.append(new Option('All decks', ''));
  for (const d of store.liveDecks()) sel.append(new Option(d.name, d.id));
  sel.value = settings.deckId || '';
}

function renderDeckList() {
  const list = $('#deckList');
  list.innerHTML = '';
  const decks = store.liveDecks();
  if (!decks.length) {
    list.innerHTML = '<li class="muted">No decks yet. Add one from the library below, or import your own cards.</li>';
  }
  for (const d of decks) {
    const s = summarize(Date.now(), d.id);
    const li = document.createElement('li');
    li.innerHTML = `
      <div class="info">
        <div class="name"></div>
        <div class="muted small"></div>
      </div>
      <div class="actions">
        <button class="pill" data-act="study">Study</button>
        <button class="pill more-btn" data-act="more" aria-label="More actions" aria-haspopup="menu" aria-expanded="false">⋯</button>
        <div class="deck-menu hidden" role="menu">
          <button role="menuitem" data-act="rename">Rename</button>
          <button role="menuitem" data-act="delete" class="danger">Delete</button>
        </div>
      </div>`;
    const more = li.querySelector('[data-act=more]');
    const menu = li.querySelector('.deck-menu');
    more.onclick = (e) => {
      e.stopPropagation();
      const open = menu.classList.contains('hidden');
      closeDeckMenus();
      menu.classList.toggle('hidden', !open);
      more.setAttribute('aria-expanded', open);
    };
    li.querySelector('.name').textContent = d.name;
    li.querySelector('.small').textContent =
      `${s.total} cards · ${s.review.length + s.learning.length} due · ${s.unseenTotal} not started`;
    li.querySelector('[data-act=study]').onclick = () => selectDeck(d.id);
    li.querySelector('[data-act=rename]').onclick = async () => {
      const name = prompt('Deck name', d.name);
      if (name && name.trim() && name.trim() !== d.name) {
        await store.renameDeck(d.id, name.trim());
        sync.schedule(2000);
        renderDeckSelect();
        renderDeckList();
      }
    };
    li.querySelector('[data-act=delete]').onclick = async () => {
      if (!await askConfirm({
        title: `Delete ${d.name}?`,
        text: `Its ${plural(s.total, 'card')} go too, here and on your other devices once they sync.`,
        ok: 'Delete deck',
      })) return;
      await removeDeck(d.id);
    };
    list.append(li);
  }
  renderLibrary();
}

// In-app yes/no as a bottom sheet. Resolves true only for the OK button;
// Cancel, Escape and tapping outside all resolve false.
function askConfirm({ title, text, ok }) {
  const dlg = $('#confirmDialog');
  $('#confirmTitle').textContent = title;
  $('#confirmText').textContent = text;
  $('#confirmOk').textContent = ok;
  dlg.returnValue = '';
  dlg.showModal();
  return new Promise((resolve) => {
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
  });
}

async function removeDeck(deckId) {
  await store.deleteDeck(deckId);
  sync.schedule(2000);
  if (current && current.deckId === deckId) current = null;
  renderDeckSelect();
  renderDeckList();
}

function closeDeckMenus() {
  for (const m of document.querySelectorAll('.deck-menu')) m.classList.add('hidden');
  for (const b of document.querySelectorAll('.more-btn')) b.setAttribute('aria-expanded', 'false');
}
document.addEventListener('click', closeDeckMenus);
document.addEventListener('keydown', (e) => e.key === 'Escape' && closeDeckMenus());

// ---- deck library (decks/index.json) ----------------------------------------------

let library = null;

async function renderLibrary() {
  const list = $('#libraryList');
  if (!library) {
    list.innerHTML = '<li class="muted">Loading…</li>';
    try {
      library = (await (await fetch('decks/index.json')).json()).decks;
    } catch (e) {
      list.innerHTML = '<li class="muted">Couldn\'t load the library. Are you offline?</li>';
      return;
    }
  }
  list.innerHTML = '';
  let lang = '';
  for (const entry of library) {
    if (entry.language !== lang) {
      lang = entry.language;
      const h = document.createElement('li');
      h.className = 'lang';
      h.textContent = lang;
      list.append(h);
    }
    const have = store.libraryVersion(entry.id);
    const added = have !== null;
    const li = document.createElement('li');
    li.innerHTML = `
      <div class="info">
        <div class="name"></div>
        <div class="muted small"></div>
      </div>
      <div class="actions"><button class="pill"></button></div>`;
    li.querySelector('.name').textContent = entry.label || entry.name;
    li.querySelector('.small').textContent = `${entry.cards.toLocaleString()} cards`;
    li.title = entry.description;
    const btn = li.querySelector('button');
    if (added && entry.version > have) {
      showUpdateAvailable(entry, li, btn);
      list.append(li);
      continue;
    }
    btn.textContent = added ? 'Added ✓' : 'Add';
    if (added) {
      // Tapping Added removes the deck, after asking. Card ids are fixed, so
      // adding it back later brings the progress back.
      btn.title = 'Remove from your decks';
      btn.onclick = async () => {
        const name = store.liveDecks().find((d) => d.id === entry.id)?.name || entry.name;
        if (!await askConfirm({
          title: `Remove ${name}?`,
          text: 'It leaves your deck list. Your progress is saved, so adding it back picks up where you left off.',
          ok: 'Remove deck',
        })) return;
        btn.disabled = true;
        btn.textContent = 'Removing…';
        await removeDeck(entry.id);
      };
      list.append(li);
      continue;
    }
    btn.onclick = async () => {
      btn.disabled = true;
      btn.textContent = 'Adding…';
      try {
        const payload = await (await fetch(entry.file)).json();
        await store.addLibraryDeck(payload);
        sync.schedule(2000);
        renderDeckSelect();
        renderDeckList();
      } catch (e) {
        console.error('Could not add deck', entry.file, e);
        btn.disabled = false;
        btn.textContent = 'Add';
        alert('Couldn\'t download that deck. Check your connection and try again.');
      }
    };
    list.append(li);
  }
}

// ---- library deck updates ------------------------------------------------------

const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

// The library has a newer version of a deck you added: say what's new on the
// row and turn its button into Update, which shows a summary first.
async function showUpdateAvailable(entry, li, btn) {
  const note = li.querySelector('.small');
  note.textContent = 'New version available';
  note.classList.add('update-note');
  btn.textContent = 'Update';
  btn.classList.add('update');
  let payload = null;
  try {
    payload = await (await fetch(entry.file)).json();
    const d = store.libraryDiff(payload);
    const parts = [];
    if (d.added.length) parts.push(`+${plural(d.added.length, 'word')}`);
    if (d.changed.length) parts.push(plural(d.changed.length, 'fix').replace('fixs', 'fixes'));
    if (d.removed.length) parts.push(`${d.removed.length} removed`);
    note.textContent = parts.length ? `New version: ${parts.join(', ')}` : 'New version available';
  } catch (e) {
    console.warn('Could not load deck update', entry.file, e);
  }
  btn.onclick = async () => {
    try {
      payload = payload || (await (await fetch(entry.file)).json());
      openUpdate(payload);
    } catch (e) {
      alert('Couldn\'t download the update. Check your connection and try again.');
    }
  };
}

let pendingUpdate = null;

function openUpdate(payload) {
  pendingUpdate = payload;
  const local = store.data.decks.get(payload.deck.id);
  const d = store.libraryDiff(payload);
  $('#updateTitle').textContent = `Update ${local ? local.name : payload.deck.name}`;
  const list = $('#updateList');
  list.innerHTML = '';
  const item = (build) => {
    const li = document.createElement('li');
    build(li);
    list.append(li);
  };
  if (d.added.length) {
    item((li) => {
      const b = document.createElement('strong');
      b.textContent = plural(d.added.length, 'new word');
      li.append(b);
      if (d.newTopics.length) {
        li.append(` in ${plural(d.newTopics.length, 'new topic')}:`);
        const chips = document.createElement('div');
        chips.className = 'chips';
        for (const t of d.newTopics) {
          const c = document.createElement('span');
          c.className = 'chip on';
          c.textContent = t.label;
          chips.append(c);
        }
        li.append(chips);
      }
    });
  }
  if (d.changed.length) item((li) => (li.textContent = plural(d.changed.length, 'corrected meaning')));
  if (d.removed.length) item((li) => (li.textContent = `${plural(d.removed.length, 'word')} removed`));
  item((li) => (li.textContent = d.removed.length
    ? `Your progress on the ${plural(d.kept, 'word')} that stay is kept`
    : `Your progress on all ${plural(d.kept, 'current word')} is kept`));
  $('#updateDialog').showModal();
}

async function applyUpdate() {
  const payload = pendingUpdate;
  pendingUpdate = null;
  if (!payload) return;
  await store.updateLibraryDeck(payload);
  recomputeAll();
  sync.schedule(2000);
  renderDeckSelect();
  renderDeckList();
  if (current) {
    const c = store.data.cards.get(current.id);
    if (!c || c.deleted) {
      current = null;
      showNext();
    }
  }
}

function selectDeck(id) {
  settings.deckId = id || null;
  saveSettings();
  renderDeckSelect();
  current = null;
  lastId = null;
  showView('study');
  showNext();
}

// ---- import --------------------------------------------------------------------

function openImport() {
  const target = $('#importTarget');
  target.innerHTML = '';
  target.append(new Option('New deck…', '__new'));
  for (const d of store.liveDecks()) target.append(new Option(d.name, d.id));
  $('#importText').value = '';
  $('#importFile').value = '';
  $('#importName').value = '';
  onImportTextChanged();
  $('#importNameField').classList.remove('hidden');
  $('#importDialog').showModal();
}

let importRows = [];

// Call when the pasted/loaded text changes: re-parse, guess the header row,
// and reset the column pickers.
function onImportTextChanged() {
  importRows = parseRows($('#importText').value);
  $('#importHeader').checked = looksLikeHeader(importRows[0]);
  renderImportColumns(true);
  updateImportPreview();
}

function renderImportColumns(reset) {
  const n = columnCount(importRows);
  $('#importCols').classList.toggle('hidden', n < 2);
  if (n < 2) return;
  const labels = columnLabels(importRows, $('#importHeader').checked);
  const front = $('#importFrontCol');
  const prevFront = reset ? '0' : front.value;
  const prevBack = reset ? [1] : selectedBackCols();
  front.innerHTML = '';
  labels.forEach((label, i) => front.append(new Option(label, String(i))));
  front.value = prevFront;

  const box = $('#importBackCols');
  box.innerHTML = '';
  labels.forEach((label, i) => {
    const row = document.createElement('label');
    row.className = 'check';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = String(i);
    cb.checked = prevBack.includes(i);
    cb.onchange = updateImportPreview;
    row.append(cb, ' ', label);
    box.append(row);
  });
  syncBackWithFront();
}

// The front column can't also be on the back.
function syncBackWithFront() {
  const f = $('#importFrontCol').value;
  for (const cb of document.querySelectorAll('#importBackCols input')) {
    const isFront = cb.value === f;
    cb.disabled = isFront;
    if (isFront) cb.checked = false;
    cb.parentElement.classList.toggle('disabled', isFront);
  }
}

function selectedBackCols() {
  return [...document.querySelectorAll('#importBackCols input:checked')].map((cb) => Number(cb.value));
}

function importCards() {
  return rowsToCards(importRows, {
    header: $('#importHeader').checked,
    frontCol: Number($('#importFrontCol').value || 0),
    backCols: selectedBackCols(),
  });
}

function updateImportPreview() {
  const cards = importCards();
  const noBack = columnCount(importRows) >= 2 && !selectedBackCols().length;
  $('#importPreview').textContent = cards.length
    ? `${cards.length} card${cards.length === 1 ? '' : 's'} found. First: “${cards[0].front}” → “${cards[0].back.replace(/\n/g, ' / ')}”`
    : noBack
      ? 'Pick at least one column for the back of the card.'
      : $('#importText').value.trim()
      ? 'No cards found. Each line needs a front and a back separated by a tab or comma.'
      : '';
}

async function doImport(e) {
  e.preventDefault();
  const cards = importCards();
  if (!cards.length) {
    updateImportPreview();
    return;
  }
  const target = $('#importTarget').value;
  let deckId = target;
  if (target === '__new') {
    const name = $('#importName').value.trim() || `Imported ${new Date().toLocaleDateString()}`;
    deckId = (await store.createDeck(name, cards)).id;
  } else {
    await store.addCards(target, cards);
  }
  $('#importDialog').close();
  sync.schedule(2000);
  renderDeckSelect();
  selectDeck(deckId);
}

// ---- theme -------------------------------------------------------------------------
// 'system' follows the device's light/dark setting; 'light'/'dark' override it.
// Stored on its own (not in settings) so index.html can apply it before paint.

const darkQuery = matchMedia('(prefers-color-scheme: dark)');

function getTheme() {
  const t = localStorage.getItem('theme');
  return t === 'light' || t === 'dark' ? t : 'system';
}

function isDark() {
  const t = getTheme();
  return t === 'dark' || (t === 'system' && darkQuery.matches);
}

function setTheme(t) {
  if (t === 'system') {
    localStorage.removeItem('theme');
    delete document.documentElement.dataset.theme;
  } else {
    localStorage.setItem('theme', t);
    document.documentElement.dataset.theme = t;
  }
  window.syncBrowserTheme?.(t);
  renderTheme();
}

function renderTheme() {
  const dark = isDark();
  $('#themeBtn').textContent = dark ? '☀' : '☾';
  $('#themeBtn').title = dark ? 'Switch to light mode' : 'Switch to dark mode';
  document.querySelector('meta[name=theme-color]').content = dark ? '#1c1815' : '#faf7f2';
  for (const r of document.querySelectorAll('input[name=theme]')) r.checked = r.value === getTheme();
}

// ---- settings dialog ----------------------------------------------------------

function openSettings() {
  renderTheme();
  for (const r of document.querySelectorAll('input[name=gradeMode]')) r.checked = Number(r.value) === settings.gradeMode;
  $('#knownSwipe').checked = settings.knownSwipe;
  $('#newPerDay').value = settings.newPerDay;
  $('#shareProgress').checked = settings.shareProgress;
  const c = sync.getConfig();
  $('#syncOwner').value = c ? c.owner : '';
  $('#syncRepo').value = c ? c.repo : '';
  $('#syncToken').value = c ? c.token : '';
  renderSyncStatus();
  $('#settingsDialog').showModal();
}

function applySettings() {
  const mode = document.querySelector('input[name=gradeMode]:checked');
  if (mode) settings.gradeMode = Number(mode.value);
  settings.knownSwipe = $('#knownSwipe').checked;
  const n = parseInt($('#newPerDay').value, 10);
  if (Number.isFinite(n) && n >= 0) settings.newPerDay = n;
  const share = $('#shareProgress').checked;
  if (share !== settings.shareProgress) {
    settings.shareProgress = share;
    recomputeAll();
    if (view === 'decks') renderDeckList();
  }
  saveSettings();
  renderControls();
  renderCounts();
  if (!current && view === 'study') showNext();
}

function renderSyncStatus() {
  const st = sync.status;
  let text;
  if (st.state === 'off') text = 'Sync is off. Progress is saved in this browser only.';
  else if (st.state === 'syncing') text = 'Syncing…';
  else if (st.state === 'error') text = `Sync failed: ${st.error}`;
  else text = st.lastSync ? `Synced ${fmtAgo(st.lastSync)}.` : 'Connected.';
  $('#syncStatusText').textContent = text;
  $('#syncNowBtn').disabled = !sync.getConfig();
  $('#syncOffBtn').disabled = !sync.getConfig();
  $('#footerText').textContent = st.state === 'off'
    ? 'Progress saved in this browser'
    : 'Progress saved in this browser and synced to GitHub';
}

function fmtAgo(ts) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString();
}

async function connectSync() {
  const cfg = {
    owner: $('#syncOwner').value.trim(),
    repo: $('#syncRepo').value.trim(),
    token: $('#syncToken').value.trim(),
  };
  if (!cfg.owner || !cfg.repo || !cfg.token) {
    $('#syncStatusText').textContent = 'Fill in owner, repo and token.';
    return;
  }
  $('#syncStatusText').textContent = 'Checking…';
  try {
    const info = await sync.testConnection(cfg);
    if (!info.private && !confirm(`${info.fullName} is a PUBLIC repo, so anyone could see your decks and progress. Use it anyway?`)) {
      $('#syncStatusText').textContent = 'Not connected.';
      return;
    }
    sync.setConfig(cfg);
    await sync.syncNow();
  } catch (e) {
    $('#syncStatusText').textContent = e.message;
  }
}

function downloadBackup() {
  const blob = new Blob([JSON.stringify(store.exportAll())], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `repaso-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function restoreBackup(file) {
  try {
    await store.importBackup(JSON.parse(await file.text()));
    store.rebuildIndex();
    await refreshAfterDataChange();
    sync.schedule(2000);
    alert('Backup restored (merged with what was already here).');
  } catch (e) {
    alert(`Could not restore: ${e.message}`);
  }
}

// ---- data refresh --------------------------------------------------------------

async function refreshAfterDataChange() {
  recomputeAll();
  renderDeckSelect();
  if (view === 'decks') renderDeckList();
  // Keep the card on screen unless it was deleted elsewhere.
  if (current) {
    const c = store.data.cards.get(current.id);
    const deck = c && store.data.decks.get(c.deckId);
    if (!c || c.deleted || !deck || deck.deleted) showNext();
    else renderCounts();
  } else if (view === 'study') {
    showNext();
  }
}

// ---- seed deck -------------------------------------------------------------------

async function seedIfNeeded() {
  if (await store.getMeta('seeded')) return;
  for (const url of SEED_DECKS) {
    try {
      const payload = await (await fetch(url)).json();
      const deck = payload.deck;
      // Seed decks keep their fixed updatedAt, so a deck you deleted on
      // another device stays deleted when this device seeds and syncs.
      const cards = payload.cards.map((c, i) => ({
        id: c.id,
        deckId: deck.id,
        front: c.front,
        back: c.back,
        order: i,
        updatedAt: deck.updatedAt,
      }));
      await store.mergeDeckPayload({ deck, cards });
    } catch (e) {
      console.error('Could not load starter deck', url, e);
    }
  }
  await store.setMeta('seeded', true);
}

// ---- wiring ------------------------------------------------------------------------

function wire() {
  for (const b of document.querySelectorAll('.grade')) b.onclick = () => grade(b.dataset.dir);
  $('#undoBtn').onclick = undo;
  $('#deckSelect').onchange = (e) => selectDeck(e.target.value);
  $('#decksBtn').onclick = () => showView(view === 'decks' ? 'study' : 'decks');
  $('#settingsBtn').onclick = openSettings;
  // The quick toggle sets an explicit light/dark; "Match device" is in Settings.
  $('#themeBtn').onclick = () => setTheme(isDark() ? 'light' : 'dark');
  for (const r of document.querySelectorAll('input[name=theme]')) r.onchange = () => setTheme(r.value);
  darkQuery.addEventListener('change', renderTheme);
  $('#importOpenBtn').onclick = openImport;
  $('#emptyImportBtn').onclick = openImport;
  $('#doneTopicsBtn').onclick = openTopics;
  $('#topicAllBtn').onclick = () => {
    // Lights every topic, or clears them all when they already are.
    topicDraft = topicDraft.size === allTopicIds().length ? new Set() : new Set(allTopicIds());
    renderTopicDraft();
  };
  $('#topicForm').onsubmit = applyTopics;
  $('#updateForm').onsubmit = applyUpdate;
  // Bottom sheets close when you tap the dimmed page around them.
  for (const sheet of document.querySelectorAll('dialog.sheet')) {
    sheet.addEventListener('click', (e) => e.target === sheet && sheet.close());
  }
  $('#moreNewBtn').onclick = () => {
    const start = dayStart();
    extraNew = { day: start, n: (extraNew.day === start ? extraNew.n : 0) + 10 };
    showNext();
  };

  $('#importText').oninput = onImportTextChanged;
  $('#importHeader').onchange = () => {
    renderImportColumns(false);
    updateImportPreview();
  };
  $('#importFrontCol').onchange = () => {
    syncBackWithFront();
    updateImportPreview();
  };
  $('#importTarget').onchange = (e) => $('#importNameField').classList.toggle('hidden', e.target.value !== '__new');
  $('#importFile').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    $('#importText').value = await f.text();
    if (!$('#importName').value) $('#importName').value = f.name.replace(/\.[^.]+$/, '');
    onImportTextChanged();
  };
  $('#importForm').onsubmit = doImport;

  $('#settingsDialog').addEventListener('close', applySettings);
  // Tapping the dimmed page outside Settings closes it (and saves, like Done).
  $('#settingsDialog').addEventListener('click', (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const outside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    if (e.target === e.currentTarget && outside) e.currentTarget.close();
  });
  $('#appVersion').textContent = `Version 1.${APP_VERSION}`;
  for (const r of document.querySelectorAll('input[name=gradeMode]')) r.onchange = applySettings;
  $('#knownSwipe').onchange = applySettings;
  $('#shareProgress').onchange = applySettings;
  $('#syncSaveBtn').onclick = connectSync;
  $('#syncNowBtn').onclick = () => sync.syncNow();
  $('#syncOffBtn').onclick = () => {
    if (confirm('Stop syncing on this device? Your data stays here and in the GitHub repo.')) sync.setConfig(null);
  };
  $('#exportBtn').onclick = downloadBackup;
  $('#restoreFile').onchange = (e) => e.target.files[0] && restoreBackup(e.target.files[0]);
  $('#tourBtn').onclick = () => {
    $('#settingsDialog').close();
    showView('study');
    startTour({ gradeMode: settings.gradeMode });
  };
  // Install as an app (js/install.js): only shown when this browser can install it.
  const showInstall = () => { $('#installBtn').hidden = !(window.Install && window.Install.available()); };
  showInstall();
  if (window.Install) window.Install.onChange(showInstall);
  $('#installBtn').onclick = () => {
    $('#settingsDialog').close();
    window.Install.seen('repaso_install_tip_v1');
    window.Install.prompt();
  };
  $('#statsBtn').onclick = () => {
    $('#settingsDialog').close();
    openStats({ store, S, cardState, keyReviews, stateKey, dayStart });
  };
  $('#newsBtn').onclick = () => {
    $('#settingsDialog').close();
    $('#newsDialog').showModal();
  };
  // Data & credits: from Settings → About, and from the footer link.
  $('#creditsBtn').onclick = () => {
    $('#settingsDialog').close();
    $('#creditsDialog').showModal();
  };
  $('#creditsLink').onclick = (e) => {
    e.preventDefault();
    $('#creditsDialog').showModal();
  };

  for (const btn of document.querySelectorAll('[data-close]')) btn.onclick = () => btn.closest('dialog').close();

  document.addEventListener('keydown', (e) => {
    if (tourOpen() || document.querySelector('dialog[open]') || e.target.matches('input, textarea, select')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
        e.preventDefault();
        undo();
      }
      return;
    }
    if (view !== 'study') return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      flip();
    } else if (e.key === 'ArrowLeft' || e.key === '1') grade('left');
    else if (e.key === 'ArrowRight' || e.key === (settings.gradeMode === 3 ? '3' : '2')) grade('right');
    else if ((e.key === 'ArrowUp' || e.key === '2') && settings.gradeMode === 3) {
      e.preventDefault();
      grade('up');
    } else if (e.key === 'u' || e.key === 'Backspace') undo();
  });

  sync.onChange(async (ev) => {
    if (ev.type === 'status') renderSyncStatus();
    if (ev.type === 'data') await refreshAfterDataChange();
  });
  document.addEventListener('visibilitychange', () => {
    if (!sync.getConfig()) return;
    if (document.visibilityState === 'hidden') sync.syncNow();
    else if (Date.now() - (sync.status.lastSync || 0) > 60000) sync.syncNow();
  });
}

// ---------- New release check ----------
// version.json on the server names the latest release. When it is newer than
// this code, a banner offers a reload. Checked at start, whenever the app comes
// back to the front, and every 5 minutes while it is open.
let releaseChecked = 0;
async function checkForRelease() {
  if (Date.now() - releaseChecked < 60 * 1000) return;
  releaseChecked = Date.now();
  try {
    const res = await fetch('version.json', { cache: 'no-store' });
    const { version } = await res.json();
    if (version > APP_VERSION) $('#releaseBanner').classList.remove('hidden');
  } catch { /* offline: try again later */ }
}

async function main() {
  wire();
  $('#releaseReload').onclick = () => location.reload();
  checkForRelease();
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && checkForRelease());
  setInterval(checkForRelease, 5 * 60 * 1000);
  renderTheme();
  await S.initScheduler();
  await store.loadAll();
  await seedIfNeeded();
  recomputeAll();
  renderDeckSelect();
  renderSyncStatus();
  showView('study');
  if (sync.getConfig()) sync.syncNow();
  autoStartTour({ gradeMode: settings.gradeMode });
  // The one-time "Install Repaso" tip (js/install.js), from the second day used.
  if (window.Install) { window.Install.appName('Repaso'); window.Install.tip({ key: 'repaso_install_tip_v1', appName: 'Repaso' }); }
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Service worker not registered', e));
  }
}

main().catch((e) => {
  console.error(e);
  document.querySelector('#counts').textContent = `Something went wrong starting up: ${e.message}`;
});
