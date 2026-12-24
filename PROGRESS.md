# Progress

**Play it:** https://skipper551.github.io/drone-carrier/ (deployed from `main` on every push; no setting needs changing).

**Hard stop:** 05:00 UTC, Friday 25 December 2026. See DECISIONS.md.

## Now

- Step 4 (crew, fire, flooding) is on `main`: simulation, table, bridge and outside. A fresh playtest of it is running; its five worst points come next.
- Step 6 (standing rules) is on `main` without the weapon part: engine, editor (key B), flags where rules act, starter book.
- The outside view (step 10) is being built in the worktree `agent-af9d3d11a2e334cf8`.
- Step 7: Bad weather and the bot players are being built in the worktree `agent-ab12747bed7d4a4ef`.
- **Step 5 (ship weapons) is on hold.** The usage-policy safeguards of the AI models stopped it twice on 24 December, each time on the first step: at 07:38 UTC in this project's own session, and at 12:23 UTC in a separate session on another model that the owner had asked for. How to go on is for the owner to decide. Nothing of it is on `main`; about 250 unreviewed lines of the first attempt lie uncommitted in the worktree `agent-ac4bc08cb2d308a47` and go away with this machine. On hold with it: the weapon part of the rules, Saturation, and the missions of the strike, jammer, submarine hunter and swarm drones.

## Works

- Simulation: ship motion and weather, power, catapults, flight and landing with honest odds, landings in line, deck tows, lifts, reservations, charging, loadouts, repairs, plans. Contacts that can be late, wrong or false, other vessels and aircraft, drone missions that complete. Fire, smoke, flooding, doors and sixty named people who respond by themselves. Scenario director with First watch and a sandbox.
- Table: flight deck and hangar stacked, dragging aircraft, wind dial, power, sea chart with contacts, landing stack, launch and landing odds, coach lines, end screen, phone layout (sideways).
- Bridge: look up from the table without a cut, stations with live displays, crew, sea, sky, deck traffic, sound. On a landing the view goes to the aft glass and follows the drone in.
- First watch can be won and lost: S-03 has to identify the stranger, N-09 has to stop the runaway drone.
- The ship is 220 m long since the owner's feedback of 24 December.
- Fire, flooding, doors and crew teams on the table, with crisis cards. Damaged gear works worse.
- Standing rules for deck, flight, power, helm and crew: written as a sentence, no typing. Conflicts are shown while writing and where they happen.
- More than 500 tests.

## Broken or missing

- Ship weapons (on hold, see above), scenarios 2 and 3, endless, and the strike, jammer, submarine hunter and swarm drones' own missions (they belong to the part that is on hold).
- With N-09 ready on the catapult, the runaway drone is stopped every time. Possibly too easy.
- Attack, escort, rescue and deliver missions are covered by tests, but nobody has played them.
- Nobody has listened to the sound yet. A real touch screen has not been tried.
- Rules: the pause between two goes cannot be set in the editor, and there is no history view.

## Next

1. Fix the five worst points of the playtest of fire and flooding.
2. Land Bad weather and the bots, then the outside view.
3. Endless without combat: searches, rescues, deliveries, escorts, breakdowns, weather. Built so that raids can be added later.
4. Night operations, linked patrol, scenario editor.
5. As long as the ship weapons are on hold: take their dead controls (Weapons panel, power line) off the table.

## How to continue from a cold start

1. Read BRIEF.md, DECISIONS.md, PLAN.md, then the relevant file in `docs/`.
2. `npm ci`, `npm run dev`. `npm run check` runs types, tests and build.
3. Play from the command line with `scripts/play.mjs` (usage at the top of the file).
4. Commit, then `bash scripts/land.sh` to land on `main`.
