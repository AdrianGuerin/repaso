#!/usr/bin/env bash
# Builds decks/spanish-top-500.json from Jeff Doozan's spanish_data
# (https://github.com/doozan/spanish_data):
#   frequency.csv  - most frequent Spanish lemmas (CC BY-SA 3.0, from hermitdave/FrequencyWords)
#   es-en.data     - Spanish->English definitions (CC BY-SA, from Wiktionary)
#
# Definitions are trimmed to short, mainstream meanings: parenthetical notes are
# dropped, senses tagged slang/vulgar/regional are skipped, and the back is kept
# to a few meanings.
#
# Usage: scripts/build-spanish-deck.sh frequency.csv es-en.data [FROM TO DECK_ID "Name" "Description"]
#   default: ranks 1-500 -> decks/spanish-top-500.json
set -euo pipefail
FREQ="$1"
DICT="$2"
FROM="${3:-1}"
COUNT="${4:-500}"
DECKID="${5:-spanish-top-500}"
NAME="${6:-Spanish: 500 most common words}"
DESC="${7:-The 500 most frequent Spanish words with English meanings, most frequent first.}"
OUT="$(dirname "$0")/../decks/$DECKID.json"

# Hand fixes: scripts/spanish-overrides.tsv (word, pos, back; back "-" = skip the word).
OVERRIDES="$(dirname "$0")/spanish-overrides.tsv"

awk -v FROM="$FROM" -v COUNT="$COUNT" '
# ---- pass 0: overrides ---------------------------------------------------
FILENAME == ARGV[1] { if (FNR > 1) { split($0, o, "\t"); ov[o[1] SUBSEP o[2]] = o[3] } next }
function jesc(x) { gsub(/\\/, "\\\\", x); gsub(/"/, "\\\"", x); gsub(/\t/, " ", x); return x }
# Drop meanings a back repeats ("day; day, daytime" -> "day; daytime"): split on
# ";" and "," outside brackets, compare case-insensitively, keep the first.
function nodup(s,    i, ch, depth, piece, res, grp, seen, k) {
  res = ""; grp = ""; piece = ""; depth = 0; s = s ";"
  for (i = 1; i <= length(s); i++) {
    ch = substr(s, i, 1)
    if (ch == "(") depth++
    else if (ch == ")" && depth) depth--
    if (depth || (ch != "," && ch != ";")) { piece = piece ch; continue }
    sub(/^ +/, "", piece); sub(/ +$/, "", piece); k = tolower(piece)
    if (piece != "" && !(k in seen)) { seen[k] = 1; grp = (grp == "" ? "" : grp ", ") piece }
    piece = ""
    if (ch == ";") { if (grp != "") res = (res == "" ? "" : res "; ") grp; grp = "" }
  }
  return res
}
function trim(x) { sub(/^[ ,.]+/, "", x); sub(/[ ,.:]+$/, "", x); return x }
function useless(g) {
  return g ~ /(plural|feminine|masculine|alternative|obsolete|archaic|dated|misspelling|abbreviation|initialism|apocopic|clipping|diminutive|augmentative|superlative|comparative|eye dialect|pronunciation spelling|nonstandard|contraction|form) (of|form)/ || g ~ /(equivalent of|ellipsis of|senses|\\)/ || g ~ /^(used|forms|denotes|indicates|expresses|points|substitutes|dependent|a pronoun|see )/
}
# Add a gloss: strip notes, split on ";", keep new short senses.
function addgloss(key, g,    parts, np, i, p, q) {
  gsub(/\[[^]]*\]/, "", g); gsub(/\{\{[^}]*\}\}/, "", g)
  while (g ~ /\([^()]*\)/) gsub(/ *\([^()]*\)/, "", g)
  np = split(g, parts, /; */)
  for (i = 1; i <= np; i++) {
    p = trim(parts[i])
    # A long gloss keeps its head if that is a plain short meaning ("flesh, the soft
    # part of a body which…" -> "flesh").
    if (length(p) > 40) { q = p; sub(/,.*$/, "", q); if (q == p || length(q) > 20 || q !~ /^[a-z][a-z \047-]*$/) continue; p = q }
    # Descriptions rather than translations ("A variation of brisca for three players").
    if (p ~ /^(A|An|The) [a-z]/) continue
    if (p == "" || useless(tolower(p))) continue
    if (index("; " out[key] ";", "; " p ";")) continue
    if (cnt[key] >= 3 || length(out[key]) + length(p) > 55) return
    out[key] = (cnt[key] ? out[key] "; " : "") p
    cnt[key]++
  }
}
function flush() { if (pending != "" && !bad) addgloss(key, pending); pending = ""; bad = 0 }
# ---- pass 1: dictionary --------------------------------------------------
FILENAME == ARGV[2] {
  if ($0 == "_____") { flush(); getline word; pos = ""; next }
  if ($0 ~ /^pos: /) { flush(); pos = substr($0, 6); key = word SUBSEP pos; next }
  if (pos == "") next
  if ($0 ~ /^  g: /) { if (!(key in gender)) gender[key] = substr($0, 6); next }
  if ($0 ~ /^  gloss: /) { flush(); pending = substr($0, 10); next }
  if ($0 ~ /^    q: / && $0 ~ /vulgar|slang|colloquial|derogatory|offensive|euphemis|informal|\ysports?\y|rare|figurative|Mexico|Spain|Argentina|Chile|Peru|Colombia|Caribbean|Cuba|Venezuela|Central America|Latin America|Rioplatense|regional|archaic|literary|dated/) { bad = 1; next }
  if ($0 ~ /^  [a-z]/) flush()
  next
}
# ---- pass 2: frequency list ----------------------------------------------
FNR == 1 { flush(); next }
{
  if (made >= COUNT) exit
  split($0, f, ",")
  word = f[2]; pos = f[3]; flags = f[4]
  if (flags != "" || pos == "none" || pos == "prop" || pos == "art") next
  k = word SUBSEP pos
  if (k in ov) { if (ov[k] == "-") next; out[k] = ov[k] }
  if (out[k] == "") next
  front = word
  if (pos == "n") {
    gd = gender[k]
    if (gd ~ /^(m-?f|mf)/) front = "el/la " word
    # Feminine nouns starting with a stressed a- take "el" (el agua, el hambre).
    else if (gd ~ /^f/) front = (word ~ /^(agua|alma|hambre|arma|área|aula|ala|águila|hacha|habla|ave|asma)$/ ? "el " : "la ") word
    else if (gd ~ /^m/) front = "el " word
  }
  if (++made < FROM) next
  if (made > FROM) printf ",\n"
  id = word "-" pos; gsub(/[^a-zA-Z0-9áéíóúüñÁÉÍÓÚÜÑ-]/, "_", id)
  printf "  {\"id\": \"es-%s\", \"front\": \"%s\", \"back\": \"%s\", \"pos\": \"%s\"}", jesc(id), jesc(front), jesc(nodup(out[k])), pos
}
END { printf "\n" }
' "$OVERRIDES" "$DICT" "$FREQ" > "$OUT.cards"

{
  cat <<HEAD
{
  "format": "repaso-deck",
  "version": 1,
  "deck": {
    "id": "$DECKID",
    "name": "$NAME",
    "description": "$DESC",
    "source": "Built with scripts/build-spanish-deck.sh from github.com/doozan/spanish_data: word frequencies (CC BY-SA 3.0, hermitdave/FrequencyWords) and definitions from English Wiktionary (CC BY-SA). This deck is shared under CC BY-SA 4.0.",
    "updatedAt": ${UPDATED:-1764763200000}
  },
  "cards": [
HEAD
  cat "$OUT.cards"
  printf '  ]\n}\n'
} > "$OUT"
rm "$OUT.cards"
echo "Wrote $OUT ($(grep -c '"id": "es-' "$OUT") cards)"
