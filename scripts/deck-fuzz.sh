#!/usr/bin/env bash
# Long run of random decks and random orders with the impossible-state checks on.
#   bash scripts/deck-fuzz.sh [decks per process, 100] [first seed, 1000] [processes, 2]
set -euo pipefail
cd "$(dirname "$0")/.."
decks="${1:-100}"; seed="${2:-1000}"; jobs="${3:-2}"; pids=(); bad=0
for ((i = 0; i < jobs; i++)); do DECK_FUZZ="$decks" DECK_FUZZ_FROM=$((seed + i * decks)) npx vitest run tests/deck-fuzz.test.ts & pids+=($!); done
for p in "${pids[@]}"; do wait "$p" || bad=1; done
exit "$bad"
