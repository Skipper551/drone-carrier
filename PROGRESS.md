# Progress

**Play it:** https://skipper551.github.io/drone-carrier/ (deployed from `main` on every push; no setting needs changing).

**Hard stop:** 05:00 UTC, Friday 25 December 2026. See DECISIONS.md.

## Now

Step 1: simulation core and the first table view.

## Works

- Project skeleton, tests, production build, GitHub Pages deployment.
- Shared state types, ship layout, deterministic maths, order and step skeletons.

## Broken or missing

- Everything else. Systems are stubs.

## Next

- Step 1 in four parallel tracks: ship and flight, deck, table, bridge and camera.

## How to continue from a cold start

1. Read BRIEF.md, DECISIONS.md, PLAN.md, then the relevant file in `docs/`.
2. `npm ci`, `npm run dev`. `npm run check` runs types, tests and build.
3. Play from the command line with `scripts/play.mjs` (usage at the top of the file).
4. Commit, then `bash scripts/land.sh` to land on `main`.
