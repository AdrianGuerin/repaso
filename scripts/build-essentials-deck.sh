#!/usr/bin/env bash
# Builds an Essentials deck from the shared concept list
# (scripts/essentials/concepts.tsv) and one language's words
# (scripts/essentials/<CODE>.tsv). See scripts/essentials/README.md.
#
# Usage: scripts/build-essentials-deck.sh CODE DECK_ID "Name" "Description" [FREQ_DECK.json ...] > decks/DECK_ID.json
#   e.g. scripts/build-essentials-deck.sh es spanish-essentials "Spanish: Essentials" "..." \
#          decks/spanish-top-500.json decks/spanish-501-1500.json > decks/spanish-essentials.json
#
# Card order: all tier 1 concepts, then tier 2, then tier 3, then tier 4 (the theme
# words: numbers, travel, restaurant...). Within a tier the
# topics take turns (a pronoun, a verb, a position word, a house word, ...), so
# any day's new cards are a mix rather than 20 kitchen words in a row.
#
# Each card gets a `key` naming the same word in the frequency decks
# (<code>-<word>-<pos>), used by the "share progress" setting. The optional
# FREQ_DECK files only feed a report on stderr: how many Essentials words they
# already contain, so the overlap and key spelling can be checked.
set -euo pipefail
cd "$(dirname "$0")/.."
CODE="$1"; ID="$2"; NAME="$3"; DESC="$4"; shift 4
UPDATED="${UPDATED:-1764763200000}"
LANGFILE="scripts/essentials/$CODE.tsv"

LC_ALL=C.UTF-8 gawk -F'\t' -v CODE="$CODE" -v ID="$ID" -v NAME="$NAME" -v DESC="$DESC" \
  -v UPDATED="$UPDATED" -v NFREQ="$#" '
function jesc(x) { gsub(/\\/, "\\\\", x); gsub(/"/, "\\\"", x); return x }
# "el agua (f.)" -> agua, "¿por qué?" -> por_qué, "el niño, la niña" -> niño
function keyword(f) {
  gsub(/[¿?¡!…]/, "", f)
  # Articles: Spanish, French, Italian (le/les, il/lo/i/gli, and l + apostrophe).
  sub(/^(el|la|los|las|le|les|il|lo|i|gli) /, "", f)
  sub(/^l\047/, "", f)
  sub(/(,| \(| \/).*$/, "", f)
  sub(/ +$/, "", f)
  gsub(/ /, "_", f)
  return tolower(f)
}
/^#/ || NF == 0 { next }
FILENAME ~ /topics\.tsv$/ { topicOrder[$1] = ++ntopics; topicLabel[$1] = $2; topicIds[ntopics] = $1; next }
FILENAME ~ /concepts\.tsv$/ {
  if (!($2 in topicOrder)) { print "unknown topic " $2 " for " $1 > "/dev/stderr"; bad = 1 }
  topic[$1] = $2; used[$2] = 1
  k = ++seen[$3, $2]
  sk = sprintf("%d %04d %02d", $3, k, topicOrder[$2])
  order[sk] = $1; english[$1] = $4; tier[$1] = $3; nconcepts++
  next
}
FILENAME ~ /\.tsv$/ {
  if (!($1 in english)) { print "unknown concept id in " FILENAME ": " $1 > "/dev/stderr"; bad = 1; next }
  front[$1] = $2; pos[$1] = $3; back[$1] = $4 != "" ? $4 : english[$1]
  # A key of "-" means "no key": a homograph that must not link to the frequency decks.
  key[$1] = $5 == "-" ? "" : $5 != "" ? $5 : ($3 == "phrase" ? "" : CODE "-" keyword($2) "-" $3)
  # Two cards with one key would merge into one when progress is shared.
  if (key[$1] != "" && (key[$1] in keyOwner)) { print "duplicate key " key[$1] ": " keyOwner[key[$1]] " and " $1 > "/dev/stderr"; bad = 1 }
  if (key[$1] != "") keyOwner[key[$1]] = $1
  next
}
# frequency decks: collect their card ids
{
  if (match($0, /"id": "[^"]*"/)) inFreq[substr($0, RSTART + 7, RLENGTH - 8)] = FILENAME
}
END {
  for (c in english) if (!(c in front)) { print "missing in " CODE ".tsv: " c > "/dev/stderr"; bad = 1 }
  if (bad) exit 1
  printf "{\n  \"format\": \"repaso-deck\",\n  \"version\": 1,\n  \"deck\": {\n"
  printf "    \"id\": \"%s\",\n    \"name\": \"%s\",\n    \"description\": \"%s\",\n", jesc(ID), jesc(NAME), jesc(DESC)
  printf "    \"source\": \"Hand-picked everyday words (scripts/essentials/). Shared under CC BY-SA 4.0.\",\n"
  printf "    \"updatedAt\": %s,\n    \"topics\": [", UPDATED
  for (i = 1; i <= ntopics; i++) if (topicIds[i] in used) \
    printf "%s{\"id\": \"%s\", \"label\": \"%s\"}", (nt++ ? ", " : ""), topicIds[i], jesc(topicLabel[topicIds[i]])
  printf "]\n  },\n  \"cards\": [\n"
  PROCINFO["sorted_in"] = "@ind_str_asc"
  for (sk in order) {
    c = order[sk]
    printf "%s    {\"id\": \"%s-ess-%s\", \"front\": \"%s\", \"back\": \"%s\", \"pos\": \"%s\", \"topic\": \"%s\"%s}", \
      (made++ ? ",\n" : ""), CODE, c, jesc(front[c]), jesc(back[c]), pos[c], topic[c], \
      key[c] != "" ? ", \"key\": \"" jesc(key[c]) "\"" : ""
    t = tier[c]; perTier[t]++
    if (key[c] in inFreq) { hit[inFreq[key[c]]]++; hitTier[t]++ } else if (NFREQ) notIn = notIn " " front[c]
  }
  printf "\n  ]\n}\n"
  printf "%d cards (tier 1: %d, tier 2: %d, tier 3: %d, themes: %d)\n", made, perTier[1], perTier[2], perTier[3], perTier[4] > "/dev/stderr"
  if (NFREQ) {
    for (f in hit) printf "  also in %s: %d\n", f, hit[f] > "/dev/stderr"
    printf "  also in a frequency deck, by tier: %d / %d / %d\n", hitTier[1], hitTier[2], hitTier[3] > "/dev/stderr"
    printf "  only in Essentials:%s\n", notIn > "/dev/stderr"
  }
}
' scripts/essentials/topics.tsv scripts/essentials/concepts.tsv "$LANGFILE" "$@"
