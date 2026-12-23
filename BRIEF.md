# Drone Carrier: build brief

Working title only. Propose three better names in the README.

## What we are building

A browser game where you command a near-future drone carrier. You stand on the bridge at a large holographic command table showing your own ship from above: flight deck, hangar, lifts, crew, damage. You run the ship from that table. At any moment you can look up and see the bridge around you, then look out of the windows and see the real deck, sea and weather, with everything you just ordered physically happening.

The fun is running a complicated machine under pressure. It is a ship management simulator. It is not a strategy game about conquering a map, and it is not a story told through dialogue.

References for feel: the deck and systems of Carrier Command 2, the crew and compartment crises of Barotrauma and UBOAT, the top-down readability of Prison Architect, the throughput satisfaction of Satisfactory. Use them for feel only. All names, art, ships and interface must be original.

## The core loop

1. A tasking arrives: scout this area, escort that ship, find a missing vessel, intercept incoming drones.
2. You choose drones and loadouts, then get them from hangar to lift to deck to catapult.
3. You steer the ship so the wind over the deck suits launching or landing.
4. Drones come back low on battery, damaged or in the wrong order, and need landing, moving, charging, repairing and rearming.
5. Something breaks, and you reshuffle everything while the next tasking arrives.

The central tension: deck space, power, crew and time are all limited, and each fix makes something else worse.

## The three views

One continuous 3D scene with a smooth camera move between views. No loading and no separate screens. The simulation never stops when the view changes.

**Table (default, about 80 percent of play).** Top-down view of the ship on the command table. Mouse to select, drag and assign. Layers to switch between: flight deck, hangar, engineering and compartments, surrounding sea. The sea layer is for situational awareness and setting tasks, and stays simple.

**Bridge.** Look up from the table. Physical stations around the room (helm, air operations, engineering, sensors) with live displays driven by real simulation data. Crew at stations. Alarms and lighting change with the ship's state. Basic helm control works from here.

**Window (nice to have, first thing to cut).** Walk or glide to the glass. See the deck, drones launching and landing, sea state, weather, smoke from fires, the ship heeling in a turn. If a drone is on lift 2 on the table, it is on lift 2 outside.

Controls: one key toggles table and look-up, mouse looks around, one key goes to the window, Escape returns to the table. Pause and 1x, 2x, 4x speed. Orders can be given while paused.

## Systems to simulate

**Ship.** Heavy and slow to respond: turning circle, acceleration, loss of speed in turns, heel. Wind over the deck is calculated from true wind plus ship motion. Launches and landings have limits for headwind, crosswind and deck motion.

**Flight deck.** Drones have real footprints and must be towed or taxied along clear paths. Two lifts, two catapults, one landing strip, a limited number of parking spots and tow robots. Bad parking blocks the deck. A crash on the strip closes it until cleared.

**Drones, eight types.** Each must create a different deck problem, not only have different numbers.

| Type | Job | What makes it awkward |
|---|---|---|
| Scout | Long-endurance search | Wide wings, takes two parking spots unless folded |
| Interceptor | Shoots down hostile drones | Very short endurance, always needs the strip soon |
| Strike | Heavy weapons against ships | Slow to arm, armed ones are dangerous near a fire |
| Heavy lifter | Cargo, rescue, towing | Huge footprint, lands vertically, blocks a catapult |
| Jammer | Blinds hostile sensors and links | Heavy power use, can degrade your own links nearby |
| Relay | Extends control range | If it is lost, everything beyond it loses contact |
| Submarine hunter | Drops listening buoys, light torpedoes | Slow, must stay on station, buoys run out |
| Swarm | Small expendable drones launched in groups of 12 | Fast to launch, tedious to recover, or abandon them |

Build scout, interceptor, heavy lifter and relay first, then the other four. Each airframe has a tail number, battery, damage, wear and history, so the player gets attached to individual drones. Loadouts are chosen in the hangar and take time and crew to change.

**Ship weapons.** All are placed on the hull with real firing arcs, so turning the ship matters. All draw on the same power, crew and ammunition as everything else.

- **Two close-in guns**, port and starboard. Last line of defence, limited ammunition, can hit your own drones if they are in the line of fire.
- **Laser turret.** No ammunition, but large power draw and heat, and weak in rain and fog.
- **Interceptor missiles** in vertical launch cells. Strong, few, and slow to reload. Launching covers part of the deck in exhaust, so that area must be clear.
- **Swarm missile racks**, one on each side. This is the signature weapon, so give it the most care. One trigger releases a salvo of 12 small seekers that burst out in a ragged cloud, weave on separate erratic paths, then converge on the target from many directions. The feel to aim for is the Pack-Hound missile rack from Elite Dangerous, with an original name, model and sound. Each missile does little damage, and the strength is in overwhelming point defence. The player can put a whole salvo on one target or split it across several. Weaknesses: a salvo empties the rack, reloading is slow and needs crew, decoys can pull part of the swarm away, and friendly drones must be kept out of the cloud. Every missile is a real simulated object, with visible trails on the table and outside. Late in the game, enemies fire them at you too.
- **Railgun** at the bow. Long range against ships. It drains the capacitors that the catapults use, so firing delays launches.
- **Decoys and jamming.** Cheap, short-lived, and they also confuse your own sensors.

Weapon control has three settings per mount: hold, ask me, and free to fire. Free to fire is fast but may misidentify an uncertain contact or a returning friendly drone. Ammunition is stored in magazines inside the hull. Fire near a magazine forces a choice: flood it and lose the ammunition, or risk an explosion.

The player assigns, prioritises and authorises. There is no manual aiming.

**Power.** The reactor gives a fixed budget shared by propulsion, catapults, charging, sensors, weapons and life support. You cannot run everything at once. Charging the air group while sprinting and scanning should hurt.

**Crew.** Around 60 people in teams: deck, repair, engineering, medical, operations. Named team leads with skill and fatigue. Assign teams on the table and watch them move. No long dialogue. Short radio-style reports only.

**Damage.** Fire spreads between compartments, flooding causes list, list affects deck operations, smoke blocks areas. Bulkheads can be sealed, possibly with people on the wrong side.

**Information.** Drones only know what their sensors show. Contacts can be uncertain or wrong. Losing the data link means a drone follows its last orders until contact returns.

## Automation

This matters a lot. The player can write simple standing rules, for example "if battery is below 25 percent, return" or "after landing, send to the nearest free charger, else park aft". Build it as an easy visual rule list, no coding. Early on the player does things by hand, and later they design the rules and handle what the rules did not expect. Rules must be able to conflict, and the game must show clearly which rule caused an action.

## Scope for this version

One ship. Eight drone types. Six ship weapon systems. Three handmade scenarios plus an endless mode:

1. **First watch.** Calm sea, teaches launch, recover, charge and turning into wind. No text walls: teach by doing.
2. **Bad weather.** A missing vessel, rising wind, a pitching deck and not enough heavy lifters.
3. **Saturation.** Waves of hostile drones, one catapult out of action and a fire creeping towards a magazine. This is the main test of the ship weapons.
4. **Endless.** Generated taskings with rising pressure and a score summary.

Out of scope: multiplayer, campaign map, base capture, ship building, accounts, backend servers, voice input, mobile support.

## Look and sound

Near future and believable, about 2045. Matte grey steel, worn paint, cold sea light through the windows. The table is the brightest thing in a dim room. Avoid generic neon science fiction. Table readability beats decoration: the state of the deck should be understood in two seconds.

Procedural models and shaders, or assets with a clear free licence listed in CREDITS.md. Generate sound in code where practical: engine hum, catapult, alarms, wind, muffled in the bridge.

## Technical requirements

- TypeScript, Vite and Three.js. Fully client-side and free to host on GitHub Pages. Saves go in browser storage.
- The simulation is a separate module with no rendering code, a fixed time step and a seeded random generator. The same seed and orders always give the same result.
- All three views read the same simulation state. No view keeps its own version of the truth.
- Tuning values live in data files, not scattered through the code.
- Target: 60 frames per second on a recent MacBook Pro at normal quality, with a low quality setting.
- Open source, MIT licence, no paid services, no personal data, no tracking.

## How to work

You are running unattended for most of a day. Do not stop to ask questions. Make a sensible choice, record it in DECISIONS.md and continue.

Use parallel agents where the work is independent, but agree on the simulation state types and interfaces first. Give each agent clear file ownership.

Work in this order, so that a sudden stop always leaves something playable:

1. Simulation core with tests, and an ugly but working table view.
2. **The slice that decides everything:** launch one drone, turn into wind, land it, charge it, and see it all from the table and the bridge. The outside world can be a rough placeholder through the glass. Do not move on until this feels good.
3. Full deck logistics, the first four drone types, power.
4. Crew, fire, flooding.
5. Ship weapons, starting with the close-in guns, interceptor missiles and swarm missile racks, then hostile drones to use them on.
6. Standing rules, including weapon control settings.
7. Scenarios 1 to 3, then endless.
8. The other four drone types, laser, railgun and decoys.
9. Art, sound, performance, polish.
10. The full window view: detailed deck, sea, weather, launches and swarm missile salvos seen from outside.

Everything in steps 1 to 9 is expected, not optional. Do not shrink the scope in advance because it looks large. If time really does run out, cut the window view first, then the submarine hunter.

The main branch must always build and run. Commit at every working step. Keep PROGRESS.md updated with what works, what is broken and what is next, so a new session can resume after a usage limit.

## Testing and critique

- Write bot players that run the simulation without graphics: one careful, one reckless, one that does nothing, one that relies only on standing rules. Run hundreds of seeded games per scenario.
- Doing nothing must lose. The careful bot should usually beat scenario 1 and sometimes beat scenario 3. If one simple tactic always wins, rebalance. Setting every weapon to free to fire must not be the best answer, and every drone type and weapon must be useful in at least one scenario or in endless mode.
- Check automatically for impossible states: overlapping drones, drones in two places, negative power, crew walking through sealed bulkheads, weapons firing outside their arcs or through the ship, deck deadlocks with no way out.
- Play the real game in a browser and take screenshots of every view that exists. Look at them critically and fix what looks bad.
- After each milestone, have a fresh agent that has not seen the code play the build and report the five most annoying things. Fix those before adding features.

If everything above is finished and solid, first do more rounds of play, critique and fix. Then, in this order:

1. Night operations, with a dark deck, landing lights and a dimmed bridge.
2. A linked patrol: several taskings in a row where damage, ammunition, crew fatigue and lost airframes carry over.
3. A scenario editor using the same data files as the built-in scenarios.

## Done when

- A new player can finish scenario 1 without reading instructions outside the game.
- Moving between the table and the bridge (and the window, if built) is smooth, and the views always agree.
- Every scenario can be both won and lost, and a loss is explainable.
- The rule system can run a quiet deck alone and fails in interesting ways under pressure.
- All tests pass, the production build works, and the README covers how to run it, the controls and the known problems.

Finish with a short summary in PROGRESS.md: what was built, what was cut, and the three things most worth playtesting by a human.
