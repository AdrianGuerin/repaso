// First-run tutorial for Repaso. The engine is js/tour.js (shared with Conjuga,
// loaded as a plain script that sets window.Tour); this file only supplies the
// steps, with wording that adapts to touch vs keyboard and to the grading mode.

const KEY = 'repaso_tour_v1';
const HINT_KEY = 'repaso_topics_hint_v1';

// The topic label on the card in front (the stack can briefly hold two cards).
const topicButton = () => [...document.querySelectorAll('#stack .topic-btn')].pop() || null;

const isTouch = () => window.matchMedia('(pointer: coarse)').matches;

function buildSteps({ gradeMode }) {
  const topics = !!topicButton();
  const touch = isTouch();
  const three = gradeMode === 3;
  return [
    {
      title: 'Welcome to Repaso!',
      text:
        'Flashcards that schedule themselves. Grade each card and Repaso decides when you ' +
        'see it again: soon if you missed it, later if you knew it. This quick tour shows you around.',
    },
    {
      target: '#stack',
      title: 'Your card',
      text: touch
        ? 'Tap the card to flip it and see the answer. Then swipe right if you got it, or left to see it again soon.'
        : 'Click the card or press Space to flip it. Then drag it right if you got it, or left to see it again soon.',
    },
    // Only when the deck on screen has topics (Essentials).
    topics && {
      target: topicButton,
      title: "Topics",
      text: "This deck is split into topics. Tap the label to study just the ones you want, or all of them.",
    },
    {
      target: '#grades',
      title: 'Grading',
      text:
        (three
          ? 'Again, Struggled (swipe up) or Got it. '
          : 'Again or Got it. ') +
        'The time under each button is when the card comes back. You don’t have to flip first: ' +
        'if a card is easy, just grade it.' +
        (touch ? '' : ' Keyboard: ← Again, → Got it' + (three ? ', ↑ Struggled.' : '.')),
    },
    {
      target: '#counts',
      title: 'Today',
      text: 'New cards left for today, cards you are still learning, and reviews that are due.',
    },
    {
      target: '#undoBtn',
      title: 'Undo',
      text: 'Graded a card by mistake? Undo takes back the last grade' + (touch ? '.' : ' (or press U).'),
    },
    {
      target: '#deckSelect',
      title: 'Pick a deck',
      text: 'Study one deck or all of them together.',
    },
    {
      target: '#decksBtn',
      title: 'Decks',
      text:
        'Add ready-made Spanish, French and Italian decks from the Library, import your own ' +
        '(from Quizlet or a spreadsheet), and rename or delete decks.',
    },
    {
      target: '#themeBtn',
      title: 'Light or dark',
      text: 'Switch between light and dark mode. It follows your device until you change it.',
    },
    {
      target: '#coffeeBtn',
      title: 'Enjoying it?',
      text: 'If Repaso is useful to you, you can buy me a coffee. Totally optional!',
    },
    {
      target: '#settingsBtn',
      title: 'Settings',
      text:
        'See your stats (streak, how much you remember, how far along each deck is), turn on a third grade (Struggled), set how many new cards you get a day, sync between ' +
        'devices, or download a backup. You can replay this tutorial and see where the words come from here too.',
    },
    {
      title: "You're all set",
      text: touch ? 'Tap the card to begin.' : 'Flip the first card to begin.',
    },
  ].filter(Boolean);
}

// A tutorial that shows the Topics step makes the one-off topics hint unneeded.
function coverTopics(steps) {
  if (steps.some((s) => s.target === topicButton)) {
    try { localStorage.setItem(HINT_KEY, '1'); } catch (e) { /* ignore */ }
  }
  return steps;
}

export function startTour(opts) {
  window.Tour.start(coverTopics(buildSteps(opts)));
}

// Once per browser.
export function autoStartTour(opts) {
  let seen = true;
  try { seen = !!localStorage.getItem(KEY); } catch (e) { /* ignore */ }
  const steps = buildSteps(opts);
  window.Tour.autoStart(KEY, seen ? steps : coverTopics(steps), 600);
}

export const tourOpen = () => !!document.querySelector('.tour-root');

// First time a deck with topics is on screen: one callout on the topic label.
// Waits for the tutorial on a first visit (its own Topics step covers it then).
export function topicsHint() {
  try {
    // Already seen, or the first-visit tutorial hasn't run yet (it covers topics).
    if (localStorage.getItem(HINT_KEY) || !localStorage.getItem(KEY)) return;
  } catch (e) {
    return;
  }
  setTimeout(async () => {
    // Let the card finish sliding in, so the spotlight lands on the label.
    const moving = document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity);
    await Promise.all(moving.map((a) => a.finished.catch(() => {})));
    if (tourOpen() || !topicButton() || document.querySelector('dialog[open]')) return;
    localStorage.setItem(HINT_KEY, '1');
    window.Tour.start([{
      target: topicButton,
      title: 'Pick your topics',
      text: 'This deck is split into topics. Tap here to study just the ones you want.',
    }]);
  }, 700);
}
