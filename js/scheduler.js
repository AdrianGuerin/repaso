// FSRS scheduling via ts-fsrs (vendor/ts-fsrs.umd.js, MIT), loaded as a
// classic script that exposes window.FSRS.
//
// Grades used by the app:
//   Forgot    -> Rating.Again (1)
//   Struggled -> Rating.Hard  (2)   (3-option mode only)
//   Got it    -> Rating.Good  (3)
//   Known     -> Rating.Easy (4)   ("Got it" before flipping, when that
//                                  option is on in Settings)
// Otherwise Easy is unused: it stretches intervals a lot, and "Got it"
// should mean the same thing whether 2 or 3 options are shown.

const { DefaultScheduler, Rating, State } = window.FSRS;
export { Rating, State };

export const GRADES = {
  forgot: Rating.Again,
  struggled: Rating.Hard,
  gotIt: Rating.Good,
  known: Rating.Easy,
};

let scheduler = null;

export async function initScheduler() {
  scheduler = await DefaultScheduler({
    desiredRetention: 0.9,
    enableShortTerm: true,
    learningSteps: ['1m', '10m'],
    relearningSteps: ['10m'],
    // Fuzz adds randomness; replaying the same log must give the same
    // schedule on every device, so it stays off.
    enableFuzz: false,
    maximumInterval: 36500,
    // Keep the learning steps above: a new card you get right comes back in
    // 10 min, then graduates. (FSRS-7 would otherwise jump straight to days.)
    allowModelOverride: false,
  });
}

// Replay a card's review log (sorted, non-void) into its current FSRS state.
export function replay(reviews) {
  if (!reviews || !reviews.length) return null;
  let card = scheduler.newCard({ now: new Date(reviews[0].ts) });
  for (const r of reviews) {
    card = scheduler.review({ card, grade: r.rating, now: new Date(r.ts) }).card;
  }
  return card;
}

// When each grade would schedule the card next: { [rating]: Date }
export function previewDue(state, now = new Date()) {
  const card = state || scheduler.newCard({ now });
  const out = {};
  for (const p of scheduler.preview({ card, now })) out[p.grade] = new Date(p.card.dueAt);
  return out;
}

export function dueTime(state) {
  return +new Date(state.dueAt);
}
