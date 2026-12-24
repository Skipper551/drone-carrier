import { AIR, FLIGHT, ODDS, WORN } from '../../data/flight.ts';
import { AIRFRAMES } from '../../data/airframes.ts';
import { CATS, DECK } from '../../data/layout.ts';
import { convexOverlap } from '../../core/geom.ts';
import { bump, emit, reason } from '../../core/log.ts';
import { KN, PI, approach, clamp, cos, hypot, lerp, sin } from '../../core/math.ts';
import { roll } from '../../core/rng.ts';
import { DT, keepPrev, onBoard, spotDef } from '../../core/state.ts';
import type { CatState, Drone, Reason, SimState } from '../../types.ts';
import { footprint, launchLane, launchZone, setPlace, toWorldFrame } from '../deck/api.ts';
import { capacitorRate, spendCapacitor } from '../power/api.ts';
import { steadyWind } from '../ship/api.ts';
import { shipVelocity } from './geometry.ts';
import { launchCost, launchOdds, padTrouble, type At } from './odds.ts';
import { call, lastAbout, refOf, remember } from './radio.ts';
import { begin } from './missions.ts';
import { crashOnDeck, lose } from './losses.ts';
import { hoverAway } from './vertical.ts';
import type { Check } from '../../queries.ts';

/**
 * Launch stages (drone.leg while phase is 'launch'): 0 under tension, 1 on the stroke, 2 climbing
 * out, 3 going down in front of the bow.
 */
export type From = 'C1' | 'C2' | 'PAD';
const TENSION = AIR.launch.tension;

export function catOf(s: SimState, id: From): CatState | null { return s.deck.cats.find((c) => c.id === id) ?? null; }

/** Everything that makes a launch from here impossible at this moment. */
export function launchBlocks(s: SimState, d: Drone, from: From): Reason[] {
  const out: Reason[] = [], up = AIRFRAMES[d.type].vertical, me = refOf(d);
  if (up !== (from === 'PAD')) out.push(reason('wrongSpot', up ? `${d.tail} takes off from the pad` : `${d.tail} needs a catapult`, [me]));
  if (d.lashed) out.push(reason('lashed', `${d.tail} is lashed down`, [me], { fix: { type: 'lash', drone: d.id, on: false } }));
  if (d.job) out.push(reason('job', `${d.tail} is still being worked on, ${Math.ceil(Math.max(0, d.job.need - d.job.progress))} seconds`, [me]));
  if (d.battery < AIR.launch.leastBattery) out.push(reason('battery', `${d.tail} has ${Math.round(d.battery * 100)} percent battery, needs ${Math.round(AIR.launch.leastBattery * 100)}`, [me], { actual: d.battery * 100, limit: AIR.launch.leastBattery * 100 }));
  if (from === 'PAD') { out.push(...padTrouble(s, d)); return out; }
  const cat = catOf(s, from)!, name = spotDef(from).name;
  if (cat.health <= 0.2) out.push(reason('catBroken', `${name} is broken`, [{ kind: 'cat', id: from }]));
  const zone = launchZone(from, AIRFRAMES[d.type].span);
  for (const o of s.drones) if (o.id !== d.id && onBoard(o) && o.level === 0 && convexOverlap(footprint(o), zone)) out.push(reason('lane', `${o.tail} is in the way of ${name.toLowerCase()}`, [refOf(o)]));
  // A tow that holds a corridor across the lane keeps going, so the launch has to wait for it.
  out.push(...launchLane(s, d, from).filter((r) => r.code === 'laneTow' || r.code === 'towed'));
  const need = launchCost(s, d), rate = capacitorRate(s);
  if (s.power.capacitor < need && rate <= 0) out.push(reason('noPower', `Capacitors at ${Math.floor(s.power.capacitor * 100)} percent, ${d.tail} needs ${Math.ceil(need * 100)}, and the catapults have no power`, [{ kind: 'bus', id: 'catapults' }], { actual: s.power.capacitor * 100, limit: need * 100, fix: { type: 'power', bus: 'catapults', notches: 2 } }));
  return out;
}

export function checkLaunch(s: SimState, d: Drone, from: From, at?: At): Check { return launchOdds(s, d, from, launchBlocks(s, d, from), at); }

export function startLaunch(s: SimState, d: Drone, from: From): void {
  d.phase = 'launch'; d.leg = 0; d.phaseT = 0; d.charge = 0; d.chargeRate = 0; if (AIRFRAMES[d.type].folds) d.foldTarget = 0;
  if (d.plan[0]?.do === 'launch') d.plan.shift();
  s.deck.rev++;
  if (from === 'PAD') return;
  const cat = catOf(s, from)!; if (cat.phase === 'idle') { cat.phase = 'tension'; cat.t = 0; }
  emit(s, 'catTension', refOf(d), { x: d.pose.x, y: d.pose.y });
}
/** Stand down. The drone stays where it is, ready. */
export function stopLaunch(s: SimState, d: Drone): void {
  const from = d.place.kind === 'spot' ? (d.place.spot as From) : 'C1', cat = catOf(s, from);
  if (cat && cat.phase === 'tension') { cat.phase = 'idle'; cat.t = 0; }
  d.phase = 'none'; d.leg = 0; d.phaseT = 0; d.plan = [{ do: 'launch' }]; s.deck.rev++;
}

/** Catapults work through their own cycle between launches. */
export function stepCatapults(s: SimState): void {
  for (const c of s.deck.cats) {
    c.t += DT;
    if (c.phase === 'reset' && c.t >= AIR.launch.reset / Math.min(1, Math.max(0.3, c.health + 1 - WORN))) { c.phase = 'idle'; c.t = 0; }
    // Nobody left to fire: a drone was pushed off or stood down some other way.
    if ((c.phase === 'tension' || c.phase === 'firing') && !s.drones.some((d) => d.phase === 'launch' && d.place.kind === 'spot' && d.place.spot === c.id)) { c.phase = c.phase === 'firing' ? 'reset' : 'idle'; c.t = 0; }
  }
}

export function stepLaunch(s: SimState, d: Drone): void {
  if (d.place.kind === 'spot') { if (d.place.spot === 'PAD') spool(s, d); else if (d.leg === 0) tension(s, d); else stroke(s, d); return; }
  if (d.leg === 3) { fallAhead(s, d); return; }
  climbOut(s, d);
}

/** Holding time is counted in cat.t, tension itself in phaseT. */
function tension(s: SimState, d: Drone): void {
  const from = (d.place as { spot: string }).spot as 'C1' | 'C2', cat = catOf(s, from)!;
  if (cat.phase === 'reset') return;
  if (cat.phase === 'idle') { cat.phase = 'tension'; cat.t = 0; }
  const ready = TENSION - AIR.launch.drain, blocks = launchBlocks(s, d, from), short = d.phaseT <= ready && s.power.capacitor < launchCost(s, d);
  if (blocks.length || d.fold > 0.01 || (short && d.phaseT + DT > ready)) {
    // Wait at the last safe moment for the track, the wings or the bank.
    d.phaseT = Math.min(ready, d.phaseT + (blocks.length ? 0 : DT));
    if (cat.t > AIR.launch.patience) { const why = blocks[0]?.text ?? (d.fold > 0.01 ? 'Wings are not spread' : 'Not enough charge in the capacitors'); call(s, d, 'warn', `${d.tail} launch called off. ${why}.`, 'Deck'); stopLaunch(s, d); }
    return;
  }
  d.phaseT += DT;
  if (d.phaseT > ready) { const bite = (launchCost(s, d) * DT) / AIR.launch.drain; if (!spendCapacitor(s, bite)) s.power.capacitor = 0; }
  if (d.phaseT >= TENSION - 1e-9) {
    d.leg = 1; d.phaseT = 0; cat.phase = 'firing'; cat.t = 0; s.deck.rev++;
    emit(s, 'catFire', refOf(d), { x: d.pose.x, y: d.pose.y, mag: launchCost(s, d) / 0.4 });
  }
}

/** Constant acceleration from the shuttle to the bow: x = 1/2 a t^2. */
function stroke(s: SimState, d: Drone): void {
  const from = (d.place as { spot: string }).spot as 'C1' | 'C2', cat = catOf(s, from)!, start = spotDef(from), end = CATS[from].to.x, T = FLIGHT[d.type].stroke, L = end - start.x;
  keepPrev(d.pose); d.phaseT = Math.min(T, d.phaseT + DT);
  const k = d.phaseT / T; d.pose.x = start.x + L * k * k; d.speed = (2 * L * k) / T;
  if (k < 1) return;
  const check = checkLaunch(s, d, from), r = roll(s.seed, 'flight', d.id, d.sorties * 1000), why = check.factors[0];
  cat.phase = 'reset'; cat.t = 0; emit(s, 'catEnd', { kind: 'cat', id: from }, { x: end, y: d.pose.y });
  toWorldFrame(s, d); setPlace(s, d, { kind: 'air' });
  const v = shipVelocity(s); d.speed += hypot(v.x, v.y);
  d.leg = 2; d.phaseT = 0; d.sorties++; d.calls = 0; d.bolters = 0; d.recoverTo = null; d.landing = null; d.cleared = false; d.approach = null; bump(s, 'launches');
  d.waypoint = null;
  emit(s, 'airborne', refOf(d), { x: d.pose.x, y: d.pose.y, z: d.pose.z, frame: 'world' });
  if (r < check.odds.crash) { d.leg = 3; remember(s, d, `Lost on launch. ${why?.text ?? 'Bad luck'}.`); return; }
  if (r < check.odds.crash + check.odds.hard) {
    const bad = lerp(ODDS.hardDamage[0], ODDS.hardDamage[1], roll(s.seed, 'flight', d.id, d.sorties * 1000 - 1)); d.hull = Math.max(0.05, d.hull - bad);
    call(s, d, 'warn', `${d.tail} airborne, rough shot. Hull ${Math.round(d.hull * 100)} percent.${why ? ` ${why.text}.` : ''}`, 'Deck'); remember(s, d, 'Rough launch');
  } else call(s, d, 'info', `${d.tail} airborne.`, 'Deck');
}

function climbOut(s: SimState, d: Drone): void {
  // How deep it sinks off the bow shows how short the wind was.
  const k = AIR.launch, f = FLIGHT[d.type], short = Math.max(0, (f.launch.head - steadyWind(s, s.ship.heading, s.ship.speed).cat.head) / KN), dip = k.sag + short * k.sagPerKnot;
  d.phaseT += DT; d.speed = approach(d.speed, f.cruise, f.accel * DT);
  const p = d.pose; p.x += sin(p.h) * d.speed * DT; p.y += cos(p.h) * d.speed * DT;
  if (d.phaseT < k.sagTime) p.z = Math.max(1.5, DECK.height - dip * sin((PI * d.phaseT) / k.sagTime));
  else p.z += f.climb * clamp((d.phaseT - k.sagTime) / 1.5, 0.35, 1) * DT;
  if (d.phaseT >= k.climbOut) begin(s, d, d.mission, null);
}

function fallAhead(s: SimState, d: Drone): void {
  d.phaseT += DT; d.speed = approach(d.speed, 12, 9 * DT); const p = d.pose;
  p.x += sin(p.h) * d.speed * DT; p.y += cos(p.h) * d.speed * DT; p.z -= Math.min(24, 9.81 * d.phaseT) * DT;
  if (p.z <= 0) { p.z = 0; lose(s, d, 'Lost on launch', `${d.tail} went into the sea off the catapult. ${d.history[d.history.length - 1]?.text.replace('Lost on launch. ', '') ?? ''}`, 'crash', lastAbout(s, d)); }
}

/** Lifter on the pad: run up, then hover away. */
function spool(s: SimState, d: Drone): void {
  const blocks = launchBlocks(s, d, 'PAD'); if (blocks.length && d.phaseT > 0.5) { call(s, d, 'warn', `${d.tail} take-off called off. ${blocks[0]!.text}.`, 'Deck'); stopLaunch(s, d); return; }
  d.phaseT += DT; if (d.phaseT < AIR.pad.spool) return;
  const check = checkLaunch(s, d, 'PAD'), r = roll(s.seed, 'flight', d.id, d.sorties * 1000), why = check.factors.find((f) => f.code !== 'downwash');
  if (r < check.odds.crash) { crashOnDeck(s, d, `${d.tail} rolled over on the pad.${why ? ` ${why.text}.` : ''}`, 'pad'); return; }
  if (r < check.odds.crash + check.odds.hard) { d.hull = Math.max(0.05, d.hull - ODDS.hardDamage[0]); call(s, d, 'warn', `${d.tail} scraped the deck lifting off. Hull ${Math.round(d.hull * 100)} percent.`, 'Deck'); }
  d.sorties++; d.calls = 0; d.recoverTo = null; d.landing = null; d.cleared = false; d.approach = null; bump(s, 'launches');
  hoverAway(s, d);
}
