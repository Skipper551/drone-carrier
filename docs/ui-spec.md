# Interface specification

Written by the design critic before building started. Where it disagrees with PLAN.md or DECISIONS.md, those win.

I computed the angles, pixel sizes, contrast and colour-blind separation below from layout.ts and the hex values. Nothing has been rendered. Drone sizes, timings and thresholds are my proposals.

# A. Eight most serious flaws

1. **No way to ask "what if".** Design rule 4 promises consequences during a drag, but the plan has no query API. `OrderResult.reason` and `Move.blockedWhy` are bare strings, so the UI cannot point at the blocker.
   - Add pure `sim/queries.ts`: `previewMove`, `previewHelm`, `launchCheck`, `landOdds`, `powerAfter`.
   - Return `Reason {code, text, refs[], actual?, limit?, fix?: Order}`.
   - Compute routes in `applyOrder`, not in `step`. Otherwise orders given while paused show nothing.

2. **No event stream.** Launch, wire catch, bolter and hit would have to be guessed by comparing states, which breaks at 4x. Add `state.events`, a ring of 256 `{tick, kind, ref, mag}`. Sound, shake and flashes read only this.

3. **The wind model misses the angled strip.** The strip points 10.2° to port of the bow, but `wod` has ship axes only.
   - With 27 kn dead ahead, the strip has 4.8 kn of crosswind.
   - Add `wod.strip` and `wod.cat`, each `{head, cross}`, with positive cross meaning from starboard.
   - P1 sits 0.7 m off the extended strip centreline, 18 m past its end, so a bolter flies straight over it. Move P1 or make that a shown risk.

4. **Exclusive layers break the core loop.** Bay to lift to deck to catapult would mean flipping layers mid-drag. The ship is 3.1:1, so flight deck and hangar both fit on screen, stacked. Stack them.

5. **"Cyan = fine" fails twice.** It is the generic sci-fi colour, and it spends colour on normality. Fine must be colourless, so only exceptions have hue. Colour also needs a second channel (shape or pattern).

6. **Fading DOM panels breaks the single scene.** The table would go half blank as you look up. Glue the DOM layer to the table with a CSS `matrix3d` homography from the four projected table corners, updated each frame.

7. **Looking up misses the action.** At 55° vertical FOV and 16:10 you see ±40°. Touchdown is at 73° left and the catapult 2 stroke runs 57 to 77° right. Aim the look-up at the current event. Daylight windows would also outshine the table, so they need tinted glass.

8. **Cause is not recorded everywhere.** Mounts, power shedding, lifts, charging and wave-offs have no `OrderSource`. Rule overrides are only counted. Add `cause` to each, plus a conflict record `{winnerRule, loserRule, resource, ref, t}`.

# B. Specification

## 1. Table layout

`s = min((W − 440)/220, (H − 300)/102)` px per metre. Positions are fixed and never reflow.

| Zone | 1440x900 (s 4.55) | 1920x1080 (s 6.73) |
|---|---|---|
| Top bar | y 0–40 | y 0–44 |
| Landing stack | x 12–120, y 52–540 | x 12–120, y 56–766 |
| Flight deck | x 132–1132, y 52–297 | x 132–1612, y 56–419 |
| Lift shaft gap | y 297–321 | y 419–443 |
| Lower slot (hangar) | y 321–540 | y 443–766 |
| Right column | x 1144–1428 | x 1624–1908 |
| Dock | x 12–1132, y 552–888 | x 12–1612, y 778–1068 |

A 1440x900 laptop gives about 1440x789 inside Chrome (s 4.55 as well; the dock is 225 px high there). Test that size too.

**Contents**
- **Top bar:** clock, speed buttons, active tasking and its deadline, confidence, settings.
- **Landing stack:** airborne drones, next to land lowest. It sits beside the strip's approach end, so the order reads as a queue. Each row has silhouette, tail, battery and minutes of margin.
- **Right column:** crises (up to 3 cards, only when present), tasking cards, selection card, then the last 4 reports.
- **Dock, left to right (1440 / 1920 widths):** helm and wind 440/408, sea inset 300/290, power 364/400, contextual slot 364/478. The dial takes the full height of the dock. Where it is large (radius over 112 px) it is steered in place and only the 90 second odds rise above it; where it is small it grows while held. When the dock is at least 300 px high and under 1300 px wide, power stands above the contextual slot in one column; otherwise they stand side by side. The slot shows weapon mounts if a hostile is known, else crew if damage exists, else rules that recently fired.

**Hidden until needed**
- Power priority order, reactor heat under 60%, wear, history, crew names.
- Ammunition with no threat, firing arcs unless a mount is selected.
- Spot names unless dragging, charger icons unless something needs charge.
- Risk numbers at 95% odds or better.

**Two-second ranking:** fire or breach, strip state, catapult state, lowest battery margin, blocked move.
Gate: a fresh agent sees one screenshot and answers "Can I launch? Can I land? What is stuck? What runs out first?" All four must be right.

**Layers**
- `1` Deck: deck at 100%, hangar at 60% luminance. Both accept drags.
- `2` Hangar: luminance swaps and loadout, repair and job bars appear. Nothing moves.
- `3` Compartments: all three levels stacked at about 0.7 scale, sliding apart in 250 ms. Shows doors, teams, smoke, water.
- `4` Sea: chart fills both slots. The deck shrinks to a live 420 px inset, top left, that still accepts drags.

**One drag across decks**
- Lifts share x on both decks, so draw two thin vertical lines through the shaft gap at each lift. The platform slides between them.
- Dragging H5 to C2 draws the whole route across both decks, plus one chip: "Lift 1, 1:10".
- The planner picks the lift. Hovering another lift for 250 ms pins it (`via`).
- Lifts pre-position for the next queued move. Double-click sends one by hand.
- Drop on an occupied spot: "after 12 clears", queued.
- Drop on a zone label ("AFT PARK"): fills free spots. Works with a multi-selection.
- Drop on a **tasking card**: sets mission and default loadout, tows to the nearest usable catapult and stops there. Launch stays a separate act.
- Add `cat?` to the `launch` order and a composite `sortie {drone, tasking}` order.

## 2. Visual language

**Principle:** a backlit instrument under scratched glass. No glow above 2 px, scanlines, hex grids, glitch, corner ticks on panels or gradient text.

| Token | Hex | Use |
|---|---|---|
| ground | #0A1114 | table glass, text plates |
| sea | #0F1A1F | water |
| panel | #121B1F | DOM panels, 1 px deckLine border, radius 2 px |
| deck | #2A3538 | deck plate |
| deckLine | #5E6F73 | markings, bays |
| edge | #93A3A4 | hull outline |
| dim | #8B9A9B | secondary text |
| ink | #D5DEDA | aircraft, primary text |
| wind | #7FB2CC | wind and water only |
| caution | #E9B04A | needs a decision |
| bad | #E4573D | loss happening now |
| select | #FFFFFF | selection and drag only |

- Ink on deck is 9.2:1. Red on deck is only 3.4:1, so red text always sits on a ground plate (5.2:1).
- Ink, wind, caution and bad stay at least 14.6 apart (OKLab x100) in all three simulated colour-blind types. Weakest pairs: ink/wind (protan), caution/bad (deutan). Always pair hue with pattern: caution = 45° hatch, bad = solid or cross-hatch.

**Lines (px, screen-fixed):** hull 2, zones 1, routes 2, selection 2 offset 3, blocker outline 3.

**Type:** B612 for text, B612 Mono for numbers (OFL, npm `@fontsource/b612` and `@fontsource/b612-mono`). Saira Stencil One (OFL) for paint on the real deck only. Table: tails 12 bold, labels 11 caps, body 13, key values 18, hero value 28. Use the same font in the canvas atlas.

**Silhouettes** (true footprint, filled, nose notch):

| Type | Shape | Suggested L x W, m |
|---|---|---|
| Scout | Needle body, very long straight wings | 8 x 21, folded 8 x 9 |
| Interceptor | Sharp dart, clipped tail | 9 x 6 |
| Strike | Broad W flying wing, no tail | 11 x 10 |
| Heavy lifter | Four open rings on an H frame | 15 x 15 |
| Jammer | Straight wing, two fat pods ahead of it | 10 x 10 |
| Relay | Closed diamond wing with a hole | 9 x 11 |
| Sub hunter | Wingtip discs, long thin tail boom | 12 x 11 |
| Swarm | Pallet of 12 darts, missing ones blank | 6 x 8 |

**States**
- **Battery:** 28x4 px bar, four segments, always horizontal under the tail. Caution under 25%, bad when airborne margin is negative.
- **Not ready:** outline only. Filled means it can fly.
- **Armed:** solid diamond after the tail number.
- **Charging:** 2 px cable to the deck plug, next segment pulses at 0.5 Hz. Unpowered charger: cable dashed.
- **Folded:** real folded geometry.
- **Damaged:** notch cut from one wing, slash through the bar.
- **Moving:** tow robot square ahead, chevrons on the route.
- **Waiting:** hollow clock at the nose, no hue. **Blocked:** same clock in caution, line to the blocker, blocker outlined 3 px.
- **Rule-driven:** small flag "R2" at top right. Hover names the rule. Player: no flag. Safety default: "AUTO".
- **Selected:** white offset outline.
- **Link lost:** dotted silhouette at last known place with age.

**Overlays**
- **Tow route:** swept corridor at true width, 12% ink, with centreline. The reserved part is solid, freed parts vanish.
- **Strip clear:** two edge lines and dashed centre. **In use:** chevrons run aft to forward. **Foul:** full-width caution hatch, culprits outlined, word FOUL. **Closed:** bad cross-hatch and reason.
- **Wind over deck:** 14 dashes drift across the deck in wind colour at 25%, real direction, length by speed.
- **Limits:** one line at each catapult start and at the strip stern: "HEAD 24 min 18 / CROSS 3 max 8". Only the failing term gets hue.
- **Landing risk:** "LAND 82%" at the strip stern, plus the biggest cause ("crosswind"). Never a number alone.

## 3. Interaction grammar

| Input | Action |
|---|---|
| Click | Select. Shift adds. Empty deck clears |
| Drag drone | Move, queue, or assign by drop target |
| Drag team | To a compartment, drone or mount |
| Drag mount | To a contact. Swarm rack: each extra contact dropped on splits the salvo |
| Right click | The one obvious action: airborne = recall, on catapult = launch, moving = cancel |
| Right click and hold | Menu of all actions, disabled ones with reason |
| Double click | Airframe card, or send lift |
| Hover 150 ms | Outline and links. 400 ms: tooltip, 3 lines at most |
| Space | Pause |
| `,` `.` | Slower, faster |
| 1–4 | Layers |
| E | Tap: look up or down. Hold: peek, release returns |
| V | To the window |
| L / R / C | Launch / recall / clear to land the selected drone |
| A D / W S | Heading ±5° / speed ±2 kn, table and bridge |
| F | Go to the most urgent crisis |
| Backspace | Cancel the selection's order |
| Ctrl/Cmd+Z | Undo the last order given while paused |
| Escape | First that applies: cancel drag, close menu, leave window or bridge, clear selection, open menu |

- Do not use Tab: it must stay free for keyboard focus.
- Do not use pointer lock: the browser takes its Escape. Bridge look maps cursor position to yaw ±80° and pitch ±25° with a flat centre 30%, 120 ms smoothing. The cursor stays free to click stations.

**Drag feedback**
- **Start (4 px):** airframe lifts, ghost stays behind, soft latch click. Legal spots brighten, others drop to 40%.
- **Valid:** white footprint at the target, route, time chip.
- **Risky:** same plus caution hatch and the odds. Allowed on drop.
- **Refused:** footprint dashed, no colour flood. The chip names the cause and the culprit is outlined.
- **Drop refused:** airframe slides back in 160 ms with a dull tap. The reason stays 4 s beside the object, never in a corner toast, with a fix button when `reason.fix` exists: "12 is in the way. [Move 12 to A4]".
- **Paused orders:** routes drawn dashed with "queued". On unpause they turn solid in sequence, 80 ms apart.

## 4. Launch and landing

**Launch** (t = 0 when the player clicks LAUNCH on the catapult plate)

| t | Table | Bridge |
|---|---|---|
| 0 | Lever clack. Track lines tighten stern to bow | Radio: "Cat two, clear." |
| 0.1–1.1 | Capacitor bar drains visibly, whine climbs 180 to 620 Hz | Muffled whine, lights dip 8% |
| 1.1–1.35 | Whine cuts. Silence | Crew heads turn |
| 1.35 | Thump. Plan kicks 3 px aft, settles in 180 ms | Low boom 0.1 s later, pane buzz |
| 1.35–2.95 | Silhouette accelerates down the track, 5 fading ghosts | Streak past the forward glass |
| 2.95 | Shuttle hits its stop, second harder knock | Knock through the floor |
| 3–5 | Shadow separates, brief sag, then climb. Its row slides into the stack list | Nose dips, catches, climbs |
| 5–8 | Shuttle ratchets back, capacitor refills | Ratchet, faint |

**Landing**

| t | Feedback |
|---|---|
| −30 s | Approach line extends from the stern. Radio: "07, ball." Odds appear |
| −15 to 0 | Silhouette drifts about the centreline with real lineup error. Two soft tones slide towards unison as lineup improves |
| −5 | Other deck sound ducks 6 dB. Strip edges brighten to full ink. WAVE OFF plate under the cursor, also Backspace |
| 0 | Tyre bark. Shadow meets airframe |
| +0.2 | Wire caught: the line bends into a V behind the drone and stretches with it. Rising groan |
| +2.0 | Stop, 2 m recoil, wire twangs back. Radio: "Three wire." |
| +3 | Wings fold. Tow robot already rolling. Strip lines sweep "clear" once vacated |

- Grade (wire, metres off line) goes into the airframe's history.
- **Bolter:** no V, sparks, motor surge, silhouette runs off the angled end, track loops back to the stack with new battery margin.
- **Crash:** 150 ms total silence, then impact.
- At 2x and 4x play only thump, bark and twang.
- First successful trap in a save: 0.4 s at half speed.

## 5. Helm and wind

Build a **wind polar**: 188 px in the dock, growing to 360 px while grabbed. Bow points right, matching the deck. The compass card turns beneath it.

- **Radius is ship speed** (0–30 kn), angle is heading. One handle, the tip of the ship's velocity vector, sets both.
- **True wind:** standard wind barb on the rim (half feather 5 kn, full 10).
- **Apparent wind:** a masthead vane at the centre with forked tail and two fixed tabs, like a dinghy wind indicator. Tabs sit at the crosswind limits of the drone in question. Vane between the tabs means good. It lags and flutters with gusts.
- **Patches:** hatched regions of the polar where launch (horizontal hatch) and landing (diagonal hatch) are within limits. Sample `previewHelm` limits on 72 headings by 16 speeds, refreshed at 2 Hz. In light air the patch sits far out and costs power. In a gale it slides towards the centre.
- **Landing has its own patch.** With 12 kn true and 15 kn ship speed, launch wants true wind dead ahead and landing wants it about 23° on the port bow. The overlap is the prize.
- Patches belong to the selected drone, else the one on final, else the one on a catapult.

**While dragging**
- Draw the wind triangle: true wind, wind of own motion, apparent wind.
- Ghost vane, plus dashed ghost wind across the deck.
- Predicted track on the sea inset with 30 s ticks.
- Run the ship integrator 90 s ahead and draw a strip of landing odds over time, with heel. Header: "Window opens 0:38, lasts 2:10".
- Readout: `HDG 245  18 kn | strip HEAD 24 CROSS 2 P | propulsion 5`.
- Snap 1° and 1 kn, with a light detent at the patch's best point. No "turn into wind" button: that skill is the game. A standing rule may do it later.

**After release:** the handle stays as a hollow bug and the ship's vector creeps towards it. The vane swings forward as speed builds.

**Bridge:** same polar on the helm station, plus a brass vane outside the forward glass.

## 6. Scenario 1 coach

Replace `coach: string` with `{id, line, anchor: ref, gesture, doneWhen}`. One line at a time, on a leader beside its object, with a looping ghost cursor after 4 s idle. It vanishes on success with a tick sound. No Next button. The player may skip ahead.

Setup: 07 (interceptor, charged) on J2 beside catapult 2. Wind on the port beam, out of limits. 12 parked with its tail over the strip edge.

1. "Drag 07 onto catapult 2."
2. "Too much crosswind. Drag the ship's tip into the launch patch."
3. "She turns slowly. Watch the vane swing between the tabs."
4. "Ready. Click LAUNCH."
5. "Hold E to look up." (fired 1 s before the stroke)
6. "07 is out looking. Drag 21 up from the hangar."
7. "07 is coming back low. Its strip points left of the bow."
8. "Bring the wind down the strip. Use the landing patch."
9. "12 is fouling the strip. Drag it clear."
10. "Good odds. Click CLEAR TO LAND."
11. "Drag 07 to a spot with a plug."
12. "Charging is slow. Drag power into charging."
13. "Two more out, two back. Your deck."

After line 13 the coach is silent unless the player is idle 25 s with an unmet need.

## 7. Alarms

- **Tier 1, loss under way** (fire near a magazine, flooding, inbound missile, drone out of battery): card at the top of the right column.
- **Tier 2, decision needed:** caution mark on the object only.
- **Tier 3, information:** report line.
- Three cards at most, sorted by **time to loss**, then "+2 more". Card: place, plain consequence, countdown, one action. "Fire reaches forward magazine 1:40. [Flood it]". Hovering draws a line to the place.
- New card blinks at 2 Hz for 3 s, then stays solid. Nothing else ever blinks.
- One alarm voice at a time, owned by the top card: three pulses, then every 20 s until acknowledged. Fire, flood and air threat have different rhythms.
- Consequences of one cause merge: "Aft power lost: chargers, port gun".
- Resolved cards collapse to a one-line report naming who fixed it: team, player or rule.

## 8. Bridge

- **Room:** 14 x 7.5 m. Table 2.8 x 1.75 m in the centre, long axis fore and aft. Eye 1.62 m on the starboard side, facing port. Continuous glass from −95° to +95° with 6 thin mullions. Sill 1.1 m, stations below it. Rubber floor, worn paint at edges, cable trays, handrails, a mug that slides with heel.
- **Move:** 700 ms ease in-out, interruptible. End yaw goes to the event: lander on final −55°, catapult firing +60°, fire towards its smoke, otherwise 0°.

| Station (yaw) | Shows |
|---|---|
| Engineering (−75°) | Seven bars: six buses want versus got, capacitor. Reactor heat |
| Air ops (−30°) | Stack order, battery margin, strip lamp, last wire |
| Sensors (+35°) | Contact plot with uncertainty rings, link quality |
| Helm (+70°) | Wind polar, working. Rudder, heel |
| Overhead strip | Clock, heading, apparent wind |

- **Lighting:** glass tint caps the sky at 55% of table luminance. At the window, exposure opens over 0.8 s.
  - Normal: low neutral lamps 15%, cold window fill, table light on faces.
  - Alert: lamps to 8%, dim amber floor strips.
  - Damage: one slow red sweep from the affected station only, haze if smoke is near.
  - Power short: lamps sag with the life support bus.
  - Blackout: table and battery lamps only.
- **Why look up often:** the glass shows truth while the table shows sensors. A doubtful contact within 6 km can be recognised by eye and marked from the bridge. Swell sets are visible, so you can time a launch on the up-pitch. Smoke shows apparent wind. Crew at a station lean in about 3 s before a low-confidence contact is reported. None of it is required to win.

## 9. Small screens and accessibility

- Under 900 px wide or 500 high: ship plan fits width, right column and dock become three tabs, stack collapses to a count. Portrait adds one dismissible line: "Built for a laptop. Turn sideways."
- Pointer events everywhere. Long press = right click, `touch-action: none` on the canvas, 44 px targets on coarse pointers, low quality by default there.
- No WebGL2: a plain message, not a blank page.
- UI scale 90–130%, minimum text 11 px at 100%, text contrast at least 4.5:1.
- Respect `prefers-reduced-motion`: no kick, no slow motion, 150 ms camera cut.
- Every button is a real focusable `<button>`. Volume and mute from the first click, since audio needs a gesture anyway.

# C. Do first

1. `queries.ts`, structured `Reason` and `events`, before any parallel track starts.
2. Strip-axis wind and the P1 decision.
3. Stacked deck and hangar in the first ugly table.
4. The wind polar inside the slice, not later. It is the control the slice will be judged on.
