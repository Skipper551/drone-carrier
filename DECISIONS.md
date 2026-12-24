# Decisions

Newest at the bottom of each section. Each line: what was decided, and why.

## Process

- **Hard stop: 05:00 UTC, Friday 25 December 2026** (owner's instruction). Nothing large starts after 04:00. By 04:30 main is deployed, playable and pushed with PROGRESS.md current. All work and agents stop by 04:50.
- **Usage is the bottleneck, not time** (owner's instruction). At most three agents at once and only on truly independent work, one agent per step for review and playtest, build order kept, main playable after every step.
- Work lands straight on `main` (owner's instruction), always through `scripts/land.sh`, which rebases, typechecks, tests and builds first.
- The three plan reviews in `docs/` (`ui-spec.md`, `game-design.md`, `tech-review.md`) are adopted as the baseline. Exceptions are listed below. Order of authority: BRIEF, DECISIONS, PLAN, docs.

## Simulation

- 10 steps per second, plain JSON state, own maths library. Browsers may round `Math.sin` differently, which would break replays, so the simulation uses only exactly specified operations. A test enforces it.
- Random numbers: one stream per subsystem, plus a stateless `roll(seed, stream, entity, n)` for landings, hits and seeker weave, so one more drone does not reshuffle everyone's luck.
- `drone.place` is the only record of where a drone is. Lifts and catapults do not keep a copy.
- A tow gets its robot, whole corridor, destination, lift and strip token in one go or waits holding nothing. That makes deadlock between tows impossible.
- Events (`state.events`) carry sound, shake and flashes. Views never guess what happened by comparing states.
- `applyOrder` refusals are pure: nothing in the state changes. Reasons are structured (`code, text, refs, actual, limit, fix`) so the interface can point at the culprit.
- Truth about other vessels lives apart from the picture (`actors` and `contactTruth` against `contacts`). Rules and the table may read only `contacts`.

## Ship and deck

- *DCV Halcyon*, flight deck 168 x 54 m, strip angled about 10 degrees to port. Coordinates come from the reviewer's computed corrections; a layout test guards them.
- The strip and the catapults feel different winds because of the angle. The overlap between "good to launch" and "good to land" is the skill.
- Scout span is 18 m spread (review suggested 20 to 21): it still needs P1 and P2 empty to launch from catapult 1, but clears catapult 2, which gives the two catapults different characters.
- Landings and launches outside limits are allowed at shown odds. The interface shows the odds, never a bare number without its main cause.
- Two tow robots per level. They do not ride lifts.
- Wing folding needs no crew. Loadouts, repairs and reloads do.

## Interface

- "Fine" has no colour. Hue is only for attention, loss, wind and selection (review point 5). This replaces the cyan in the first plan.
- Flight deck and hangar are drawn together, stacked, so one drag goes from hangar bay to catapult.
- The table is a *sheet* measured in CSS pixels. The hologram and the DOM panels share it, and the DOM layer is glued to the table in 3D as the camera moves.
- No "turn into wind" button on the wind polar: finding the wind is the skill. A standing rule can do it later.
- Fonts: B612 and B612 Mono (made for cockpit displays, Open Font License), Saira Stencil One for paint on the real deck.
- No pointer lock on the bridge. The browser would take Escape, and the cursor is needed for the stations.
