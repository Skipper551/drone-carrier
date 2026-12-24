# Architecture review

Written by the architecture critic before building started. Adopted. Where it disagrees with PLAN.md or DECISIONS.md, those win.

I changed nothing in the repo. Scripts are in `/tmp/claude-0/s/418883316124/scratchpad/critic-tech/` (`static.ts`, `r2.ts`, `r3.ts`, `r7.ts`; run with `bash run.sh "r2.ts fix"`). Geometry results are computed; deadlock, state and rendering points are from reading. I only skimmed the openings of `docs/ui-spec.md` and `docs/game-design.md`. I agree with the UI spec on the event ring, structured reasons and strip wind.

# P0: fix before anyone branches

## 1. The deck layout fails its own rules
A 9.5 x 8 m footprint has radius 6.21 m, so with 0.4 m clearance a spot needs 6.61 m of room.

- **All ten A, S and P spots fail the endpoint check.** Room is 5.96 at A1, 5.37 at S3, 6.0 at P1/P2 and 6.5 at the rest.
- **A1 and S3 hang outside the deck outline** when parked, by 0.21 and 0.34 m.
- **HV2 is unreachable** when HV1 plus H3 or H4 is occupied. The lane is 16.75 m and a heavy needs 17.8.
- **H4 straddles the HG1/HG2 bulkhead.**
- **The hangar pokes out of the hull** at the port quarter: HG1 by 7.6 m, WKS 7.1, ENP 4.6.
- **Two ladders are under parked airframes**: FD1-HG1 in A2, HG2-OPS in H10.
- **`stop: 72` halts landers beside lift 2.** With the lift down, a drone stopped anywhere from 60 to 80 m cuts the A row off from the bow.

**Corrected values:**

| Item | New value |
|---|---|
| A1..A5 | x -75.4, -63.8, -52.2, -40.6, -29; y 20.25 |
| S1, S2, S3 | (50,20), (61.5,20), (73,17) |
| P1, P2 | (47,-20), (58.5,-20) |
| H1..H9 | y -15.25, x unchanged |
| HV1, HV2 | (-41.5,17), (-60.5,17) |
| HG1/HG2 boundary and its door | x = -32 |
| Outline, first four points | [-84,-15], [-72,-23.5], [-30,-25.5], [0,-27] |
| WKS y0; port gun y | -14; -27 |
| Ladders | FD1-HG1 (-69.6,24.5), FD3-HG3 (44.2,24.5), HG2-OPS (0.5,13), HG1-ENS (-51,10) |
| STRIP.stop | 90 |

J spots, catapults, pad and lifts stay put. Anchor the grid at (0,0) so y = -1.5 is a row; the heavy lane depends on it.

**Rerun on the corrected layout:**
- Every spot fits. No overlaps; the tightest gap is P1 to a drone on C1, 1.27 m.
- Every bay is reachable from both lifts with all other bays full. HV2 is reachable with everything full.
- With all other spots full, a drone stopped at 90 m still reaches L2 in 37 m.

**Is the intended trouble real?**
- **A1 to A3 foul the strip only when the row ahead is occupied.** With A4 and A5 empty they are clean. A4 stays clean either way. Fix the wording and test both cases.
- **J spots do not block the lane for small types.** They force traffic over the strip. That is good; reword the note.
- **S1 is reachable from lift 1 without touching catapult 2.** S2 and S3 cross it when S1 is full.
- **P spots:** the route from lift 2 crosses the strip end or catapult 1.
- **Heavy, L2 to pad:** works on an empty deck and with all parks full (then it fouls the strip). Blocked by C1+C2, J2+C1 or P1+C2.
- **Both catapults loaded cuts L1 off from L2.** C2+S1 isolates L1 completely.

**Unplanned trouble to decide on:**
- **A scout launching with wings spread (22.4 m) hits parked drones.** From C1 it sweeps P1, P2 and a drone on C2. From C2 it sweeps S1 to S3, C1 and L1. `CATS.width: 9` would never flag this. Compute the launch sweep from the real span and show it as a launch reason.
- **A bolter flies over P1 and P2.** Make it a displayed risk or move them.
- **A spread scout fits no parking spot as a swept circle.** Rule: towing needs `fold === 1`, except strip to L2.

## 2. Reservation: deadlocks and rules
In a sample of 16 typical moves, 32 of 78 pairs could not run together, so grant order matters.

1. **Atomic grant.** A waiting move holds nothing. It gets robot, corridor, destination, lift and strip or catapult token together, or none. A granted tow never stops mid-corridor.
2. **Lifts.**
   - A lift is never a final destination.
   - Grant leg 1 only with `finalTo` reserved and `lift.claim = move.id`, held until the drone is off the platform.
   - Keep the origin reserved until leg 2 is granted. If leg 2 has no route for 20 s, go back.
   - Lift platforms are solid to through traffic at all times. All pairs stay connected on an empty deck.
   - `liftSend` is refused while claimed by another move.
3. **Strip occupied, deck full.** Clear a drone to land only with `recoverTo` reserved and reachable from the stop point. L2 is the guaranteed drain, so an idle drone may not sit on it. A critical battery may land without one; then offer strike down or push overboard.
4. **Swaps.** Build a wait-for graph (move to occupant of its destination). On a cycle, send the lowest-priority drone through the nearest free spot, cause `auto: swap`. If nothing is free, refuse at order time.
5. **Starvation, mainly heavies.** Sort by (priority, createdAt, id). After 20 s the head of the queue posts a claim, and no later move crossing its corridor is granted.
6. **Strip against tow.** One `strip.claim`, decided at grant. A strip-crossing tow starts only if nobody is on final and the next final is later than its clear time plus 5 s. Otherwise a tow holding short and a landed drone needing its corridor deadlock.
7. **Cancel or failure mid-tow.** Before coupling, drop it. After coupling, reroute to the origin, else the nearest free spot. Robot loss, a jammed lift or a crash gives `place: 'loose'`, which is an obstacle.
8. **Sealed hangar bulkheads must block tows.** The plan never says so. Pass sealed doors to the pathfinder and refuse to seal across a granted corridor.
9. **Robots stay on one level.** A lift trip uses a second robot for leg 2.

**Cost.** My naive search took 2.5 ms against a 0.25 ms step budget. Precompute a distance field per radius class, retry only when `deck.rev` changes, and allow one search per step.

## 3. `core/math.ts` can hang the tab
`exp(Infinity)` and `ln(Infinity)` never return; both hit my 5 s timeout. Return early for non-finite input.

# P1: state types

**Add:**
- **`Move`:** `legs`, `radius`, `claims`, `blockers: {kind: 'drone'|'move'|'lift'|'door'|'strip'|'fire', id}[]` (it is `number[]` now), and phases `liftWait` and `liftRide`.
- **`DronePlace`:** `loose` and `wreck`.
- **`Drone`:**
  - `plan` (a launch order given in the hangar has nowhere to live)
  - `recoverTo`, `linkVia`, `pendingMission`
  - `manual: boolean`, `cookoff`
- **`FlightPhase`:** `bolter`, `waveOff`, `hover`.
- **`LiftState.claim`, `StripState.claim`, `DeckState.rev`.**
- **`ShipState`:** `heave`, `pheave`, `pitchRate`.
- **`MountState`:** `paim`, `elev`, `targets[]` in priority order, `burst: {left, split} | null`. One `target` cannot hold a split salvo.
- **`Projectile`:** `mount` and `shooter`, for friendly-fire cause chains.
- **`Contact`:** `px, py`, or it stutters at 10 Hz.
- **`SimState`:** `sensors` (radar mode, ship jamming), `buoys[]`, `stats`, `events[]`.
- **`DoorState`:** open, shut or sealed, as the plan says. It is one boolean now. The FD "doors" are not sealable; mark them.

**Hazards:**
- **Occupancy is stored three times** (`place`, `lift.drone`, `cat.drone`). Make `place` the truth, written only by `setPlace()`.
- **`level` is ambiguous on a moving lift.** Define it as the lift's nearest level, changed at pos 0.5.
- **Frame flip at launch and trap.** Convert `px, py, ph` with the pose, or the drone streaks across the map.
- **Ids.** Projectile target 0 means the ship, so `nextId` starts at 1. `ruleSet` lets the UI pick ids and overwrite `fired` counters; split `RuleDef` from `RuleStats` and let the sim allocate.
- **Unbounded arrays** (`history`, `reports`, dead actors) will hit localStorage limits. Cap them.
- **JSON** turns NaN and Infinity into null and -0 into 0. Add an every-number-finite invariant.
- **Time.** Compute `time = tick * DT`; never accumulate.
- **Random streams.** Per-system streams still reshuffle when one more drone exists. Add stateless `roll(seed, stream, entityId, n)` for landings, hits and seeker weave. Previews must never draw.
- **Versions.** Store build id and data hash in saves and replays; refuse a replay on mismatch.

**Float determinism.** Your own maths module and the purity test are right. Also ban `localeCompare`, `Intl`, `toLocale*` and `for...in`. Give `src/sim` its own tsconfig with no DOM lib.

# P2: orders

**Ambiguous:**
- `jettison`: overboard, or drop stores? Split into `pushOverboard` and `dropStores`.
- `launch` away from a catapult: define it as setting `plan`.
- `move` during a tow: define it as replace.
- `move` to an occupied spot: queue, subject to the swap rule.
- `answer` can hit a request that changed; add `contact`.
- Orders to a drone out of link: accept, store in `pendingMission`, say so.
- `powerPriority` and `ruleOrder` must be full permutations, else reject.

**Missing:** radar mode, ship jamming, capacitor reserve (railgun against catapults), stop flooding a magazine, move priority, cancel job, target list, release to rules.

**Rules against orders:**
- Precedence is player, then rules by priority, then auto.
- A player order sets `drone.manual`, and rules skip that drone until the order completes or is released. Show this on the drone.
- Evaluate rules every 5 ticks, edge-triggered, with hysteresis on numbers. Skip orders equal to the current one, or two rules will flip-flop.

**Recording:**
- Log only external orders (player and bots). Rule, auto and scenario orders regenerate; logging them applies them twice.
- Log rejected orders with their reason code, and assert the same result on replay. That is a free desync detector.
- A rejection must be pure: no report, no `nextId`, no random draw. The UI makes the toast.
- Clone orders on entry, or `ruleSet` aliases state into the log.
- An order at tick T applies before step T+1, in sequence, paused or not.

# P3: rendering

1. **Use two cameras sharing one eye.** Run the inside scene in ship coordinates with the ship at the origin and no roll. Outside pose = interpolated ship matrix x inside pose. The room then never jitters, picking ignores heel, and the horizon tilts correctly. Render the outside relative to the ship.
2. **Pin the frames once.**
   - Ship (x,y,z) to three (x,z,y); world (x,y,z) to three (x,z,-y).
   - `rotation.order = 'YZX'`, y = PI/2 - heading, z = pitch, x = roll. Drone on deck: y = -h.
3. **The eye is inside the island model.** Hide the island exterior from the bridge camera with a layer.
4. **Depth.** Near 1 m and far 40 km gives metres of error at 5 km, so waterlines will flicker. Use near 2 to 3 m, or `reversedDepthBuffer`, which exists in the installed three.
5. **Draw calls are misreported.** `renderer.info` resets on every `render()`. Set `info.autoReset = false` and reset once per frame.
6. **First look-up will hitch.** The skipped outside pass has uncompiled shaders. Run `compileAsync` on both scenes and render one warm-up frame of each.
7. **Clearing.** Set `autoClear = false`. Never give the inside scene a `background`; it erases the outside.
8. **HoloBatch.**
   - Preallocate; a buffer cannot grow after upload.
   - `frustumCulled = false`, `depthWrite: false`, lifted 3 mm off the table.
   - One batch in painter's order, premultiplied normal blending. Additive washes out state colours.
   - Line width in ship metres with a pixel minimum.
9. **Colour.** `toneMapped = false` on hologram and displays, or state colours will not match the CSS. A custom shader must include the colour-space chunk itself. Mark canvas textures sRGB.
10. **Picking.** Use the inside camera, `getBoundingClientRect`, the same interpolation alpha as drawing, and pixel tolerance converted to metres. Capture the pointer. Cancel drags on view change.
11. **Resize.** `ResizeObserver` on the canvas, pixel ratio capped at 2 and re-read on change. Fit the camera to the ship's 3.1:1 width.
12. **Station displays.** No mipmaps, one upload per frame round robin at 4 to 5 Hz, only when visible.

# P4: parallel work

The folder split works; the shared files do not. Later "UI" tracks would all edit the same table and panel indexes, and nobody owns `step.ts`, `orders.ts`, `create.ts` or `data/drones.ts` (deck and flight both need it).

- Lead first lands stubs for every system, order handler, layer and panel, registered. Agents then fill files and never touch registries.
- One data file per system. Split `drones.ts` into airframe and flight performance.
- Only the lead writes PLAN, DECISIONS and PROGRESS. Agents put decisions in commit bodies.
- Keep bot tournaments out of `npm run check`, or landings queue behind them.
- **`cancel-in-progress: true` in `deploy.yml`** lets frequent pushes keep cancelling the deploy, so the phone build goes stale. Set it to false.
- `land.sh` locking looks sound, and tests run from a copy placed under `.claude/worktrees`.

**Signatures to pin:**
```ts
// sim
step(s: SimState): void
applyOrder(s: SimState, o: Order, src: OrderSource): OrderResult
createState(scenarioId: string, seed: number): SimState
hashState(s: SimState): string
type System = (s: SimState) => void
type Handler<K extends Order['type']> =
  (s: SimState, o: Extract<Order, {type: K}>, src: OrderSource) => OrderResult
interface Reason { code: string; text: string; refs: Ref[]; actual?: number; limit?: number; fix?: Order }
type OrderResult = { ok: true } | { ok: false; reason: Reason }
emit(s: SimState, kind: EventKind, ref: Ref | null, mag?: number): void
report(s: SimState, level: Report['level'], from: string, text: string, cause: OrderSource | null, ref?: Report['ref']): void
roll(seed: number, stream: RngStream, entity: number, n: number): number
// deck <-> flight
setPlace(s: SimState, d: Drone, p: DronePlace): void     // the only writer
footprint(d: Drone): Poly
sweepRadius(d: Drone): number
occupantOf(s: SimState, spot: SpotId): Drone | null
reserveRecovery(s: SimState, d: Drone): { spot: SpotId } | Reason
claimStrip(s: SimState, who: { by: 'land' | 'tow'; id: number }): boolean
releaseStrip(s: SimState, id: number): void
toWorldFrame(s: SimState, d: Drone): void
toShipFrame(s: SimState, d: Drone): void
findRoute(s: SimState, d: Drone, to: SpotId): { path: Vec2[]; length: number; foulsStrip: boolean } | { blockers: Ref[] }
// pure queries: no mutation, no random draws
previewMove(s: SimState, drone: number, to: SpotId): MovePreview
launchCheck(s: SimState, drone: number, cat: 'C1' | 'C2'): Reason[]
landOdds(s: SimState, drone: number, heading?: number): { trap: number; bolter: number; hard: number; crash: number }
previewHelm(s: SimState, heading: number, speed: number): HelmPreview
powerAfter(s: SimState, want: Partial<Record<BusId, number>>): PowerState['got']
// power, damage, crew
spend(s: SimState, bus: BusId, amount: number): number
systemHealth(s: SimState, id: SystemId): number
fireAt(s: SimState, level: Level, x: number, y: number): number
damageAt(s: SimState, x: number, y: number, level: Level, amount: number, cause: string): void
workRate(s: SimState, kind: TeamKind, task: CrewTask): number
// view
interface TableLayer { id: string; draw(b: HoloBatch, s: Readonly<SimState>, a: number, ui: UiState): void; pick(p: Vec2, tol: number, s: Readonly<SimState>): Ref | null }
interface Panel { el: HTMLElement; update(s: Readonly<SimState>, ui: UiState): void }
interface Station { draw(g: CanvasRenderingContext2D, s: Readonly<SimState>): void; hz: number }
interface Client { state: Readonly<SimState>; alpha: number; order(o: Order): OrderResult; ui: UiState }
```

# P5: test gaps

1. **Layout test in CI:** every check above, with intended blockers as named cases.
2. **Chaos bot:** random valid and invalid orders with invariants on. It should find impossible states sooner than sensible bots.
3. **Deadlock fuzz:** random full decks; any legal move completes or is refused within N seconds, and a landed drone always clears the strip.
4. **Purity:** the hash is unchanged after every preview, every rejection and 100 rendered frames.
5. **Save and load at random ticks:** mid-tow, mid-lift, mid-salvo and on final, comparing hashes 1,000 ticks later.
6. **Speed and pause:** 1x and 4x with the same log give the same hash.
7. **Golden replay in Node and Chrome.** Both are V8, so this does not prove Safari or Firefox; the purity test covers that by construction.
8. **Odds are honest:** 5,000 landings per band match `landOdds`.
9. **Step-time test** with 30 aircraft, 60 projectiles and 6 waiting moves.
