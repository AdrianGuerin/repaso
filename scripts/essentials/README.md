# Essentials decks: how the word list is chosen

The frequency decks (Beginner, Intermediate) are counted from film and TV
subtitles. That works well for conversation words, but it misses two things a
beginner needs:

- **Concrete everyday nouns**: *table*, *wall*, *fridge*, *traffic light*. They
  are essential but rarely said in dialogue, so they rank in the thousands.
- **Core words the data folds away**: the Spanish source merges *madre* into
  *padre*, *muy* into *mucho*, and has no usable entry for *sí*, *tú*,
  *gracias* or *mi*.

Essentials is a hand-picked deck that fills those gaps. It is built the same
way for every language, so French and Italian get the same coverage.

## The method

1. **One concept list for all languages** (`concepts.tsv`): an English
   meaning, a topic and a tier for each entry. Each language then maps
   concepts to words (`es.tsv`, `fr.tsv`, `it.tsv`), so every language
   covers the same ground and gaps are easy to spot (the build fails if a
   concept has no word).

2. **Topics** (`topics.tsv`), roughly the "specific notions" of CEFR A1–A2
   syllabuses (the Instituto Cervantes *Plan curricular* and the Council of
   Europe's *Waystage* list). There are 13, and while studying you can pick
   any mix of them from the card's label:

   | Topic | What's in it |
   |---|---|
   | basics | yes, no, question words, thing, money, work, problem, word |
   | greetings | hello, goodbye, please, thank you, sorry, okay, set phrases |
   | people | pronouns, my/your, this/that, someone/nothing, family, friend, doctor |
   | verbs | about 70 verbs for everyday actions (be ×2, have, go, want, eat…) |
   | describing | big/small, good/bad, hot/cold, cheap/expensive, tired, ill, colours |
   | linking | and, but, because, with, very, more, always, now |
   | home | rooms, wall, floor, door, table, bed, key, fridge, cup |
   | around | in, on, under, left, right, street, car, shop, traffic light |
   | food | water, bread, coffee, meat, egg, meals, at the restaurant |
   | body | head, hand, foot, eye, it hurts, fever, medicine, hospital |
   | numbers | 0–20, tens, hundred, thousand, first, half |
   | time | days, months, seasons, today/tomorrow, hour, weather |
   | travel | airport, ticket, hotel, passport, luggage, map |

3. **Tiers.** Each concept gets a tier:
   - **1**: can't get by without it (pronouns, *to be*, *where?*, *left/right*,
     *table*, *water*).
   - **2**: needed in everyday situations within the first weeks.
   - **3**: useful, but can wait.
   - **4**: theme words (numbers, days, months, travel, more food and body).
     They come last in the default order, and are there for when you pick a
     topic.

4. **Card order.** Tier 1, then tier 2, then tier 3, then tier 4. Within a tier the topics
   take turns: a pronoun, a verb, a position word, a house word, and so on. So
   each day's new cards are a mix rather than twenty kitchen words in a row.

5. **What a card looks like.** Same as the other decks: nouns with their
   article (*la mesa*), adjectives in the masculine, verbs in the infinitive.
   The back carries only what a beginner needs: the meaning, and a short note
   where it matters (*ser* vs *estar*, *el agua* being feminine, Spain vs
   Latin America words).

6. **Overlap check.** The build reports how many Essentials words also appear
   in the frequency decks. Each card has a `key` that names the same word in
   those decks (`es-mesa-n`). The app's "Share progress" setting uses it to
   review a word once even when two of your decks contain it. A key is linked
   only when the meaning really is the same: *bueno* "good" is not linked to
   *bueno* "well…". The 5th column of `<lang>.tsv` overrides a key; `-` means no key (a homograph). Keys must be unique within a deck, or two cards would merge when progress is shared; the build stops on a duplicate.

## Files

- `topics.tsv`: `id  label`, in the order the topic sheet shows them.
- `concepts.tsv`: `id  topic  tier  english`
- `<lang>.tsv`: `id  front  pos  back  key`. A blank back uses the English
  from `concepts.tsv`; a blank key is derived from the front. `pos` uses the
  frequency decks' labels (`n`, `v`, `adj`, `adv`, `pron`, `prep`, `conj`,
  `determiner`, `interj`), or `phrase` for multi-word expressions, which get
  no key.

Build (prints the overlap report on stderr):

```bash
bash scripts/build-essentials-deck.sh es spanish-essentials "Spanish: Essentials" "Description..." \
  decks/spanish-top-500.json decks/spanish-501-1500.json > decks/spanish-essentials.json
bash scripts/build-deck-index.sh
```

## Adding a language

Copy `es.tsv` to `<lang>.tsv` and replace the front, the pos and any notes.
Keep the ids. Match `pos` to that language's frequency decks so the keys line
up; the overlap report shows which ones don't.
