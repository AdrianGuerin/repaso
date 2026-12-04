#!/usr/bin/env bash
# Writes decks/index.json: the deck library shown under Decks -> Library.
# Each LIBRARY line: deck id | language (group heading) | level | label shown
# in the list. The deck keeps its full name (with the language) once added.
set -euo pipefail
cd "$(dirname "$0")/.."

LIBRARY="
spanish-essentials|Spanish|Essentials|Essentials: everyday words by topic
spanish-top-500|Spanish|Beginner|Beginner: 500 most common words
spanish-501-1500|Spanish|Intermediate|Intermediate: next 1,000 most common words
french-essentials|French|Essentials|Essentials: everyday words by topic
french-top-500|French|Beginner|Beginner: 500 most common words
french-501-1500|French|Intermediate|Intermediate: next 1,000 most common words
italian-essentials|Italian|Essentials|Essentials: everyday words by topic
italian-top-500|Italian|Beginner|Beginner: 500 most common words
italian-501-1500|Italian|Intermediate|Intermediate: next 1,000 most common words
"

jget() { grep -m1 -o "\"$1\": \"[^\"]*\"" "$2" | sed 's/^"[^"]*": "//; s/"$//'; }

{
  printf '{\n  "format": "repaso-library",\n  "version": 1,\n  "decks": [\n'
  first=1
  while IFS="|" read -r id lang level label; do
    [ -z "$id" ] && continue
    f="decks/$id.json"
    n=$(grep -c "^ *{\"id\": " "$f")
    [ $first = 1 ] || printf ',\n'
    first=0
    # version = the deck file's updatedAt; the app offers an update when it changes
    v=$(grep -m1 -o '"updatedAt": [0-9]*' "$f" | grep -o '[0-9]*$')
    printf '    {"id": "%s", "file": "%s", "language": "%s", "level": "%s", "label": "%s", "name": "%s", "description": "%s", "cards": %d, "version": %s}' \
      "$id" "$f" "$lang" "$level" "$label" "$(jget name "$f")" "$(jget description "$f")" "$n" "$v"
  done <<< "$LIBRARY"
  printf '\n  ]\n}\n'
} > decks/index.json
echo "Wrote decks/index.json"
