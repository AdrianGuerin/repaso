# Repaso — swipe-to-grade flashcards

Tap a card to flip it, then swipe:

- **← Again**: comes back in a minute
- **→ Got it**: normal spacing
- **↑ Struggled**: optional, turn on "3 options" in Settings
- **→ Known**: optional, turn on "Got it before flipping means I know it" in Settings. Got it on a card you haven't flipped is then graded Easy, so a new word comes back in about 2 months rather than 10 minutes

Spaced repetition is handled by [FSRS](https://github.com/open-spaced-repetition/ts-fsrs). Buttons and keyboard work too: Space flips, arrow keys grade, `U` or Ctrl+Z undoes.

A short tutorial runs on the first visit and can be replayed from **Settings → About**. The engine (`js/tour.js`, `tour.css`) is shared with Conjuga; the steps are in `js/tour-steps.js`.

**Settings → Progress → 📊 Stats** shows your streak, reviews per day over the last 2 weeks, how much you remember (share of *Got it* on cards seen before, last 30 days, against FSRS's 90% aim), each deck's cards by stage (not started, learning, young, mature at 21+ days), cards due over the next 7 days, and the words you forget most. It is all worked out from the review log when the sheet opens (`js/stats.js`); nothing extra is stored.

**Settings → About → What's new** lists recent changes. It is plain HTML in `index.html` (`#newsDialog`). **Each release:** bump `APP_VERSION` in `js/app.js`, `version.json` and the cache name in `sw.js` to the same number (shown as 1.<number>), and add a dated What's new entry. Open copies of the app check `version.json` (at start, on returning to the app, and every 5 minutes) and show a *New version ready · Reload* banner.

## Running it

It's plain HTML/CSS/JS with no build step, but it has to be served over HTTP (ES modules don't load from `file://`):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\serve.ps1
```

Then open http://localhost:8080/. On GitHub Pages it works as-is, and on Android you can install it from Chrome's menu (**Add to Home screen**). It works offline once loaded.

## Deck library

**Decks → Library** lists ready-made decks (`decks/index.json`): Spanish, French and Italian, each as *Beginner* (the 500 most common words) and *Intermediate* (ranks 501–1,500), plus a hand-picked *Essentials* deck for each (545 everyday words in 13 topics; see [`scripts/essentials/README.md`](scripts/essentials/README.md) for how it is chosen). Nouns include their article. Removing a library deck and adding it back restores your progress on it.

**Topics.** In a deck that has topics (Essentials), tap the label at the top of the card to pick which topics to study, one or several; *All* resets it. The choice is remembered per deck.

**Updates.** When a library deck you added has a newer version, its Library row says what changed (new words, corrected meanings, removed words) and offers **Update**. A summary sheet comes first; updating keeps your progress on every word that stays. Each `index.json` entry carries the deck's `version` (its `updatedAt`), so set `UPDATED=<ms>` when rebuilding a deck.

Decks keep separate progress by default. **Settings → Share progress between decks** makes a word that is in two decks (say *la mesa* in Essentials and Beginner) count as one: reviewing it in either deck counts for both, and with *All decks* it shows once. Turning it off gives each deck its own history back.

To rebuild them (data downloads are large, so they're not in the repo):

- **Spanish**: `scripts/build-spanish-deck.sh frequency.csv es-en.data [FROM TO ID "Name" "Description"]` with files from [doozan/spanish_data](https://github.com/doozan/spanish_data).
- **French / Italian**: `scripts/build-wiktionary-wordlist.sh French fr fr_50k.txt fr.jsonl 1600 scripts/overrides/fr.tsv > scripts/wordlists/fr.tsv`, using [FrequencyWords](https://github.com/hermitdave/FrequencyWords/tree/master/content/2018) and the [kaikki.org](https://kaikki.org/dictionary/French/) Wiktionary extract, then `scripts/build-wordlist-deck.sh` to cut decks from the list. Hand fixes go in `scripts/overrides/<lang>.tsv`.
- **Essentials**: `scripts/build-essentials-deck.sh` from `scripts/essentials/` (method and usage in its README).
- `scripts/build-deck-index.sh` regenerates `decks/index.json`.

## Importing cards

**Decks → Import cards**: paste or upload lines of `front<TAB>back` or `front,back` (CSV with quotes is fine). Quizlet's *Export* text pastes straight in. Anki `.apkg` import is planned.

## Sync between devices (optional)

Progress is stored as a log of reviews, and each card's schedule is recomputed from it, so two devices' logs merge without conflicts. To sync:

1. Create a **private** repo, e.g. `repaso-data`.
2. Create a [fine-grained token](https://github.com/settings/personal-access-tokens/new) with access to **only that repo** and **Contents: Read and write**.
3. In **Settings → Sync**, enter owner, repo and token on each device.

The repo gets `decks/<id>.json` (one per deck) and `reviews/<device>.json` (one per device). The token stays in that browser's local storage.

**Settings → Backup file** downloads everything as JSON, and can restore (merge) it.

## Layout

| Path | What |
|---|---|
| `index.html`, `style.css` | Page and styles (palette shared with Conjuga) |
| `js/app.js` | UI: study session, decks, import, settings |
| `js/stats.js` | The Stats sheet |
| `js/swipe.js` | Drag/swipe gestures |
| `js/scheduler.js` | FSRS wrapper; grade mapping |
| `js/store.js`, `js/db.js` | Data model, IndexedDB, merge rules |
| `js/sync.js` | GitHub sync |
| `js/importer.js` | CSV/TSV/paste parsing |
| `js/tour.js`, `js/tour-steps.js`, `tour.css` | First-run tutorial |
| `vendor/ts-fsrs.umd.js` | ts-fsrs 6.0.1 (MIT) |
| `decks/` | Library decks and `index.json` |
| `scripts/` | Local server, icon and deck build scripts |

## Support

Repaso is free. If it helps you, you can [buy me a coffee ☕](https://buy.stripe.com/28E00j9VYgBF2rCgTpgA800).

## Credits

- **Scheduler**: [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs), MIT (`vendor/ts-fsrs.LICENSE.txt`).
- **Spanish starter deck** (`decks/spanish-top-500.json`): built with `scripts/build-spanish-deck.sh` from [doozan/spanish_data](https://github.com/doozan/spanish_data). The word frequencies come from [hermitdave/FrequencyWords](https://github.com/hermitdave/FrequencyWords) (CC BY-SA 3.0, as labelled in doozan/spanish_data; FrequencyWords itself is now CC BY-SA 4.0) and the definitions from [English Wiktionary](https://en.wiktionary.org) (CC BY-SA), trimmed and with a few hand fixes (`scripts/spanish-overrides.tsv`). The deck is shared under CC BY-SA 4.0.
- **French and Italian decks**: word frequencies from [hermitdave/FrequencyWords](https://github.com/hermitdave/FrequencyWords) (CC BY-SA 4.0) and definitions from [English Wiktionary](https://en.wiktionary.org) via [kaikki.org](https://kaikki.org) (CC BY-SA), trimmed and with hand fixes (`scripts/overrides/`). Shared under CC BY-SA 4.0.

The same list is in the app under **Settings → About → Data & credits** (`#creditsDialog` in `index.html`). When a source changes, update that sheet, the deck's `source` field (set by its build script) and this section together.
