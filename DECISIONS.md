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

- *DCV Halcyon*, flight deck 220 x 54 m (168 m until the owner asked for a longer ship, see below), strip angled about 9 degrees to port. Coordinates come from the reviewer's computed corrections; a layout test guards them.
- The strip and the catapults feel different winds because of the angle. The overlap between "good to launch" and "good to land" is the skill.
- Scout span is 18 m spread (review suggested 20 to 21): it still needs P1 and P2 empty to launch from catapult 1, but clears catapult 2, which gives the two catapults different characters.
- Landings and launches outside limits are allowed at shown odds. The interface shows the odds, never a bare number without its main cause.
- Two tow robots per level. They do not ride lifts.
- Wing folding needs no crew. Loadouts, repairs and reloads do.

## Landing in line

- Whatever stands on the strip is towed off at once, whoever is coming in. The rule that keeps the strip free for the next lander applies only to tows that want to cross it.
- Drones cleared together get a place in line. One that would arrive too early flies its leg further out, or comes in slower when it is already straight behind the ship. The gap is 49 seconds at the wires: 34 to clear the strip, 10 to be promised it, 5 spare. In 349 random landings one was waved off.
- The arrival time is worked out from the path really flown (turn, cross, turn in), so the times on the table can be trusted to a few seconds in most cases.
- A drone the ship waves off needs a new clearance. The player decides whether it tries again.
- A drone whose battery runs out on the way shows the loss it is heading for instead of good odds, but the order to land is never refused for that.
- The watch ends only when the last drone has stopped.
- Charging: more power alone does not speed up a slow charge, "Charge fast" does, and the coach teaches it in that order. Fast charging wears the airframe, so it stays the player's choice.

## Table

- Chart, inset and wind dial keep the bow to the right, like the deck, with a north arrow. Turning the ship turns the sea, not the deck.
- Speed drops to 1x on a red alarm.
- A launch plate that shows a reason hides the limits. WAVE OFF appears only on final and is held, not clicked.
- Sealing a door on people has to be held. The menu names them first.
- The coach stays quiet while the ship burns, floods or somebody is trapped.

## Contacts and missions

- Radar alone never makes a contact certain. Somebody has to look at it.
- Drones on patrol or escort look first and act after. A player's order or mark allows them to act earlier. Contacts thought neutral or friendly are refused as targets.
- Rescued people count only when the lifter has landed.
- Losing the Corran Light ends First watch as a loss.

## Crew, fire and flooding

- Automatic crews hold a hit but usually pay for it: the room is lost and one or two people with it. The player wins by sending a second team at once.
- People leave a deadly room by themselves. A team on a direct order stays, says so, and can die there.
- The fire party shuts small doors by itself, never the two big hangar doors, because those stop the tows.
- Repairs at sea stop short of 100 percent. The rest needs a yard.
- Damaged gear works worse, not just until it dies: a catapult at half health spoils one launch in seven and resets more slowly, half the wires means every fifth landing misses, a damaged lift is slower. Above 90 percent nothing changes.
- A sinking ship ends the watch with the real cause, not with lost confidence.
- Without steering she holds her course. The rudder does not jam in a turn.
- A single hit handled well takes about two minutes plus repairs, handled by the crew alone about five. To be judged in play before it is changed (`WORKING.hose` in `data/crew.ts`).

## Standing rules

- The highest rule in the book wins. The loser says by which rule and since when, and gets another turn. The player is above all rules.
- A player's order keeps the rules off a drone until the order is carried out (20 seconds after reaching its station). A drone told to hold stays held until it is released.
- A refused rule says why once and then tries less often. Rules that undo each other are named, and one stands down. All rules together stop at about 24 orders a minute.
- More rules than the operations teams can follow makes every rule slower.
- Power lines go back to their old value when the reason ends. Course and speed stay.
- "Lowest battery" means least flying time left. "Time to spare" is a trigger of its own, because 25 percent is too late for an interceptor.
- First watch never loads the starter book by itself: it would do the landings the coach teaches.
- The rules for ship weapons are on hold together with step 5.
- The table words rules in its own way ("unless a tasking needs it"), the engine keeps its own sentence for the log.
- After "Take over" the rule leaves that thing alone. A drone stays the player's until "Let the rules decide again".
- Parked drones drop their flag unless a rule still holds them. Flags say "Rule 3", because R3 is a repair team.
- A half-written rule is kept for the next time the book is opened.

## Defend with drones

- The owner's decision of 24 December: the ship has no weapons of her own for now. The interceptors with their air darts are the defence, the strike drone is the answer to ships. The brief's six ship weapon systems are left out because the safeguards of the AI models refused to build them, twice.
- That puts the pressure where the brief wants it, on the deck: charged, armed, on the catapult and into the wind in time, and back aboard while the next wave comes.
- What gets through hits the ship and burns. Damage control is the second line of defence.
- The Weapons panel is now Air defence: every armed aircraft, its darts, its battery and what it waits for. The power line for weapons is off the table. The model still has it, so ship weapons can be added later.

## Late turns

- A drone more than 6 metres off the line two seconds out is waved off. Below that it lands, with worse odds, and the wire pulls it 60 percent of the way back to the middle. Nobody stops with a wing over the edge.

## Bridge

- The bridge is 8 m above the flight deck and the watch sits in a sunken pit. Any higher and the sill hides the landing strip.
- The table is 2.4 x 1.5 m.
- Looking up, the view follows events (a launch, a landing, a stopped drone until the robot has it) until the player moves the cursor well away. Then the cursor steers.
- V goes to the window corner, bow or aft, that the player is looking towards.
- Everything goes nearly silent for the quarter second before a catapult shot. At 2x and 4x speed only the heavy sounds of a launch or landing are kept.

## Interface

- "Fine" has no colour. Hue is only for attention, loss, wind and selection (review point 5). This replaces the cyan in the first plan.
- Flight deck and hangar are drawn together, stacked, so one drag goes from hangar bay to catapult.
- The table is a *sheet* measured in CSS pixels. The hologram and the DOM panels share it, and the DOM layer is glued to the table in 3D as the camera moves.
- No "turn into wind" button on the wind polar: finding the wind is the skill. A standing rule can do it later.
- Fonts: B612 and B612 Mono (made for cockpit displays, Open Font License), Saira Stencil One for paint on the real deck.
- No pointer lock on the bridge. The browser would take Escape, and the cursor is needed for the stations.

## Deck work

- Tow speed is 3.0 m/s, was 2.5. The longer ship had made strip to park to catapult 9 s slower (101 s against 92). At 3.0 it is back to about 92.
- A drone plugs in by itself when it arrives at a charger, slowly. If the player stops it, it stays off until it is plugged in again.
- Charging power goes round in order of asking: everybody gets a slow charge first, then the fast ones share what is left.
- Armed strike drones do not charge.
- Plans (go, load, repair, charge, stand ready) never launch by themselves. Cancelling a tow or ordering another move ends the plan. Folding wings on a catapult stands the drone down.
- An open scout on S2 boxes in a folded one on S1. The tow says why and offers to fold it.
- Wrecks take 40 s to clear and cannot be pushed overboard. Pushing a whole airframe overboard costs 6 confidence.
- Cost of the aft park: a tow from A5 to catapult 1 fouls the strip for most of its way, because lift 2 is solid. Meant as pressure to plan ahead. To be judged in the first playtest.

## Flight

- A cleared drone holds in the stack until about 25 s from the wire. Landers follow each other by 36 s.
- Wave-offs and bolters go to the front of the stack and need a new clearance. Turning the ship 14 degrees while one is on final usually forces a wave-off, and the report says so.
- Drones come home by themselves with 30 s of battery to spare and ask for the strip 30 s before the stack.
- A launch or landing with more than 25 percent chance of a crash is refused, with an override in the refusal.
- An open scout cannot use catapult 1 while a lifter stands on the pad. Narrow airframes can.
- 90 degrees of turn takes about 60 s, 10 to 25 knots 72 s. From catapult to wire is about 3:24 in First watch, and never more than 60 s without something to see or hear. `scripts/sortie.ts` checks that.

## Longer ship (owner's request, 24 December)

- *DCV Halcyon* went from 168 to 220 m with the same 54 m beam, 4.1 to 1. Rearranged, not scaled: aircraft, island, lifts and catapult width keep their size.
- Where the 52 m went: strip 113 to 145 m (touchdown 30 m in, 78 m of roll-out), catapults 49 to 68 m, hangar 120 to 156 m with a twelfth bay (H12), parks 14 m apart instead of 11.6, bays 14 to 16 m instead of 11.6.
- The deck puzzle is kept on purpose: J1 and J2 still push traffic over the strip, S1 still boxes in S2 and S3, lift 2 is still solid, the pad still blocks catapult 2 and still blows over S1.
- One thing did change: a scout can now open its wings beside a folded neighbour. Beside another open scout, over lift 1 or in a bulkhead it still cannot.
- Longer catapults keep the same push on the airframe, so strokes last about a fifth longer and drones leave faster. Wind limits and odds are unchanged.
- Strip angle is 9.1 degrees, was 10.2, so crosswind on landing is slightly lower for the same heading.
- Wire positions, the lifter's pad and the wreck stop in `data/flight.ts`, the hull outlines, the wake and the bridge room now follow `data/layout.ts`. They were separate copies. A test ties them together.
- The table is limited by width now (4.4 px per metre at 1440 x 900, was 5.76). The height this frees goes to the dock.

## Saturation

- **Being hit costs confidence.** Minus 5 for a drone, 7 for a missile, 2 for a seeker, 8 for a torpedo. Before this a captain who did nothing could win by surviving fifteen hits. The end screen counts them together ("The ship was hit 11 times").
- **Catapult 1 is wrecked, not damaged.** Otherwise the repair team has it back in three minutes and the scenario loses its point. The flag is on the catapult, repairs skip it.
- **Raids are one card for each direction**, not one for each drone. The card offers one fighter for the soonest drone nobody is after. Decoys are not marked: somebody has to go and look, or spend a dart.
- **Meeting raids can be left to a standing rule** ("Meet hostile drones" in the starter book, off). It sends one interceptor to each hostile contact but does not think about who is charged next, so rules alone lose nine games in ten.
- **The corvette counts as beaten when she turns away**, by damage or because she has fired everything. Sinking her is not asked for.
- An airframe whose tow robot is lost halfway off a lift is loose on deck, not on the lift, and can be fetched from there.

## Endless

- **Starts at confidence 60.** The fleet does not know you yet. From 100, a captain who did nothing lasted almost as long as a careful one.
- **Weather and faults come on top**: the next call follows after 45 percent of the usual wait, otherwise the first ten minutes are thin.
- **A step of pressure is 3.5 minutes**, not four, so that a good watch lasts about half an hour and not three quarters.
- **The wish is an airframe, a repair party or a relief crew.** "A reload of darts" from the design is gone, because darts are not rationed. Whoever does not answer gets the first one.
- **Fifteen game hours pass in an hour of play**, so the watch starts in the afternoon and gets dark after about twenty minutes.
- **No victory screen.** The end shows how long the watch lasted, the score, and the best one on this machine (kept in the browser only).

## Start screen

- **The bare address opens a start screen** with the four watches, a practice deck, sound on or off and the source. An address with `scenario`, `view` or `skip` in it goes straight in, for links and tests.
- **The ship behind it is the real simulation** with the deck-drill rules on and nobody giving orders: drones really launch, land and charge there.
- **What was won and the best score stay in this browser** (`dc.watches` in local storage). Nothing is sent anywhere.

## Jammer, submarine hunter, swarm

- **All three fly in Endless from the start**, and a submarine is now one of its calls. The four fixed scenarios keep their air groups, so their balance does not move.
- **A swarm is eleven units and a leader.** The leader carries the link and always comes home, so the airframe is never simply gone after one sortie. New units come with the next loadout and are not rationed.
- **The rest of a swarm is picked out of the net one by one**, four seconds each, with the strip blocked. "Leave units behind" saves that time and costs half a point of confidence for each.
- **A jammer hides the ship completely from anything further off than one kilometre.** The price: it needs 26 knots over the deck to launch, weakens every link near it, takes three notches to charge, and cannot be plugged in for 40 seconds after landing.
- **Buoys lie 2.3 km apart and listen for eight minutes.** The hunter lays them by itself wherever none is near.
- **A submarine gives up** after a serious hit, or the second time a torpedo comes looking for it. Chasing it away counts as done, sinking it is not asked for.
- **The large sea chart frames itself around everything known, beside the deck plan.** Before, search circles could lie hidden under the plan.

## Saving

- **The watch saves itself** in the browser every 15 seconds, when the page is left and on the way to the start screen, which then offers to go on. One slot, no list of saves: a watch is short.
- **A save only fits the build that wrote it.** The state changes shape between versions, and a half-fitting save would break in the middle of a watch. After an update the start screen simply does not offer it.
- **It comes back paused**, so you can look around first.

## Night operations

- **Three settings: dark, landing lights, floodlights.** Dark halves the range at which others see the ship, but a landing goes wrong four times in ten and towing runs at 60 percent. Floodlights are the reverse. By day none of it counts.
- **Night watch is a fifth scenario** of its own, not a switch on the others. Twelve people in rafts, a watcher overhead who starts looking in the wrong place, and attackers that follow only while a reconnaissance drone sees the ship. A careful player who lights up for landings ends near 90 confidence, one who leaves the floodlights on near 45.
- **The lamps can be a standing rule** ("somebody waits or comes in to land: landing lights"). The game suggests it after the first landing by hand.
- **Radar and lamps are switches at the top of the table.** Radar silence existed as an order but nothing on the screen gave it.
- **Reconnaissance drones no longer look for the ship once they have turned for home.**
