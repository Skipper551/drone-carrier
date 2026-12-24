# Progress

**Play it:** https://skipper551.github.io/drone-carrier/ (deployed from `main` on every push; no setting needs changing).

**Hard stop:** 05:00 UTC, Friday 25 December 2026. See DECISIONS.md.

## Now

- Step 4 (crew, fire, flooding): the simulation is finished on `main`. The table shows and directs it. The bridge and outside view are being built in the worktree `agent-af9d3d11a2e334cf8`.
- Step 6 (standing rules), without the weapon part: the engine is on `main`, the editor is being built in the worktree `agent-a80fe3958046e1094`.
- Step 7: Bad weather and the bot players are being built in the worktree `agent-ab12747bed7d4a4ef`.
- **Step 5 (ship weapons) is on hold.** The agent building it was stopped by the model provider's usage-policy safeguards at 07:38 UTC on 24 December, on its first step. The message says this sometimes happens with normal requests, and suggests rephrasing in a new session or changing the model. That is for the owner to decide. Its unfinished, unreviewed changes are uncommitted in the worktree `agent-ac4bc08cb2d308a47`; nothing of them is on `main`.

## Works

- Simulation: ship motion and weather, power, catapults, flight and landing with honest odds, landings in line, deck tows, lifts, reservations, charging, loadouts, repairs, plans. Contacts that can be late, wrong or false, other vessels and aircraft, drone missions that complete. Fire, smoke, flooding, doors and sixty named people who respond by themselves. Scenario director with First watch and a sandbox.
- Table: flight deck and hangar stacked, dragging aircraft, wind dial, power, sea chart with contacts, landing stack, launch and landing odds, coach lines, end screen, phone layout (sideways).
- Bridge: look up from the table without a cut, stations with live displays, crew, sea, sky, deck traffic, sound. On a landing the view goes to the aft glass and follows the drone in.
- First watch can be won and lost: S-03 has to identify the stranger, N-09 has to stop the runaway drone.
- The ship is 220 m long since the owner's feedback of 24 December.
- Fire, flooding, doors and crew teams on the table, with crisis cards. Damaged gear works worse.
- Standing rules engine for deck, flight, power, helm and crew.
- More than 480 tests.

## Broken or missing

- Ship weapons (on hold, see above), the rules editor, scenarios 2 and 3, endless.
- With N-09 ready on the catapult, the runaway drone is stopped every time. Possibly too easy.
- Attack, escort, rescue and deliver missions are covered by tests, but nobody has played them.
- Nobody has listened to the sound yet. Rain, fog and night have not been looked at from the bridge. A real touch screen has not been tried.

## Next

1. Finish step 4 on the table, then on the bridge (alarms, smoke, light), then one fresh playtest and its five fixes.
2. Step 5 when the owner has decided how to go on.
3. Meanwhile, the parts of the later steps that need no ship weapons: standing rules for the deck, Bad weather, night operations.

## How to continue from a cold start

1. Read BRIEF.md, DECISIONS.md, PLAN.md, then the relevant file in `docs/`.
2. `npm ci`, `npm run dev`. `npm run check` runs types, tests and build.
3. Play from the command line with `scripts/play.mjs` (usage at the top of the file).
4. Commit, then `bash scripts/land.sh` to land on `main`.
