# Progress

**Play it:** https://skipper551.github.io/drone-carrier/ (deployed from `main` on every push; no setting needs changing).

**Hard stop:** 05:00 UTC, Friday 25 December 2026. See DECISIONS.md.

## Now

- Step 4 (crew, fire, flooding) is on `main` and playtested. The table side of its worst points is fixed; the crew side (wound clocks, magazine warnings, calls for a second team) is being built in the worktree `sim-crew2`.
- Step 6 (standing rules) is on `main`: engine, editor (key B), flags where rules act, starter book. New: a rule can send the quickest interceptor at a hostile contact.
- The outside view (step 10) is being built in the worktree `agent-af9d3d11a2e334cf8`.
- Step 7: First watch, Bad weather and Saturation and Endless are on `main` with bot players. A fresh player is trying Bad weather, then Saturation and Endless need one.
- **Step 5 is now "defend with drones"**, the owner's decision of 24 December: no weapons on the hull, the interceptors are the defence. Reason: the usage-policy safeguards of the AI models refused to build the ship weapons twice (07:38 and 12:23 UTC). Do not retry that with other wording or models unless the owner asks. Nothing of it is on `main`; about 250 unreviewed lines lie uncommitted in the worktree `agent-ac4bc08cb2d308a47`. Design: `docs/game-design.md`, scenario 3 and Endless.

## Works

- Simulation: ship motion and weather, power, catapults, flight and landing with honest odds, landings in line, deck tows, lifts, reservations, charging, loadouts, repairs, plans. Contacts that can be late, wrong or false, other vessels and aircraft, drone missions that complete. Fire, smoke, flooding, doors and sixty named people who respond by themselves. Scenario director with First watch and a sandbox.
- Table: flight deck and hangar stacked, dragging aircraft, wind dial, power, sea chart with contacts, landing stack, launch and landing odds, coach lines, end screen, phone layout (sideways).
- Bridge: look up from the table without a cut, stations with live displays, crew, sea, sky, deck traffic, sound. On a landing the view goes to the aft glass and follows the drone in.
- First watch can be won and lost: S-03 has to identify the stranger, N-09 has to stop the runaway drone.
- The ship is 220 m long since the owner's feedback of 24 December.
- Fire, flooding, doors and crew teams on the table, with crisis cards. Damaged gear works worse.
- Standing rules for deck, flight, power, helm and crew: written as a sentence, no typing. Conflicts are shown while writing and where they happen.
- Bad weather (search and rescue in a front) and Saturation (three waves, one catapult, a fire below, a corvette) can be won and lost. Raids show as one card for each direction with the fighter that gets there first.
- The watch saves itself in the browser and can be continued from the start screen (same build only).
- Start screen with the four watches, best scores kept in the browser, a live ship behind it. "Choose another watch" in the menu and "Other watches" on the end screen lead back.
- All eight drone types have work: the submarine hunter lays listening buoys, the swarm spends its units on raiders, the jammer hides the ship (all three in Endless).
- Night watch: deck lights dark, for landing or full, a watcher who looks for them, rule words for lamps and night.
- Endless: fifteen kinds of calls, faults and weather, drawn from the seed, never the same family twice in a row. Pressure goes up a step every three and a half minutes, night falls, and every eight minutes there is a quiet stretch with one wish (airframe, repair party, relief crew). Score and best watch on the end screen. The careful bot lasts about 25 minutes, doing nothing 14 to 21.
- Bots over 24 games each: Saturation careful about 45 percent, reckless 33, standing rules alone about 8, doing nothing 0. Numbers for the others: `npx tsx scripts/bots.ts 200`.
- More than 540 tests, and every landing opens all scenarios in a browser.

## Broken or missing

- Ship weapons (left out, see above). The jammer, submarine hunter and swarm drones have no missions of their own yet.
- With N-09 ready on the catapult, the runaway drone is stopped every time. Possibly too easy.
- Attack, escort, rescue and deliver missions are covered by tests, but nobody has played them.
- Nobody has listened to the sound yet. A real touch screen has not been tried.
- Rules: the pause between two goes cannot be set in the editor, and there is no history view.

## Next

1. Fix the worst points of the Bad weather playtest, then a fresh playtest of Saturation.
2. Fixes from the playtests of Bad weather, Saturation and Endless.
3. The outside view, then art, sound and performance.
4. Night operations, linked patrol, scenario editor.

## How to continue from a cold start

1. Read BRIEF.md, DECISIONS.md, PLAN.md, then the relevant file in `docs/`.
2. `npm ci`, `npm run dev`. `npm run check` runs types, tests and build.
3. Play from the command line with `scripts/play.mjs` (usage at the top of the file).
4. Commit, then `bash scripts/land.sh` to land on `main`.
