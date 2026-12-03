#!/usr/bin/env bash
# Builds a frequency-ranked word list (word -> short English meaning) for one
# language from:
#   - a FrequencyWords list (hermitdave/FrequencyWords, CC BY-SA 3.0):
#     "<word> <count>" per line, from film/TV subtitles
#   - the kaikki.org extract of English Wiktionary for that language (JSONL,
#     CC BY-SA): https://kaikki.org/dictionary/<Language>/
#
# Inflected forms are folded into their dictionary form using Wiktionary's
# "form of" senses (est -> être, avons -> avoir), so verbs rank by all their
# forms combined. One card per word: meanings from all its parts of speech.
#
# Output (TSV, most frequent first): rank, word, pos, gender, back
#   pos    = "n" when every meaning is a noun (the deck builder adds an article)
#   gender = m / f / mf for nouns, else empty
#
# Overrides (optional): word<TAB>pos<TAB>gender<TAB>back, for words where the
# automatic meaning is wrong; a back of "-" drops the word.
#
# Usage: scripts/build-wiktionary-wordlist.sh French fr fr_50k.txt fr.jsonl 1600 scripts/overrides/fr.tsv > scripts/wordlists/fr.tsv
set -euo pipefail
LANGNAME="$1"
CODE="$2"
FREQ="$3"
DICT="$4"
LIMIT="${5:-3000}"
OVR="${6:-}"

LC_ALL=C.UTF-8 awk -v LANGNAME="$LANGNAME" -v CODE="$CODE" -v LIMIT="$LIMIT" -v OVR="$OVR" '
function trim(x) { sub(/^[ ,.;]+/, "", x); sub(/[ ,.;:]+$/, "", x); return x }
function useless(g) {
  return g ~ /(plural|feminine|masculine|alternative|obsolete|archaic|dated|misspelling|abbreviation|initialism|apocopic|clipping|diminutive|augmentative|superlative|comparative|eye dialect|pronunciation spelling|nonstandard|contraction|inflection|form|participle|equivalent|ellipsis) (of|form)/ || g ~ /^(used|forms|denotes|indicates|expresses|points|substitutes|dependent|a pronoun|see |name of|the letter|the name|initialism|abbreviation|compound of)/ || g ~ /(senses|\\|-script letter|letter of the|the note )/
}
# Shorten one Wiktionary gloss into card-sized senses and add them.
function addgloss(key, g,    parts, np, i, p) {
  gsub(/\\"/, "\"", g)
  gsub(/\[[^]]*\]/, "", g)
  while (g ~ /\([^()]*\)/) gsub(/ *\([^()]*\)/, "", g)
  np = split(g, parts, /; */)
  for (i = 1; i <= np; i++) {
    p = trim(parts[i]); gsub(/[][]/, "", p)
    if (p == "" || p == w || useless(tolower(p)) || length(p) > 40) continue
    if (index("; " gl[key] ";", "; " p ";")) continue
    if (cnt[key] >= 3) return
    gl[key] = (cnt[key] ? gl[key] "; " : "") p
    cnt[key]++
  }
}
BEGIN {
  BADTAGS = "obsolete|archaic|dated|rare|misspelling|nonstandard|slang|vulgar|derogatory|offensive|pejorative|Internet|regional|dialectal|Quebec|Canada|Belgium|Switzerland|Louisiana|Africa|Tuscany|Southern-Italy|Northern-Italy|figuratively|euphemistic|humorous|ironic|historical|poetic|literary"
  SKIPPOS = "^(name|character|symbol|punct|prefix|suffix|infix|interfix|circumfix|affix|abbrev|phrase|proverb|romanization|letter|num-letter)$"
  BADTOPICS = "music|philosophy|psychoanalysis|heraldry|chess|card-games|nautical|mineralogy|alchemy"
  WORDPAT = "\"word\": \"([^\"]*)\", \"lang\": \"" LANGNAME "\", \"lang_code\": \"" CODE "\""
  FUNCPOS = "^(article|pron|det|prep|conj)$"
  if (OVR != "") while ((getline line < OVR) > 0) {
    if (line ~ /^#/ || line !~ /\t/) continue
    split(line, o, "\t"); ovr[o[1]] = o[4]; ovrpos[o[1]] = o[2]; ovrgd[o[1]] = o[3]
  }
}
# ---- pass 1: frequency list -----------------------------------------------
FNR == NR {
  if (n >= 20000) next
  n++; fw[n] = $1; fc[n] = $2; infreq[$1] = $2
  next
}
# ---- pass 2: Wiktionary entries ------------------------------------------
{
  if (!match($0, /^\{"pos": "([^"]+)"/, m)) next
  pos = m[1]
  if (pos ~ SKIPPOS) next
  if (!match($0, WORDPAT, m)) next
  w = m[1]
  if (!(w in infreq)) next
  key = w SUBSEP pos
  if (!((w, pos) in seenpos)) { seenpos[w, pos] = 1; poslist[w] = poslist[w] " " pos }
  if (pos == "noun" && !(key in gender) && match($0, /"head_templates": \[\{"name": "[a-z]+-noun", "args": \{"1": "([^"]*)"/, g)) gender[key] = g[1]

  s = index($0, "\"senses\": [")
  if (!s) next
  rest = substr($0, s + 10)
  # Senses end where the pronunciation list (or the top-level word) starts;
  # tags past that point belong to pronunciations, not meanings.
  e = index(rest, "], \"sounds\": [")
  if (!e) e = index(rest, "\"word\": \"" w "\", \"lang\"")
  if (e) rest = substr(rest, 1, e)
  # Within a sense: topics, links, raw_glosses, glosses, tags, id, categories.
  while (match(rest, /[{ ]"glosses": \["((\\.|[^"\\])*)"/, gm)) {
    g1 = gm[1]
    before = substr(rest, 1, RSTART)
    rest = substr(rest, RSTART + RLENGTH)
    topics = match(before, /"topics": \[([^]]*)\][^}]*$/, tp) ? tp[1] : ""
    idp = index(rest, "\"id\": \"")
    region = idp ? substr(rest, 1, idp) : rest
    tags = match(region, /^[^{]*"tags": \[([^]]*)\]/, tm) ? tm[1] : ""
    if (topics ~ BADTOPICS) continue
    if (match(region, /^[^{]*"form_of": \[\{"word": "([^"]*)"/, fm)) {
      if (tags !~ ("obsolete|archaic|misspelling|nonstandard|rare|dated") && fm[1] != w && !((w, fm[1]) in seenform)) {
        seenform[w, fm[1]] = 1
        forms[w] = forms[w] "\t" fm[1]
      }
      continue
    }
    if (tags ~ BADTAGS) continue
    if (pos == "noun" && !(key in gender)) {
      if (tags ~ /"masculine"/ && tags ~ /"feminine"/) gender[key] = "mf"
      else if (tags ~ /"masculine"/) gender[key] = "m"
      else if (tags ~ /"feminine"/) gender[key] = "f"
    }
    addgloss(key, g1)
  }
  next
}
END {
  # Score dictionary forms: a word that is an inflected form passes its count
  # to its dictionary form(s). If it is also a word in its own right it keeps
  # half (function words keep all: "tu" is not counted as a form of "taire",
  # and a form whose own meanings are only nouns, like "est" = east, keeps 1/4).
  for (i = 1; i <= n; i++) {
    w = fw[i]; c = fc[i]
    own = 0; fn = 0; nonnoun = 0
    np = split(poslist[w], pl, " ")
    for (j = 1; j <= np; j++) if ((w SUBSEP pl[j]) in gl) {
      own = 1
      if (pl[j] ~ FUNCPOS || pl[j] == "adv") fn = 1
      if (pl[j] != "noun") nonnoun = 1
    }
    nt = (w in forms) ? split(substr(forms[w], 2), tg, "\t") : 0
    if (fn) nt = 0
    keep = !nt ? 1 : !own ? 0 : nonnoun ? 0.5 : 0.25
    # Several dictionary forms ("sono" = essere / suonare): split by how
    # common each one is on its own, so the everyday verb gets nearly all.
    tot = 0; for (j = 1; j <= nt; j++) tot += infreq[tg[j]] + 1
    for (j = 1; j <= nt; j++) score[tg[j]] += c * (1 - keep) * (infreq[tg[j]] + 1) / tot
    if (own || (w in ovr)) score[w] += c * (own ? keep : 1)
  }
  split("article pron det prep conj adv verb adj num noun intj particle contraction", order, " ")
  PROCINFO["sorted_in"] = "@val_num_desc"
  rank = 0
  for (w in score) {
    if (rank >= LIMIT) break
    if (w ~ /^-|\047$/) continue
    hasfn = 0
    for (j = 1; j in order; j++) if ((w SUBSEP order[j]) in gl && order[j] ~ FUNCPOS) hasfn = 1
    back = ""; k = 0; firstpos = ""; allnoun = 1; gd = ""
    for (j = 1; j in order; j++) {
      key = w SUBSEP order[j]
      if (!(key in gl)) continue
      if (order[j] == "noun" && hasfn) continue
      if (order[j] != "noun") allnoun = 0
      else gd = gender[key]
      if (firstpos == "") firstpos = order[j]
      np = split(gl[key], parts, "; ")
      for (q = 1; q <= np && k < 3; q++) {
        if (index("; " back ";", "; " parts[q] ";")) continue
        if (length(back) + length(parts[q]) > 55 && k > 0) break
        back = (k ? back "; " : "") parts[q]; k++
      }
    }
    pos = allnoun ? "n" : firstpos
    if (gd ~ /^mf|^m.*f/) gd = "mf"
    else if (gd ~ /^m/) gd = "m"
    else if (gd ~ /^f/) gd = "f"
    else gd = ""
    if (!allnoun) gd = ""
    if (w in ovr) {
      if (ovr[w] == "-") continue
      back = ovr[w]
      if (ovrpos[w] != "") pos = ovrpos[w]
      gd = ovrpos[w] == "n" ? ovrgd[w] : ovrpos[w] != "" ? "" : gd
    }
    if (back == "") continue
    rank++
    printf "%d\t%s\t%s\t%s\t%s\n", rank, w, pos, gd, back
  }
}
' "$FREQ" "$DICT"
