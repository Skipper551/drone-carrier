# Game design review

Written by the gameplay critic before building started. Adopted as the design baseline. Where it disagrees with PLAN.md or DECISIONS.md, those win.

All numbers below are proposals to tune, except those marked (checked), which I computed from layout.ts. My path check treats a moving airframe as a disc of half its span and parked ones as 9x9 m.

# Ten most serious flaws

**1. The slice is about 6 dead minutes out of 10.** The plan breaks its own rule 7: turn 60 s, 10 to 25 kn 75 s, charge 90-180 s. It gives no lift, tow, launch or landing times at all. With one drone, the waits are turn 60 s, transit and station about 150 s, return about 60 s and charge about 120 s, with nothing to decide.

Fixes:
- **Times.**
  - Tow 2.5 m/s, couple 4 s, uncouple 3 s.
  - Lift 10 s (L2 14 s).
  - Wing spread 10 s, tension 4 s, stroke 2.5 s.
  - Final 25 s, rollout 4 s.
  - H8 to catapult 2 is about 70 s, which overlaps the turn.
- **Open with S-03 already tensioned on catapult 1**, 35° outside limits. The player drags the heading ghost. The wind needle swings, the crosswind number turns cyan and the launch button lights. First launch by 0:30. Teach lift and tow on the second drone.
- **Make the turn a decision.** Launch is allowed before limits are met, with live odds shown (12%, 5%, 1%). Launch early or wait.
- **Landing is the climax.**
  - Table glideslope with a live risk ring. The player can trim heading by 5° or wave off until 6 s out.
  - Grade the trap: wire 1-4, one word from the deck, saved to that tail's history.
  - Sound: rising approach whine, wire slap, engine spool-down, then silence.
- **Drag the lander to its parking spot during final.** The tow starts on hook release, so the strip clears in about 10 s. This is the satisfying move.
- **Charging.** 1 notch per drone = 180 s, 2 = 90 s (fast, adds wear and charger-room heat). Show the propulsion notch you took. Below 100% the player may launch anyway.
- **Never have only one drone in play.** While one charges, another is always 60-90 s from needing the strip.

**2. "Head into wind at 10 kn forever" solves everything.** (checked) With 14 kn wind that gives 24 kn over the deck and 4 kn strip crosswind. Catapults and strip are both open permanently. With 6 kn wind, strip crosswind never exceeds 7.7 kn at 10 kn on any heading, so a truly calm scenario 1 never teaches turning at all.

Fixes:
- Scenario 1 wind is 14 kn from 060, ship heading 000. Strip crosswind is 14.9 against a limit of 10. It needs a 35° turn, about 23 s. "Calm sea" means low waves, not no wind.
- Make headwind substitutable. Each knot below an airframe's need costs +0.01 capacitor and +1% launch risk. Needs: interceptor 20, scout 14, relay 20, jammer 26, loaded strike 30.
- Above 30 kn over the deck: tow speed x0.6, spread wings can't be moved, teams tire twice as fast.
- Pitch scales with speed and heading into the waves. At sea state 5, head-on at 15 kn gives 2.2° against a 2.0° limit; 25° off gives 1.4° but adds crosswind.
- Escorted ships go downwind at 12 kn and must stay within 3 km. Opening speed is 22 kn, so each recovery window is about 4 minutes, followed by a sprint back.
- Hostiles home on the ship's last known course, so a constant heading gets a raid on the bow.

**3. Firing arcs barely matter and never endanger your own drones.** (checked) Guns and racks together leave a blind cone of only 10-20° at bow and stern. The approach path lies at bearing about 170°, just outside both gun arcs. The bolter path is outside them too.

Fixes:
- Racks half-width 55°, guns half-width 65°.
- Put the marshal stack 1.5 km off the port beam, inside the port gun and port rack arcs.
- Payoff (checked), 18 kn wind, raid dead upwind, 10 kn ship speed:
  - Turn 40° to starboard of the wind: strip crosswind 7.2 and the port rack bears, but catapults are out at 11.6. You can recover and shoot, not launch.
  - Turn 40° to port: strip crosswind 15.6, everything shut.
  - Surface this with coloured "launch / land / port rack / starboard rack" sectors on the heading ghost.
- VLS exhaust radius 18 m fouls P2 and the bow end of catapult 1. The cell order blocks and names the drone, with an explicit "force" that scorches it.

**4. Five of the eight types are number variants.** One precise mechanic each:

| Type | Mechanic |
|---|---|
| Scout | 20 m span, 7 m folded. Lift 1 (13x12) only when folded. Batteries are in the wings: folded charges at half rate. So two spots and fast, or one and slow. |
| Interceptor | 270 s endurance, fast-charges in 60 s at 2 notches. Can hold alert on a catapult (launch in 4 s), but that eats the catapult. |
| Strike | Arming 100 s with a deck team, in the hangar only. Armed means no charging. Cook-off timer 45 s when the compartment's fire > 0.3. H5 sits directly above the aft magazine. |
| Lifter | 17 m, lands on PAD, no strip needed. 18 m downwash: S1 and S2 (16-17 m away, checked) must be empty or lashed. |
| Jammer | Charging takes 3 notches. Jamming within 5 km of the ship caps all links there at "weak", so no assisted landing and bolter risk +15%. Pod stays hot 40 s after landing: no lift, no charging. |
| Relay | 12 min endurance, handover needs 30 s of both airborne. That forces a timed launch, then a recovery behind it. |
| Subhunter | Approaches at half speed, so it holds the strip 50 s, not 25. Buoys reload on deck only, at A4/A5, 60 s with a deck team. |
| Swarm | Launches 12 in 6 s from one catapult. Recovery is a net on the aft strip, 4 s per unit, so 48 s of foul strip plus a deck team. "Take 5, abandon 7" must be possible. Stock 36. |

**5. The plan promises coupling but never specifies it.** Eighteen notches against 30 is a budget, not a dilemma. The eight to build:
1. **Combat posture costs charging.** Weapons 5 + sensors 4 + catapults 4 + propulsion 5 + life 2 = 20 of 18. Already over, with zero charging.
2. **Railgun costs launches.** A shot takes 0.6 capacitor; a launch takes 0.25-0.4. Refill is 0.01/s per notch, so one shot at 2 notches delays launches 30 s.
3. **Fast charging costs fire risk.** Three or more fast chargers heat the charger room +0.1/min. Above 0.7 it can ignite. It is two doors from the aft magazine (CHG, LIF, MGA, checked).
4. **Sensors cost stealth.** Each notch above 2 gives +25% detection range, and hostiles find you 15% further out.
5. **Reload costs deck flow.** There are three deck teams. A rack reload takes one for 100 s, a loadout one for 60-100 s. Each team supports two tows at once.
6. **Fire costs the hangar.** One team holds a fire, two shrink it in 75 s. Sealing HG1/HG2 strands H1-H3 and both lifters, because HG1 has no lift.
7. **Water costs list.** 3° list gives tow x0.7 and landing risk +8%; 6° stops the lifts. Fire hoses add water: every 60 s of hosing adds 0.3° unless pumps are running.
8. **Aft magazine flooding costs the signature weapon.** It feeds both racks and the port gun. The forward one feeds SAM, starboard gun, railgun and decoys. Flooding takes 20 s and is irreversible.

Life support must bite below 2 notches (smoke clears at a quarter rate, fatigue x2), or it is a free donor.

**6. Other dominant tactics are open.**
- **All free to fire.** Fix:
  - Free fires on anything with hostile confidence > 0.5, or any unknown inside 2.5 km, at 2 SAMs per contact.
  - Weak-link friendlies show as unknown.
  - 30-40% of a raid is cheap bait. Total SAM is 16, reload 40 s per cell.
  - Civilian traffic is present in every scenario. Shooting it costs 40 confidence.
  - "Ask" waits 6 s with a visible countdown and defaults to hold, but shoots with the better target pick.
- **Park everything on deck.** Fix:
  - Ship 16-18 airframes. Only 8 deck spots are harmless, and only four have chargers.
  - Repair and loadouts are hangar-only.
  - Unlashed drones slide above 6° roll. Lashing takes 20 s.
  - A deck hit splashes drones within 12 m.
- **Permanent reactor push.** Heat fills in 120 s and cools in 240 s. Scram costs 9 notches for 45 s.
- **Seal every door at the start.** Sealed engine, reactor and charger rooms overheat after 180 s, and no team can cross.

**7. The rule type can't express the brief's own example.** `RuleChip` holds one scalar. `else` is ambiguous between "IF was false" and "THEN was impossible"; the brief means the second. There is no claim record, no latch and no manual override. A rule would undo the player's drag on the next tick, which players hate most.

Fixes:
- `then: Action[]` and `orElse: Action[]`, tried in order when refused. Chips get `args`.
- State triggers fire once on becoming true and re-arm with 5% hysteresis. Add a `cooldown` field.
- A manual order locks that drone against rules until the order completes plus 20 s. Show a hand icon and a "release" button.
- Every action takes a claim on a resource (drone, strip, lift, catapult, bus, helm, mount). Higher rule wins. The loser is logged "lost to Rule 2".
- **Rules run on people.** Each manned operations team supports 6 rules; each extra adds 2 s delay to all. Smoke in OPS or both teams down means rules evaluate every 10 s.
- `autoLand` is a hidden rule. Delete the boolean and ship it as visible starter rule 1.

**8. Layout notes and plan text are partly false.** (checked)
- **J1/J2 do not block the lane.** With both occupied, an 8 m airframe still goes lift 2 to catapult 2 (57 m) without touching the strip. At 12 m and wider it must foul the strip. Relabel: "Wide airframes must cross the strip".
- **S spots don't need catapult 2 from lift 1.** L1 to S1 is 15 m, clear. S1 occupied traps S2 and S3 behind catapult 2. That is a better problem, a last-in-first-out street. Say so.
- **A1 fouls the strip only when A2-A5 are full.**
- **P spots really do need the strip or catapult 1.** Good.
- **H4 (x -26) sits on the HG1/HG2 fire door line and H7's footprint crosses the HG2/HG3 one.** Move them to -31 and 7, or shift the walls.
- **No vertical adjacency exists.** The hangar over the magazine is harmless today. Add `above/below` heat transfer.

**9. A sortie is five or six orders of busywork.** Move, spread, mission, launch, land, tow, charge, x12 drones. Automation must relieve decisions, not clicks.

Fixes:
- One drag from hangar to catapult plans every leg.
- Dropping a drone on the sea layer sets mission, loadout and catapult, then stops at "ready". Launch stays a deliberate press.
- `drone.plan` holds queued steps, editable as chips under the tail number.
- Up to three staged launches per catapult queue.
- Unlock the rule editor at the end of scenario 1, by offering to turn the player's last repeated action into a rule.

**10. Losses can't be explained, and confidence is undefined.** `Report` has no causal parent, so "a causal chain built from the log" is impossible.

Fixes:
- Add `Report.because: number | null` and always set it. The loss screen walks back up to 5 links.
- Confidence starts at 100:

| Event | Change |
|---|---|
| Decline a tasking | -3 |
| Fail or expire | -15 to -30 |
| Drone lost | -6 |
| Swarm unit abandoned | -0.5 |
| Crew death | -5 |
| Civilian hit | -40 |
| Tasking done | +5 to +15 |

- Accepting everything should lose; declining more than half should lose more slowly.

# Rule vocabulary

**Scopes:** any drone; type is X; tail is N; loadout is X; drones in zone (deck, hangar, stack, air); mount or mount kind; lift; compartment kind; team kind; the ship.

**Triggers:**
- *Drone:* battery drops below %; hull drops below %; just landed; just launched; arrived on station; charge reaches %; link lost; link restored; enters stack; bolters; loadout finished; stores empty.
- *Deck:* strip becomes foul or clear; spot becomes free; tow blocked for > n s; lift arrives.
- *Ship:* fire starts; smoke above; water above; list above; reactor heat above; capacitor below.
- *Picture:* new contact; contact classified; missile inbound; tasking arrives; every n s.

**Conditions** (all must hold; each can be negated):
- battery, hull, wear, stores compared with a value
- range to ship; armed; folded; type; has mission
- free charger exists; free spots in a group (count); stack length
- strip clear; catapult free; within launch limits; within landing limits
- wind over deck; speed; list; pitch
- bus notches; capacitor; reactor heat
- contact domain, guess, confidence, range; friendly within n m of the line of fire
- fire within n rooms of a magazine; team idle; fatigue
- alert state

**Actions:**
- *Drone:* return; hold in stack; move to front of stack; land; wave off; move to nearest free (charger, park aft, park bow, hangar, spot N); launch when ready; launch replacement of the same type; start or stop charging (slow, fast); fold or spread; load X; disarm; abandon.
- *Ship:* turn into wind; hold heading; set speed; set bus to n; raise bus priority; push on or off; send lift to level.
- *Crew:* send nearest free team to (fight, patch, reload, treat, rest); seal or open door.
- *Weapons:* set mode; drop decoys; request fire.
- *Player:* alert me; pause the game; ask me first (wraps any action).

**Starter rules designed to collide:**
1. "Battery < 25%: return."
2. "Landed: nearest free charger, else park aft."
3. "Stack not empty: turn into wind."

Expected failures:
- Rule 1 brings four drones home at once while the strip is foul.
- Rule 2 sends one to S1 across catapult 2 mid-launch, and trades towing in a raid for a tow queue.
- Rule 3 sails away from the escort.
- "Fire starts: seal door" traps the team that a "fight fire" rule just sent.
- "Capacitor low: catapults to 4" fights "charging to 6" until one loses visibly.
- "Missile inbound: port gun free" shoots a link-lost lifter.

# Scenario timelines

**1. First watch.** Wind 14 kn from 060. 10 min.

| Time | Event | Forces |
|---|---|---|
| 0:00 | S-03 on catapult 1, crosswind red | Turn |
| 0:30 | Limits reached | Launch |
| 0:50 | "Get an interceptor up" | Lift, tow, spread |
| 1:30 | Tasking: identify contact A, 5 km | Use the sea layer |
| 3:00 | S-01 from the last watch inbound, 24% battery; R-02 parked with a wing over the strip | Move R-02 |
| 4:15 | S-01 on final | Trim, wave off, trap |
| 4:45 | S-01 needs charge; bus is at zero | Take notches from something |
| 5:30 | Wind veers 50° over 60 s | Re-turn before S-03 returns |
| 6:30 | Runaway survey drone heads for a freighter | Launch interceptor (270 s) |
| 8:00 | S-03 and the interceptor want the strip in the wrong order | Reorder the stack |
| 8:45 | Burst tyre fouls the strip 40 s | Hold one, watch its battery |
| 10:00 | All aboard | Offer the first rule |

- **Win:** contact identified, freighter safe, no more than one drone lost.
- **Lose:** confidence 0. Idle loses at 8:30: S-01 ditches 5:00 (-30), contact expires 7:00 (-30), freighter hit (-45).

**2. Bad weather.** 15 min. Two lifters, one needs 150 s repair.

| Time | Event | Forces |
|---|---|---|
| 0:00 | Trawler overdue; search circle 12 km; wind 22 kn, sea 3 | Scouts plus relay |
| 1:30 | Second lifter needs a repair team | Repair or keep the team free |
| 3:00 | Rain, detection -30% | Sensor notches or more scouts |
| 4:00 | False echo | Verify, or commit a lifter |
| 5:00 | Wind 30, sea 4 | Lash or strike below |
| 6:00 | Trawler found, 14 aboard; a lifter carries 8 | Two trips or two lifters |
| 7:00 | Relay at 25% | Overlapped handover |
| 8:30 | Wave floods bow stores, list 2° | Pumps versus propulsion |
| 9:30 | Liner asks for a medical lift | Decline or split lifters |
| 10:30 | Wind 38, sea 6 | Slow to 5 kn; pitch windows of 8 s |
| 12:00 | Trawler sinks | Last pickup |
| 14:00 | Final recovery | Land or ditch |

- **Win:** 10 or more of 14 rescued, one lifter aboard.
- **Lose:** fewer than 6 rescued, confidence 0, or ship lost.

**3. Saturation.** 15 min. The air group is the defence: nothing on the hull shoots (see DECISIONS, "Defend with drones"). Catapult 1 dead, wind 18 kn, five interceptors with four darts each, two scouts, a relay, one strike drone. Two repair teams available, the third is trapped behind a sealed door.

| Time | Event | Forces |
|---|---|---|
| 0:00 | Two interceptors airborne, raid warning 4 min | Scouts out early for sight, or save the only catapult for interceptors |
| 0:45 | Charger-room fire | Commit repair teams; charging halves |
| 2:00 | Airliner crosses the threat axis | Look before shooting |
| 4:00 | Wave 1: few loiterers, from upwind | Meet them far out or near the ship |
| 5:00 | First interceptors low on battery and darts | Land, launch the next: one strip, one catapult, one wind |
| 6:00 | Life support alight if ignored | Flood the magazine (no more reloads from it), seal, or gamble |
| 7:00 | Wave 2: more, with bait, two axes | Split the interceptors, do not waste darts on bait |
| 8:30 | Whatever got through burns above the magazine | Armed strike drone: move, launch or dump |
| 9:30 | Wave 3 with a jammer | Links weak: relay forward, or fight close in |
| 11:00 | Corvette at 18 km | Strike drone, if it still can |
| 14:30 | Survivors return | Recover on a hurt deck |

- **Win:** afloat at 15:00 and the corvette driven off, or gone without reaching its range.
- **Lose:** sunk, magazine explosion, confidence 0. Idle: magazine goes about 7:30.
- **Bot target:** careful wins 25-45%. Launching everything at once must lose to the second wave: all batteries run out together.
- Wave sizes come out of the bot games, not out of this table. A leak has to hurt and stay survivable: one hit is a fire, not the end.

**Endless.** Pressure P = minutes/4, seeded.

| Beat | What happens |
|---|---|
| 0:00 | One tasking, 120 s grace |
| Every 150 s, falling to 70 s at P=6 | New tasking, always overlapping the last by 30% |
| P1 | Search or identify only |
| P2 | Escort going downwind; delivery; first system fault |
| P3 | First raid, small, met by interceptors |
| P4 | Rescue during a raid; weather front |
| P5 | Night falls or fog comes in; two lifters wanted at once |
| P6 | Raid with a jammer while a vessel needs help |
| Every 8 min | 90 s lull with a choice: one airframe, a reload of darts, or a rested crew |
| After P6 | Two threats at once; repairs 10% slower per step |

- **Never** two crises of the same kind in a row.
- **End:** confidence 0 or ship lost.
- **Score:** taskings, airframes kept, crew kept, minutes.

# Missing state

- **Drone:** `plan[]`, `nextSpot`, `manualUntil`, `lashed`, `cookoff`, `hotUntil`, `linkVia`, `chargeRate: 0|1|2`, `wreck`, `landing: {risk, wire, factors[]}`, `swarm: {x, y, state}[]` (a `units` count cannot show 12 airframes).
- **Deck:** `hazards[]` (exhaust, downwash, debris, fire: shape, until, cause), `marshal: {x, y}`, per-catapult queue.
- **Weapons:** `MountState.reloadTeam`, `fouledBy[]`, `askExpires`; magazine `floodT`.
- **World:** `buoys[]`, decoy and jam `clouds[]`, own `signature`.
- **Power:** `brownout`, per-bus damage cap.
- **Rules:** `claims[]`, `ruleLog[]`, `cooldown`, `lastEval`.
- **Reports and score:** `Report.because`, `stats`, `confidenceLog[]`.
- **Contact:** move `truth` to a separate map, or views and rules will eventually read it.
- **Orders:**
  - `force: true` on launch, land, answer and salvo
  - `launch` with mission
  - `plan`, `lash`, `disarm`, `ditch`, `releaseManual`
  - `takeUnits`
  - Split `jettison` into "dump stores" and "push overboard"

