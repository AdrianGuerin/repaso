#!/usr/bin/env bash
# Turns a word list from build-wiktionary-wordlist.sh into a Repaso deck,
# adding the definite article to nouns (le/la/l' in French, il/lo/la/l' in
# Italian) so the gender is learned with the word.
#
# Usage: scripts/build-wordlist-deck.sh LIST CODE FROM TO DECK_ID "Name" "Description" > decks/DECK_ID.json
#   e.g. scripts/build-wordlist-deck.sh scripts/wordlists/fr.tsv fr 1 500 french-top-500 \
#          "French: 500 most common words" "The 500 most frequent French words..." > decks/french-top-500.json
set -euo pipefail
LIST="$1"; CODE="$2"; FROM="$3"; TO="$4"; ID="$5"; NAME="$6"; DESC="$7"
UPDATED="${UPDATED:-1764763200000}"

LC_ALL=C.UTF-8 awk -F'\t' -v CODE="$CODE" -v FROM="$FROM" -v TO="$TO" \
  -v ID="$ID" -v NAME="$NAME" -v DESC="$DESC" -v UPDATED="$UPDATED" '
function jesc(x) { gsub(/\\/, "\\\\", x); gsub(/"/, "\\\"", x); return x }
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
function vowel(w) { return w ~ /^[aeiouyàâäéèêëîïôöùûüœæAEIOUÉÈÊ]/ }
# French: elide before a vowel or a mute h; "h aspiré" words keep le/la.
function fr_article(w, g,    h) {
  h = w ~ /^h/ && !(w in aspirate)
  if (vowel(w) || h) return "l\047" w (g == "m" ? " (m.)" : g == "f" ? " (f.)" : "")
  if (g == "m") return "le " w
  if (g == "f") return "la " w
  return "le/la " w
}
function it_article(w, g) {
  if (g == "mf") return vowel(w) ? "l\047" w : (w ~ /^(s[^aeiou]|z|gn|ps|pn|x|y)/ ? "lo/la " w : "il/la " w)
  if (g == "f") return vowel(w) ? "l\047" w " (f.)" : "la " w
  if (g == "m") {
    if (vowel(w)) return "l\047" w " (m.)"
    if (w ~ /^(s[^aeiouàèéìòù]|z|gn|ps|pn|x|y)/) return "lo " w
    return "il " w
  }
  return w
}
BEGIN {
  split("hache haie haine hall halte hamac hamburger hamster hanche handicap hangar hareng haricot harpe hasard hâte hausse haut hauteur héros hérisson hibou hiérarchie hockey homard honte hors hotte housse hublot huit hurlement hutte", a, " ")
  for (i in a) aspirate[a[i]] = 1
  if (CODE == "fr") LANG = "French"; else if (CODE == "it") LANG = "Italian"; else LANG = CODE
  printf "{\n  \"format\": \"repaso-deck\",\n  \"version\": 1,\n  \"deck\": {\n"
  printf "    \"id\": \"%s\",\n    \"name\": \"%s\",\n    \"description\": \"%s\",\n", jesc(ID), jesc(NAME), jesc(DESC)
  printf "    \"source\": \"Built with scripts/build-wiktionary-wordlist.sh and scripts/build-wordlist-deck.sh: word frequencies from hermitdave/FrequencyWords (CC BY-SA 4.0) and definitions from English Wiktionary via kaikki.org (CC BY-SA), trimmed and with hand fixes (scripts/overrides/%s.tsv). This deck is shared under CC BY-SA 4.0.\",\n", CODE
  printf "    \"updatedAt\": %s\n  },\n  \"cards\": [\n", UPDATED
}
$1 < FROM || $1 > TO { next }
{
  w = $2; pos = $3; g = $4; back = $5
  front = w
  if (pos == "n") front = CODE == "fr" ? fr_article(w, g) : CODE == "it" ? it_article(w, g) : w
  id = w "-" pos
  gsub(/[^[:alnum:]-]/, "_", id)
  printf "%s    {\"id\": \"%s-%s\", \"front\": \"%s\", \"back\": \"%s\", \"pos\": \"%s\"}", (made++ ? ",\n" : ""), CODE, jesc(id), jesc(front), jesc(nodup(back)), pos
}
END { printf "\n  ]\n}\n" }
' "$LIST"
