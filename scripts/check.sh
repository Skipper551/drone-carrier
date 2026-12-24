#!/usr/bin/env bash
# Typecheck, tests and production build side by side, then every scenario once in the browser. Fails if any of them fails.
cd "$(dirname "$0")/.." || exit 1
t=$(mktemp -d)
npx tsc --noEmit >"$t/types" 2>&1 & a=$!
npx vitest run >"$t/tests" 2>&1 & b=$!
npx vite build >"$t/build" 2>&1 & c=$!
bad=0
wait $a || { echo "== types FAILED"; tail -40 "$t/types"; bad=1; }
wait $b || { echo "== tests FAILED"; tail -80 "$t/tests"; bad=1; }
wait $c || { echo "== build FAILED"; tail -30 "$t/build"; bad=1; }
[ $bad = 0 ] && { node scripts/smoke.mjs >"$t/smoke" 2>&1 || { cat "$t/smoke"; bad=1; }; }
[ $bad = 0 ] && { grep -E "Tests|Duration" "$t/tests"; echo "check: all passed"; }
rm -rf "$t"; exit $bad
