# Progress

**Play it:** https://skipper551.github.io/drone-carrier/ (deployed from `main` on every push; no setting needs changing).

**Hard stop:** 05:00 UTC, Friday 25 December 2026. See DECISIONS.md.

## Now

Steps 1 and 2 of the brief side by side: the first playable slice (launch, turn into wind, land, charge) from the table and the bridge.

## Works

- Simulation: ship motion and weather, power, catapults, flight and landing with honest odds, deck tows, lifts, reservations, charging, loadouts, plans. Scenario director with First watch and a sandbox.
- Table: flight deck and hangar stacked, dragging aircraft, wind polar, power, sea chart, landing stack, launch and landing odds, coach lines.
- Bridge: look up from the table without a cut, stations with live displays, crew, sea, sky, deck traffic.
- The ship is 220 m long since the owner's feedback of 24 December.
- More than 200 tests: hand checks, honest odds, random decks, impossible-state checks, determinism.

## Broken or missing

- Sound, contacts and hostiles, weapons, crew work, fire and flooding, standing rules, scenarios 2 and 3, endless.
- Escort, intercept, attack, rescue and deliver only fly to the target so far.
- No fresh playtest of the slice yet. Known already: in First watch the coach says "Click LAND" while another drone is still on the strip.

## Next

1. Finish the deck, table and bridge tracks, play the slice, one fresh playtest agent, fix its five points.
2. Step 3: remaining deck logistics, sensors and contacts. A paused start of the sensors track is on the local branch of the agent worktree `agent-ac4bc08cb2d308a47`, not on main.
3. Then steps 4 to 10 and the extras, in the order of the brief.

## How to continue from a cold start

1. Read BRIEF.md, DECISIONS.md, PLAN.md, then the relevant file in `docs/`.
2. `npm ci`, `npm run dev`. `npm run check` runs types, tests and build.
3. Play from the command line with `scripts/play.mjs` (usage at the top of the file).
4. Commit, then `bash scripts/land.sh` to land on `main`.
