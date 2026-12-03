#!/usr/bin/env bash
# Writes decks/index.json: the deck library shown under Decks -> Library.
# Add a line to LIBRARY to list a new deck file (language and level are only
# used for grouping and labels).
set -euo pipefail
cd "$(dirname "$0")/.."

LIBRARY="
spanish-top-500|Spanish|Beginner
spanish-501-1500|Spanish|Intermediate
french-top-500|French|Beginner
french-501-1500|French|Intermediate
italian-top-500|Italian|Beginner
italian-501-1500|Italian|Intermediate
"

jget() { grep -m1 -o "\"$1\": \"[^\"]*\"" "$2" | sed 's/^"[^"]*": "//; s/"$//'; }

{
  printf '{\n  "format": "repaso-library",\n  "version": 1,\n  "decks": [\n'
  first=1
  while IFS='|' read -r id lang level; do
    [ -z "$id" ] && continue
    f="decks/$id.json"
    n=$(grep -c "^ *{\"id\": " "$f")
    [ $first = 1 ] || printf ',\n'
    first=0
    printf '    {"id": "%s", "file": "%s", "language": "%s", "level": "%s", "name": "%s", "description": "%s", "cards": %d}' \
      "$id" "$f" "$lang" "$level" "$(jget name "$f")" "$(jget description "$f")" "$n"
  done <<< "$LIBRARY"
  printf '\n  ]\n}\n'
} > decks/index.json
echo "Wrote decks/index.json"
