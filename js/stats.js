// The Stats sheet (Settings → Progress → 📊 Stats). Everything here is worked
// out from the review log and the FSRS state app.js already keeps in memory;
// nothing new is stored. A "day" starts at 4am, as for the daily new-card limit.
//
// ctx (from app.js): { store, S, cardState, keyReviews, stateKey, dayStart }

const DAY = 24 * 60 * 60 * 1000;
const CALENDAR_DAYS = 14; // the activity strip: last 2 weeks, or fewer if you started more recently
const MEMORY_DAYS = 30;
const HARD_DAYS = 90;
const MATURE_DAYS = 21;
const AIM = 90; // desired retention in scheduler.js

const NAMES = ['Not started', 'Learning', 'Young (back within 3 weeks)', 'Mature (3 weeks or more)'];

const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const num = (n) => n.toLocaleString();
const plural = (n, one, many = one + 's') => `${num(n)} ${n === 1 ? one : many}`;

// The day (4am start) a time falls in, n days after the one `start` begins.
const shift = (start, n) => {
  const d = new Date(start);
  d.setDate(d.getDate() + n);
  return d.getTime();
};

export function openStats(ctx) {
  const sel = document.querySelector('#statsDeck');
  const decks = ctx.store.liveDecks();
  const keep = sel.value;
  sel.innerHTML = '';
  sel.append(new Option('All decks', ''));
  for (const d of decks) sel.append(new Option(d.name, d.id));
  sel.value = decks.some((d) => d.id === keep) ? keep : '';
  sel.onchange = () => render(ctx, sel.value || null);
  render(ctx, sel.value || null);
  document.querySelector('#statsDialog').showModal();
  document.querySelector('#statsBody').scrollTop = 0;
}

function render(ctx, deckId) {
  const { store, S, cardState, keyReviews, stateKey, dayStart } = ctx;
  const now = Date.now();
  const today = dayStart(now);
  const liveDecks = store.liveDecks();
  const decks = deckId ? liveDecks.filter((d) => d.id === deckId) : liveDecks;
  const deckIds = new Set(decks.map((d) => d.id));

  // Cards in scope, one per state key (with Share progress on, a word in two
  // decks counts once for "All decks").
  const cards = [];
  const keys = new Set();
  for (const c of store.deckCards(deckId)) {
    const k = stateKey(c);
    if (!keys.has(k)) { keys.add(k); cards.push(c); }
  }

  // Reviews in scope: every non-void review of a card in the chosen deck(s).
  const reviews = [];
  for (const [id, revs] of store.reviewIndex) {
    const c = store.data.cards.get(id);
    if (!c || c.deleted || !deckIds.has(c.deckId)) continue;
    reviews.push(...revs.map((r) => ({ r, c })));
  }

  // ---- activity ----
  const perDay = new Map(); // day start -> reviews
  for (const { r } of reviews) {
    const d = dayStart(r.ts);
    perDay.set(d, (perDay.get(d) || 0) + 1);
  }
  let streak = 0;
  for (let d = perDay.has(today) ? today : shift(today, -1); perDay.has(d); d = shift(d, -1)) streak++;
  const monday = shift(today, -((new Date(today).getDay() + 6) % 7));
  let week = 0;
  for (const [d, n] of perDay) if (d >= monday) week += n;
  const tiles = [
    [`🔥 ${num(streak)}`, 'day streak', 'Days in a row with at least one review, up to today (or yesterday, if you haven’t studied yet today)'],
    [num(perDay.size), perDay.size === 1 ? 'day studied' : 'days studied', 'Days with at least one review'],
    [num(perDay.get(today) || 0), 'reviews today', 'Cards graded since 4am'],
    [num(week), 'reviews this week', 'Cards graded since Monday 4am'],
  ];

  // ---- calendar: last 14 days, or since the first review ----
  const first = perDay.size ? Math.min(...perDay.keys()) : today;
  const span = Math.min(CALENDAR_DAYS, Math.round((today - first) / DAY) + 1);
  const days = [];
  for (let i = span - 1; i >= 0; i--) days.push(shift(today, -i));
  const max = Math.max(1, ...days.map((d) => perDay.get(d) || 0));
  const level = (n) => (n ? `l${Math.min(4, Math.ceil((n / max) * 4))}` : '');
  const dayName = (d, o) => new Date(d).toLocaleDateString(undefined, o);
  const calendar = `<div class="days" role="img" aria-label="Reviews per day: ${days.map((d) => `${dayName(d, { weekday: 'short', day: 'numeric', month: 'short' })} ${perDay.get(d) || 0}`).join(', ')}">${
    days.map((d) => {
      const n = perDay.get(d) || 0;
      const label = `${dayName(d, { weekday: 'short', day: 'numeric', month: 'short' })}: ${n ? plural(n, 'review') : 'no study'}`;
      return `<div title="${esc(label)}"><i class="${level(n)}${d === today ? ' today' : ''}"></i><span>${esc(dayName(d, { weekday: 'narrow' }))}</span></div>`;
    }).join('')
  }</div><div class="scale" aria-hidden="true">Less <i></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i> More</div>`;
  const calTitle = span >= CALENDAR_DAYS ? 'Last 2 weeks' : span === 1 ? 'Today' : `Last ${span} days`;

  // ---- how much you remember: Got it on cards seen before, last 30 days ----
  const firstOf = new Set();
  for (const revs of keyReviews.values()) if (revs.length) firstOf.add(revs[0].id);
  let tries = 0;
  let got = 0;
  const since = shift(today, -(MEMORY_DAYS - 1));
  for (const { r } of reviews) {
    if (r.ts < since || firstOf.has(r.id)) continue;
    tries++;
    if (r.rating === S.Rating.Good) got++;
  }
  const pct = tries ? Math.round((got / tries) * 100) : null;
  const memory = pct == null
    ? '<p class="muted small empty">Not enough reviews yet. This shows once you review cards you’ve seen before.</p>'
    : `<div class="hero"><b>${pct}%</b><span class="muted small">of cards you’d seen before, last ${MEMORY_DAYS} days</span></div>
      <div class="meter" role="img" aria-label="${pct}% remembered, aim ${AIM}%"><span style="width:${pct}%"></span><em style="left:${AIM}%" title="Aim: ${AIM}%"></em></div>
      <p class="muted small">Got it on ${num(got)} of ${plural(tries, 'review')}. Repaso aims for ${AIM}%: much higher means you could take on more new cards.</p>`;

  // ---- decks: not started / learning / young / mature ----
  const stage = (c) => {
    const st = cardState.get(stateKey(c));
    if (!st) return 0;
    if (st.state !== S.State.Review) return 1;
    const interval = st.scheduledDays ?? st.scheduled_days ?? 0;
    return interval >= MATURE_DAYS ? 3 : 2;
  };
  const learnedKeys = new Set();
  let deckRows = '';
  for (const d of decks) {
    const parts = [0, 0, 0, 0];
    const seenKeys = new Set();
    for (const c of store.deckCards(d.id)) {
      const k = stateKey(c);
      if (seenKeys.has(k)) continue;
      seenKeys.add(k);
      const s = stage(c);
      parts[s]++;
      if (s) learnedKeys.add(k);
    }
    const total = seenKeys.size;
    if (!total) continue;
    const seen = total - parts[0];
    deckRows += `<div class="deck"><div class="top"><span>${esc(d.name)}</span><span>${num(seen)} of ${num(total)} seen</span></div>
      <div class="bar" role="img" aria-label="${esc(d.name)}: ${parts.map((p, i) => `${NAMES[i]} ${p}`).join(', ')}">${
        parts.map((p, i) => (p ? `<i class="s${i}" style="flex:${p}" title="${NAMES[i]}: ${num(p)}"></i>` : '')).join('')
      }</div></div>`;
  }
  const decksHtml = deckRows
    ? `<div class="legend">${NAMES.map((n, i) => `<span><i class="s${i}"></i>${n}</span>`).join('')}</div>${deckRows}`
    : '<p class="muted small empty">No cards yet.</p>';

  // ---- coming up: cards due each of the next 7 days ----
  const due = new Array(7).fill(0);
  for (const c of cards) {
    const st = cardState.get(stateKey(c));
    if (!st) continue;
    const t = S.dueTime(st);
    const i = t <= now ? 0 : Math.round((dayStart(t) - today) / DAY);
    if (i >= 0 && i < 7) due[i]++;
  }
  const dueMax = Math.max(1, ...due);
  const coming = `<div class="week" role="img" aria-label="Cards due: ${due.map((n, i) => `${i ? dayName(shift(today, i), { weekday: 'short' }) : 'today'} ${n}`).join(', ')}">${
    due.map((n, i) => {
      const label = i ? dayName(shift(today, i), { weekday: 'short' }) : 'Today';
      return `<div title="${esc(label)}: ${plural(n, 'card')} due"><small>${num(n)}</small><i class="${i ? 'soft' : ''}" style="height:${Math.round((n / dueMax) * 78)}%"></i><span>${esc(label)}</span></div>`;
    }).join('')
  }</div>`;

  // ---- hardest words: most Agains in the last 90 days ----
  const hardSince = shift(today, -(HARD_DAYS - 1));
  const forgot = new Map(); // state key -> { c, n, last }
  for (const { r, c } of reviews) {
    if (r.ts < hardSince || r.rating !== S.Rating.Again) continue;
    const k = stateKey(c);
    const e = forgot.get(k) || { c, n: 0, last: 0 };
    e.n++;
    e.last = Math.max(e.last, r.ts);
    forgot.set(k, e);
  }
  const hardest = [...forgot.values()].sort((a, b) => b.n - a.n || b.last - a.last).slice(0, 10);
  const hardHtml = hardest.length
    ? `<ul class="hard">${hardest.map(({ c, n }) => `<li><span class="w"><b>${esc(c.front)}</b> <span>· ${esc(c.back)}</span></span><span class="n">forgot ${num(n)}×</span></li>`).join('')}</ul>`
    : '<p class="muted small empty">Nothing forgotten yet.</p>';

  document.querySelector('#statsBody').innerHTML = `
    <section aria-label="Activity"><div class="tiles">${tiles.map(([v, l, t]) => `<div class="tile" title="${esc(t)}"><b>${v}</b><span>${l}</span></div>`).join('')}</div></section>
    <section><h3>${calTitle}</h3>${calendar}</section>
    <section><h3>How much you remember</h3>${memory}</section>
    <section><h3>Decks${learnedKeys.size ? ` · ${plural(learnedKeys.size, 'word')} learned` : ''}</h3>${decksHtml}</section>
    <section><h3>Coming up</h3><p class="muted small sub">Cards due each day, if you add no new ones.</p>${coming}</section>
    <section><h3>Hardest words</h3><p class="muted small sub">Forgotten most often. Last ${HARD_DAYS} days.</p>${hardHtml}</section>`;
}
