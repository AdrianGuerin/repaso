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
   concepts to words (`es.tsv`, later `fr.tsv`, `it.tsv`), so every language
   covers the same ground and gaps are easy to spot (the build fails if a
   concept has no word).

2. **Topics**, roughly the "specific notions" of CEFR A1–A2 syllabuses (the
   Instituto Cervantes *Plan curricular* and the Council of Europe's *Waystage*
   list), trimmed to what you need to get around:

   | Topic | What's in it |
   |---|---|
   | basics | yes, no, please, thank you, hello, sorry |
   | people | subject pronouns, my/your/his, this/that, something/nothing |
   | questions | what, who, where, when, why, how, how much, which |
   | verbs | about 70 verbs for everyday actions (be ×2, have, go, want, eat…) |
   | position | in, on, under, next to, near, left, right, straight ahead, turn |
   | connectors | and, but, because, with, for, very, more, always, now, today |
   | describing | big/small, good/bad, hot/cold, cheap/expensive, tired, colours |
   | house | rooms, wall, floor, door, table, bed, key, fridge, cup |
   | town | street, car, bus, shop, corner, traffic light, station, bank |
   | family | person, man, woman, child, friend, mother, father, name |
   | body | head, hand, foot, eye… |
   | food | water, bread, coffee, meat, egg, breakfast, dinner |
   | things | time, day, week, year, night, money, work, problem |

   Numbers, days and months, greetings and travel phrases are left out on
   purpose: they belong in their own themed decks.

3. **Tiers.** Each concept gets a tier:
   - **1**: can't get by without it (pronouns, *to be*, *where?*, *left/right*,
     *table*, *water*).
   - **2**: needed in everyday situations within the first weeks.
   - **3**: useful, but can wait.

4. **Card order.** Tier 1, then tier 2, then tier 3. Within a tier the topics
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
   *bueno* "well…". The 5th column of `<lang>.tsv` overrides a key.

## Files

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
