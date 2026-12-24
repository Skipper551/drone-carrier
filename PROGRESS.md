# Progress

**Play it:** https://skipper551.github.io/drone-carrier/ (deployed from `main` on every push; no setting needs changing).

**Hard stop:** 05:00 UTC, Friday 25 December 2026. See DECISIONS.md.

## Now

Step 3 of the brief (sensors, contacts, drone missions) and step 4 (crew, fire, flooding) are being built side by side in worktrees `agent-ac4bc08cb2d308a47` and `sim-crew`. Both land on `main` in small steps.

## Works

- Simulation: ship motion and weather, power, catapults, flight and landing with honest odds, landings in line, deck tows, lifts, reservations, charging, loadouts, repairs, plans. Scenario director with First watch and a sandbox.
- Table: flight deck and hangar stacked, dragging aircraft, wind dial, power, sea chart, landing stack, launch and landing odds, coach lines, end screen, phone layout (sideways).
- Bridge: look up from the table without a cut, stations with live displays, crew, sea, sky, deck traffic, sound. On a landing the view goes to the aft glass and follows the drone in.
- The ship is 220 m long since the owner's feedback of 24 December.
- Step 2 is closed: a fresh player's five worst complaints are fixed (silent end of the watch, two landings blocking each other for good, LAND turning into WAVE OFF under the cursor, charging advice that did nothing, a landing hidden behind a wall).
- 270 tests: hand checks, honest odds, random decks, random landing groups, impossible-state checks, determinism.

## Broken or missing

- Contacts and hostiles, weapons, crew work, fire and flooding, standing rules, scenarios 2 and 3, endless.
- Escort, intercept, attack, rescue and deliver only fly to the target so far, so "Runaway drone" in First watch cannot be won yet and costs 45 confidence.
- Nobody has listened to the sound yet. Rain, fog and night have not been looked at from the bridge. A real touch screen has not been tried.

## Next

1. Land steps 3 and 4 in the simulation, then show them on the table (contacts, compartments, crew) and the bridge (alarms, smoke, light).
2. One fresh playtest, fix its five points.
3. Then steps 5 to 10 and the extras, in the order of the brief.

## How to continue from a cold start

1. Read BRIEF.md, DECISIONS.md, PLAN.md, then the relevant file in `docs/`.
2. `npm ci`, `npm run dev`. `npm run check` runs types, tests and build.
3. Play from the command line with `scripts/play.mjs` (usage at the top of the file).
4. Commit, then `bash scripts/land.sh` to land on `main`.
