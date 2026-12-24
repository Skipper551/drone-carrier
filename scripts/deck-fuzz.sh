#!/usr/bin/env bash
# Long run of random decks and random orders with the impossible-state checks on, 400 decks unless told otherwise.
set -euo pipefail
cd "$(dirname "$0")/.."
DECK_FUZZ="${1:-400}" npx vitest run tests/deck-fuzz.test.ts
