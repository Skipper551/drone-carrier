# Plan

Source of truth for *what*: `BRIEF.md`. This file is the source of truth for *how*. It was attacked by three independent reviewers before any building; their full reports are in `docs/` and are adopted as the detailed design: `docs/game-design.md` (mechanics, numbers, rule vocabulary, scenario beats), `docs/ui-spec.md` (screen layout, colours, grammar, choreography, coach lines, bridge), `docs/tech-review.md` (geometry, reservation rules, state, rendering, tests). Choices made along the way go in `DECISIONS.md`, status in `PROGRESS.md`.

## 1. The game in one paragraph

You command the drone carrier *Halcyon* from a holographic table. Orders are few and physical: move this airframe there, turn the ship, give power to that, send this team, release that weapon. Everything ordered takes time, space, power and people, and every one of those is shared. The player's skill is sequencing. Early on they sequence by hand. Later they write standing rules and deal with the exceptions.

### Design rules that settle arguments

1. **Every refusal names its cause.** "Cannot launch" is never shown alone; "Crosswind 14 kn, limit 10" is.
2. **Limits are risks, not walls, wherever that is believable.** You may land in a bad crosswind. The game shows the odds first.
3. **There is always a way out of a deck jam**, even an expensive one (push it overboard).
4. **Show the consequence while the player is still dragging.** Route, blockers, wind on the new heading, power left over.
5. **Every automatic action says who caused it**: the player, a named rule, or a safety default.
6. **Two seconds.** Fine has no colour. Hue only for: needs a decision (caution), loss under way (bad), wind and water, selection. Every hue has a second channel, pattern or shape.
7. **Nothing takes 60 seconds with no decision in it** at 1x. If it does, shorten it or give it a side effect.

## 2. Architecture

```
src/
  sim/                pure TypeScript. No three.js, no DOM, no Date, no Math.random.
    types.ts          shared state types and orders (lead owns; changes are additive)
    data/             tuning numbers and layout: layout, drones, weapons, power, crew, rules, scenarios
    core/             rng, math, geometry, ids, log
    step.ts           fixed-step orchestrator, calls systems in a fixed order
    orders.ts         validates and applies orders (dispatches to the owning system)
    create.ts         builds a SimState from a scenario and a seed
    systems/          one folder per system: ship, power, deck, flight, sensors, weapons, hostiles, crew, damage, rules, director
    invariants.ts     impossible-state checks, used by tests and bots
  game/               the only mutable client state: loop, speed, save/load, settings, selection, view mode
  view/
    app/              renderer, two-pass compositor, camera rig, quality
    table/            hologram: vector batch, layers, picking, dragging
    bridge/           room, stations, live displays, lighting
    outside/          deck, sea, sky, weather, drones, effects
    models/           procedural airframes, ship, missiles, shared by table/bridge/outside
    ui/               DOM panels over the table
    audio/            procedural sound
  bots/               headless players
scripts/              play harness, screenshots, bot tournaments
tests/                vitest
```

### 2.1 Simulation contract

- Fixed step `DT = 0.1 s` (10 Hz). `step(state)` mutates one plain-JSON state object. No classes, Maps, functions or `undefined` holes in state, so `JSON.stringify` is save, hash and replay.
- Random numbers come from `state.rng`, one 32-bit stream per subsystem, so adding a roll in weather does not reshuffle combat.
- Orders are the only way in: `applyOrder(state, order, source) -> {ok} | {ok:false, reason}`. The player, bots, rules and scenario scripts all use it. Orders are recorded with their tick, so seed + scenario + order log = replay.
- Moving things store their previous pose (`px, py, pz, ph`) so views interpolate without keeping their own truth.
- System order per step: scenario/director → rules → ship+weather → power → crew → damage → deck → flight → hostiles → sensors → weapons/projectiles → taskings/outcome.
- Budget: mean step under 0.25 ms in Node with 30 aircraft and 60 projectiles. Hundreds of bot games must run in minutes on 4 cores.

### 2.2 What the player knows versus what is true

`state.hostiles` is truth and `state.contacts` is the picture. The table, bridge displays, rules and careful weapons read only `contacts`. The view through the glass draws truth, because it is reality. Own drones out of data link are drawn from `drone.lastKnown`.

### 2.3 Views

One WebGL renderer, one camera. The bridge interior sits at its true place on the ship's island, in ship coordinates. Two render passes per frame with the same camera pose: outside (near 1 m, far 40 km), clear depth, inside (near 0.02 m, far 60 m). The outside pass is skipped when no window is in view. The hologram on the table is aligned with the real ship: right on the table is the bow, and right out of the window is also the bow. The player stands on the starboard side of the table facing port, so looking up shows the landing strip through the port windows and the catapults to the right.

**The sheet.** The table glass is a flat sheet measured in CSS pixels, the same size as the window. In table view sheet pixels and screen pixels coincide. The plan is drawn by an immediate-mode vector batch (`HoloBatch`), the panels are DOM, and both are laid out in sheet pixels. The app glues the DOM layer to the table with a CSS `matrix3d` as the camera moves. Table code never thinks in 3D. Contracts: `src/view/contracts.ts`.

Two cameras share one eye: the inside scene is in ship coordinates with the ship still; the outside pose is the interpolated ship attitude times the inside pose. Frames are pinned once: ship (x, y, z) is three (x, z, y); world (x, y, z) is three (x, z, -y).

### 2.4 Performance budget (tracked, not frame rate)

| | Table | Bridge | Window |
|---|---|---|---|
| Draw calls | < 80 | < 180 | < 250 |
| Triangles | < 120k | < 350k | < 600k |

Low quality: half-resolution sea, no shadows, pixel ratio 1.

## 3. The ship

*DCV Halcyon.* Ship frame: x forward, y starboard, origin amidships, metres. Flight deck 168 x 54. Exact numbers in `src/sim/data/layout.ts`.

```
            port
  +--------------------------------------------------------+
  |                      ______ strip end  P1 P2           \
  |            _________/ strip /                CAT 1 =====>|
  | strip ____/   strip  ______/                            |
  |______/  _____/         J1  J2       [pad over cat 2]    |
  | A1 A2 A3 A4  A5 [LIFT2] [ISLAND] [LIFT1] CAT 2 ========>|
  |                                       S1  S2  S3        /
  +--------------------------------------------------------+
            starboard
```

Deliberate trouble in the layout:

- A1 to A3 foul the strip when the row ahead of them is full.
- S is a last-in-first-out street: with S1 taken, S2 and S3 are reached only across catapult 2.
- P spots are reached across catapult 1 or the strip end, and lie under the path of a bolter.
- J spots are handy and push other traffic over the strip.
- A scout spreads 18 m. From catapult 1 it needs P1 and P2 empty.
- The heavy lifter's pad covers catapult 2. Only lift 2 can carry a heavy lifter.
- Chargers exist at some spots only. Loadouts change only in hangar bays.
- A lift that is down is a hole in the deck; a lift that is up is a missing piece of hangar floor.

**Movement.** Airframes have polygon footprints and a turning radius. A tow needs a free tow robot and a path found by A* on a 1.5 m grid with clearance for the moving airframe. Each tow reserves its whole remaining corridor before it starts, so two moves never deadlock each other; the corridor frees behind it. If there is no path the order waits and names the blockers, found by a second search that treats parked aircraft as expensive rather than solid.

**Strip and catapults** are zones. Any footprint or reserved corridor overlapping the strip makes it foul, which waves off landers.

## 4. Systems and headline numbers

All numbers live in `src/sim/data/`. These are the intended feel.

- **Ship.** Top 30 kn, about 75 s from 10 to 25 kn, 90 degree turn about 60 s and 500 m radius, loses about a third of its speed in a hard turn, heels outward up to 7 degrees. First-order yaw response, roll as a damped spring driven by turn, sea and list.
- **Wind over deck** = true wind minus ship velocity, in ship axes. Limits per airframe for headwind, crosswind, pitch. Risk of bolter, hard landing and crash computed by one function used by the sim, the UI preview and the bots.
- **Power.** Reactor 18 notches. Buses: propulsion 8, catapults 4, charging 6, sensors 4, weapons 5, life support 3 (30 in total). Reactor push: +4 notches with rising heat, scram if ignored. Damage removes notches; shedding follows the player's bus priority.
- **Capacitors.** One bank feeds catapults and railgun.
- **Drones.** Launch, transit, on station, return, marshal stack, final, trap, strip, tow. Battery drain by mode. Scout 20 min, interceptor 4 to 5 min, others between. Full charge 90 to 180 s with power to spare.
- **Crew.** 60 people in 12 teams: deck 3x6, repair 3x5, engineering 2x5, medical 2x4, operations 5+4. Teams walk the compartment graph. Members are individuals who can be hurt. Fatigue slows work and raises errors.
- **Damage.** About 20 compartments on two levels plus flight deck zones. Fire, smoke, water, heat, breach per compartment. Doors open, shut or sealed. List and trim from water moments, and list feeds landing risk and tow speed.
- **Weapons.** As briefed. Every seeker of a swarm salvo (the *Hornet's nest* rack, original name pending) is its own projectile with its own weave seed.
- **Sensors.** Detection by range, radar power, weather and jamming. Contacts carry position error, class guess and confidence. Operations teams raise confidence.
- **Rules.** `when / if / then / else` with chips, ordered by priority. The highest rule that wants a resource wins and the loser is logged as overridden. A drone shows the tag of the rule driving it.

## 5. Play length and loss

Scenario 1 about 10 minutes at 1x, 2 and 3 about 15, endless until lost. Loss: ship sinks or capsizes, magazine explosion with no survivors in control, fleet confidence reaches zero, or the scenario's named condition. Each loss shows a short causal chain built from the log.

## 6. Build steps, ownership and parallel work

Rules for parallel agents: each works in its own git worktree, touches only files it owns, and lands on `main` through `scripts/land.sh`, which rebases, runs typecheck, tests and build, and pushes only if all pass. Changes to `types.ts` are additive and small.

| Step (brief order) | Parallel tracks | Owner folders |
|---|---|---|
| 1 Core + ugly table | A: ship, weather, power, flight. B: deck, lifts, tow, pathing. C: table batch, picking, panels. D: room shell, camera rig, outside placeholder. Lead: types, step, loop, harness | `systems/ship,power,flight` / `systems/deck` / `view/table,ui` / `view/app,bridge,outside` |
| 2 The slice | Lead integrates, everyone fixes feel. Gate: fresh players launch and land unaided and want to do it again | |
| 3 Deck logistics, 4 types, power | sim deck / sim flight + sensors / UI | |
| 4 Crew, fire, flooding | sim crew+damage / engineering layer UI / bridge alarms | `systems/crew,damage` |
| 5 Weapons, hostiles | sim weapons+projectiles / hostiles+sensors / weapon UI and trails | `systems/weapons,hostiles,sensors` |
| 6 Rules | engine / editor UI | `systems/rules`, `ui/rules` |
| 7 Scenarios, bots, endless | scenario data+director / bots and balance / end screens | `data/scenarios`, `systems/director`, `bots` |
| 8 Other 4 drones, laser, railgun, decoys | sim / UI+models | |
| 9 Art, sound, performance | models / bridge / audio / perf | `view/models`, `view/audio` |
| 10 Window view | sea+sky / deck+effects | `view/outside` |
| Extras | night, linked patrol, scenario editor | |

After each step: bots run with invariants on, a fresh agent plays the deployed build through a real browser and lists the five most annoying things, and those are fixed first.

## 7. Testing

- Unit tests per system, determinism test (same seed and orders give the same hash, also through save and load mid-run).
- Invariants checked every step in tests and bot games: no overlapping footprints, one place per drone, power within budget, crew never cross sealed doors, weapons fire inside arcs and not through the ship, no permanent deck deadlock.
- Bots: careful, reckless, idle, rules-only, plus single-tactic bots (all weapons free, never turn into wind, spam one drone type). Hundreds of seeds per scenario, results in `reports/`.
- Browser: Playwright on the installed Chrome. `scripts/play.mjs` keeps a browser open so an agent can click, drag, press keys and take screenshots.
