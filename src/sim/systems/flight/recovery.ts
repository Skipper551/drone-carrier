import { AIR, FLIGHT, ODDS } from '../../data/flight.ts';
import { AIRFRAMES } from '../../data/airframes.ts';
import { DECK, STRIP } from '../../data/layout.ts';
import { bump, emit } from '../../core/log.ts';
import { KN, PI, TAU, acos, approach, approachAngle, bearing, clamp, cos, hypot, lerp, sin, wrapPi, wrapTau } from '../../core/math.ts';
import { roll } from '../../core/rng.ts';
import { DT, airborne, findDrone } from '../../core/state.ts';
import type { Drone, OrderSource, Reason, SimState, Vec2 } from '../../types.ts';
import { claimStrip, clearFromStrip, releaseStrip, reserveRecovery, setPlace, stripFoul, stripPoint, toShipFrame } from '../deck/api.ts';
import { STRIP_ANGLE } from '../ship/api.ts';
import { canTurnIn, joinPoint, patternSpeed, secondsToTouch, slotFor } from './eta.ts';
import { closure, fromStrip, gateDistance, shipPoint, shipVelocity, STRIP_END, stripCourse, toStrip } from './geometry.ts';
import { angleOn, fly, flyTo, orbit, turnRadius } from './guidance.ts';
import { crashOnDeck } from './losses.ts';
import { sendHome } from './missions.ts';
import { figure, foulReason, landCheck } from './odds.ts';
import { landedHot, netSeconds } from './special.ts';
import { call, refOf, remember } from './radio.ts';

/**
 * The way home. Stages (drone.leg) by phase:
 *   marshal  0 holding in the stack, 1 flying round to line up, 2 turning on to the line,
 *            3 on the line but the strip is not ours yet
 *   final    0 on the glide path with the strip claimed
 *   rollout  0 over the deck, hook down, 1 on the wire, 2 stopped, 3 a wreck still sliding
 *   bolter   0 rolling to the angled end, 1 climbing away
 *   waveOff  0 climbing away
 */

const F = AIR.final;

// ---------------------------------------------------------------- the stack

/** A neat circle off the port beam. Every drone has its own place on it, and height by its turn to land. */
export function stepStack(s: SimState, d: Drone): void {
  const m = AIR.marshal, c = shipPoint(s, m.x, m.y), v = shipVelocity(s), turn = TAU / m.lap, i = Math.max(0, s.deck.stack.indexOf(d.id));
  const slot = wrapTau(s.time * turn + d.id * 2.399963), behind = wrapPi(slot - angleOn(c, d.pose));
  orbit(d, c, m.r, clamp(turn * m.r * (1 + clamp(behind * 0.5, -0.22, 0.35)), 30, FLIGHT[d.type].cruise), m.z + i * m.step, v);
  d.phaseT += DT; d.waypoint = null;
}

/** Drones cleared to land leave when there is room behind the one ahead. */
export function sendNextIn(s: SimState): void {
  let padBusy = false;
  for (const d of s.drones) {
    const up = AIRFRAMES[d.type].vertical, coming = (d.phase === 'marshal' && d.leg > 0) || d.phase === 'final' || (d.phase === 'hover' && d.leg === 1);
    if (up) padBusy ||= coming;
  }
  const order = [...s.deck.stack, ...s.drones.filter((d) => d.phase === 'return').map((d) => d.id)], seen = new Set<number>();
  for (const id of order) {
    if (seen.has(id)) continue; seen.add(id); const d = findDrone(s, id);
    if (!d || !d.cleared || !airborne(d) || !(d.phase === 'return' || (d.phase === 'marshal' && d.leg === 0))) continue;
    if (AIRFRAMES[d.type].vertical) { if (!padBusy) { padBusy = true; goIn(s, d); } continue; }
    if (secondsToTouch(s, d) >= slotFor(s, d)) goIn(s, d);
  }
}
function goIn(s: SimState, d: Drone): void {
  d.phase = 'marshal'; d.leg = 1; d.phaseT = 0; d.approach = { turn: s.nextId++, out: 0 }; if (!s.deck.stack.includes(d.id)) s.deck.stack.push(d.id);
  call(s, d, 'info', `${d.tail} inbound, ${Math.round(secondsToTouch(s, d))} seconds.`);
}

// ---------------------------------------------------------------- lining up

export function stepInbound(s: SimState, d: Drone, vel: Vec2): void {
  d.phaseT += DT; const v = patternSpeed(d);
  if (d.leg === 1) {
    // Too early for its place in the line: fly the leg further out, or come in slower when it is already straight behind the ship.
    const eta = secondsToTouch(s, d), early = slotFor(s, d) - eta, line = d.approach!;
    const j = joinPoint(s, d), slow = early > 0 ? Math.max(F.slowMost, eta / (eta + early)) : 1;
    if (!j.straight) line.out = clamp(line.out + clamp(early > 0 ? early : Math.min(0, early + 4), -1, 1) * F.outRate * DT, 0, F.outMost);
    const at = fromStrip(s, j.a, j.l), far = hypot(at.x - d.pose.x, at.y - d.pose.y); d.waypoint = at;
    flyTo(d, at, (far > 2500 ? FLIGHT[d.type].cruise : v) * slow, 130);
    const p = toStrip(s, d.pose.x, d.pose.y);
    if (far < 140 || (early <= 0 && canTurnIn(s, d, j))) { d.leg = 2; d.phaseT = 0; }
    return;
  }
  const p = toStrip(s, d.pose.x, d.pose.y), gate = gateDistance(s, d); d.waypoint = fromStrip(s, 0, 0);
  if (d.leg === 2) {
    if (p.a <= gate && Math.abs(p.l) < 90 && Math.abs(wrapPi(d.pose.h - stripCourse(s))) < 0.6) { d.leg = 3; d.phaseT = 0; }
    else if (p.a < gate * 0.72) { d.leg = 1; d.phaseT = 0; return; }
    else {
      // Turn so as to roll out on the line: the angle to hold falls to zero along a circle that just touches it.
      const r = turnRadius(d, d.speed) * 1.12, off = Math.abs(p.l), cut = off >= r ? PI / 2 : Math.min(acos(1 - off / r), 0.02 * off + 0.02);
      fly(d, wrapTau(stripCourse(s) + (p.l > 0 ? -cut : cut)), Math.abs(wrapPi(d.pose.h - stripCourse(s))) < 1 ? closure(s, d) + s.ship.speed + 6 : v, glideHeight(gate) + 6); return;
    }
  }
  // On the line. The strip must be clear and a spot found before this counts as final.
  descend(s, d, vel); const left = secondsToTouch(s, d), hold = askForStrip(s, d);
  if (!hold) {
    d.phase = 'final'; d.leg = 0; d.phaseT = 0; const i = s.deck.stack.indexOf(d.id); if (i >= 0) s.deck.stack.splice(i, 1);
    emit(s, 'ball', refOf(d), { x: d.pose.x, y: d.pose.y, z: d.pose.z, frame: 'world' }); call(s, d, 'info', `${d.tail}, ball.`); judgeLine(s, d);
  } else if (left < F.claimBy) waveOff(s, d, hold.text, { by: 'auto', why: hold.text });
}

/** Null when the strip and a parking spot are ours, otherwise what is in the way. */
function askForStrip(s: SimState, d: Drone): Reason | null {
  const strip = s.deck.strip; if (strip.closed) return strip.closed;
  const foul = stripFoul(s, STRIP.width - 2, d.id); if (foul.length) return foulReason(s, foul);
  const c = strip.claim; if (c && c.id !== d.id) return { code: 'claimed', text: c.by === 'tow' ? `${towed(s, c.id)} is being towed across the strip` : `${findDrone(s, c.id)?.tail ?? 'Another drone'} still has the strip`, refs: [{ kind: 'strip', id: 'strip' }] };
  const spot = reserveRecovery(s, d); if (!('spot' in spot) && spot.code !== 'unbuilt' && d.battery > 0.06 && !d.manual) return spot;
  if ('spot' in spot) d.recoverTo = spot.spot;
  return claimStrip(s, 'land', d.id) ? null : { code: 'claimed', text: 'The strip is taken', refs: [{ kind: 'strip', id: 'strip' }] };
}
const towed = (s: SimState, move: number): string => { const m = s.deck.moves.find((x) => x.id === move || x.drone === move); return (m && findDrone(s, m.drone)?.tail) ?? 'Something'; };

const glideHeight = (a: number): number => DECK.height + Math.max(0, a) * F.slope;

/** One step down the glide path, relative to a strip that moves, turns and pitches. */
function descend(s: SimState, d: Drone, vel: Vec2): void {
  const p = toStrip(s, d.pose.x, d.pose.y), ship = shipVelocity(s), course = stripCourse(s), ux = sin(course), uy = cos(course);
  const now = (vel.x - ship.x) * ux + (vel.y - ship.y) * uy, side = (vel.x - ship.x) * uy - (vel.y - ship.y) * ux;
  const run = approach(clamp(now, 10, 200), closure(s, d), 9 * DT);
  // Gusts and a moving deck keep it hunting about the line, more so in bad conditions.
  const w = s.ship.wod.strip, rough = 0.35 + Math.max(0, Math.abs(w.cross) / KN - 4) * 0.09 + s.ship.deckMotion * 1.6, reach = clamp(p.a / 260, 0.25, 1.6);
  const hunt = rough * reach * (sin(s.time * 0.83 + d.id * 1.7) * 0.7 + sin(s.time * 0.37 + d.id * 0.9) * 0.6);
  const most = F.correct[0] + p.a * F.correct[1], want = clamp((hunt - p.l) * 0.55, -most, most), across = approach(clamp(side, -40, 40), want, 14 * DT);
  // Seen from the deck the ship has just moved away from the drone, so carry it along with her first.
  const a = p.a - (run + ship.x * ux + ship.y * uy) * DT, l = p.l + (across + ship.x * uy - ship.y * ux) * DT, high = d.pose.z - glideHeight(p.a), at = fromStrip(s, a, l);
  d.pose.x = at.x; d.pose.y = at.y; d.pose.z = Math.max(DECK.height, glideHeight(a) + high * (1 - 0.35 * DT));
  // Nose into the wind on the way in, straightened just before the wheels touch.
  const wind = s.env.windSpeed, gx = ship.x + ux * run, gy = ship.y + uy * run, crab = bearing(0, 0, gx + sin(s.env.windFrom) * wind, gy + cos(s.env.windFrom) * wind);
  const straight = clamp((a / run - 0.4) / 1.4, 0, 1); d.pose.h = approachAngle(d.pose.h, wrapTau(course + wrapPi(crab - course) * straight), 0.5 * DT);
  d.speed = hypot(gx, gy);
}

function judgeLine(s: SimState, d: Drone): void { const c = landCheck(s, d.id); d.landing = { odds: c.odds, factors: c.factors, wire: 0, offset: toStrip(s, d.pose.x, d.pose.y).l, hard: false }; }

export function stepFinal(s: SimState, d: Drone, vel: Vec2): void {
  d.phaseT += DT; d.waypoint = fromStrip(s, 0, 0); descend(s, d, vel); judgeLine(s, d);
  const p = toStrip(s, d.pose.x, d.pose.y), left = secondsToTouch(s, d);
  if (left > F.lastCall) {
    const strip = s.deck.strip, foul = stripFoul(s, STRIP.width - 2, d.id);
    const why = strip.closed?.text ?? (foul.length ? foulReason(s, foul).text : strip.claim?.id !== d.id ? 'The strip was given away' : offLine(s, d, p, left));
    if (why) { waveOff(s, d, why, { by: 'auto', why }); return; }
  }
  if (STRIP.touchdown - p.a >= AIR.wires[0]! - AIR.touchBefore) decide(s, d);
}

/** Too far off the line to get back on it in the distance left. Usually because the ship turned away. */
function offLine(s: SimState, d: Drone, p: { a: number; l: number }, left: number): string | null {
  const off = Math.abs(p.l), back = left < F.waveOffUntil ? 0 : ((F.correct[0] * p.a + 0.5 * F.correct[1] * p.a * p.a) / closure(s, d)) * 0.8;
  if (off < F.lineup + back) return null;
  return Math.abs(s.ship.yawRate) > 0.004 || back > 0 ? `The ship turned under it, ${figure(off)} metres off the line` : `${figure(off)} metres ${p.l < 0 ? 'left' : 'right'} of the line`;
}

/** Give up this approach. The drone goes to the front of the stack and waits for a new clearance. */
export function waveOff(s: SimState, d: Drone, why: string | null, src: OrderSource): void {
  releaseStrip(s, d.id); d.phase = 'waveOff'; d.leg = 0; d.phaseT = 0; d.cleared = false; d.approach = null; d.recoverTo = null; d.landing = null; d.waypoint = null; d.cause = src.by === 'player' ? null : src; front(s, d);
  emit(s, 'waveOff', refOf(d), { x: d.pose.x, y: d.pose.y, z: d.pose.z, frame: 'world' });
  call(s, d, src.by === 'player' ? 'info' : 'warn', why ? `${d.tail} waved off. ${why}.` : `${d.tail} waved off, going round.`, 'Deck'); bump(s, 'waveOffs');
}
function front(s: SimState, d: Drone): void { const k = s.deck.stack, i = k.indexOf(d.id); if (i >= 0) k.splice(i, 1); k.unshift(d.id); }

export function stepGoAround(s: SimState, d: Drone): void {
  const f = FLIGHT[d.type]; d.phaseT += DT;
  if (d.phase === 'bolter' && d.leg === 0) {
    // Wheels on the deck, hook missed, full power to the angled end.
    d.speed = approach(d.speed, f.approach + 10, f.accel * DT); d.pose.x += sin(d.pose.h) * d.speed * DT; d.pose.y += cos(d.pose.h) * d.speed * DT; d.pose.z = DECK.height;
    if (toStrip(s, d.pose.x, d.pose.y).a <= STRIP_END) { d.leg = 1; d.phaseT = 0; releaseStrip(s, d.id); emit(s, 'airborne', refOf(d), { x: d.pose.x, y: d.pose.y, z: d.pose.z, frame: 'world', mag: 0.5 }); }
    return;
  }
  // Off the end it sinks a little before it climbs.
  const sink = d.phase === 'bolter' && d.phaseT < 1.2 ? -2.5 : f.climb * clamp(d.phaseT / 2, 0.3, 1);
  d.speed = approach(d.speed, Math.min(f.cruise, 95), f.accel * DT); d.pose.x += sin(d.pose.h) * d.speed * DT; d.pose.y += cos(d.pose.h) * d.speed * DT; d.pose.z += sink * DT;
  if (d.phaseT > F.goAround) sendHome(s, d, null, null);
}

// ---------------------------------------------------------------- the deck

/** Over the stern: one roll against exactly the odds shown decides how this ends. */
function decide(s: SimState, d: Drone): void {
  const c = landCheck(s, d.id), o = c.odds, n = d.sorties * 1000 + 500 + d.bolters, r = roll(s.seed, 'flight', d.id, n), luck = roll(s.seed, 'flight', d.id, n + 100000);
  const off = toStrip(s, d.pose.x, d.pose.y).l, why = c.factors[0], v = closure(s, d);
  if (r < o.crash) {
    d.landing = { odds: o, factors: c.factors, wire: 0, offset: off, hard: false }; aboard(s, d, v); emit(s, 'touch', refOf(d), { x: d.pose.x, y: d.pose.y, mag: 2 });
    crashOnDeck(s, d, `${d.tail} crashed on the strip.${why ? ` ${why.text}.` : ''}`, 'strip'); bump(s, 'crashes'); return;
  }
  if (r < o.crash + o.bolter) {
    d.landing = { odds: o, factors: c.factors, wire: 0, offset: off, hard: false }; d.phase = 'bolter'; d.leg = 0; d.phaseT = 0; d.bolters++; d.cleared = false; d.approach = null; d.recoverTo = null; d.pose.z = DECK.height; d.pose.h = wrapTau(stripCourse(s)); d.speed = v + s.ship.speed; front(s, d);
    emit(s, 'touch', refOf(d), { x: d.pose.x, y: d.pose.y, z: d.pose.z, frame: 'world' }); emit(s, 'bolter', refOf(d), { x: d.pose.x, y: d.pose.y, z: d.pose.z, frame: 'world' });
    call(s, d, 'warn', `${d.tail} bolter, missed the wires.${why ? ` ${why.text}.` : ''} Going round.`, 'Deck'); remember(s, d, `Bolter${why ? `. ${why.text}` : ''}`); bump(s, 'bolters'); return;
  }
  const hard = r < o.crash + o.bolter + o.hard;
  // Good conditions put it on the third wire, trouble scatters it. A hard one is usually short.
  const spread = 0.25 + (1 - o.good) * 2.2, wire = clamp(Math.round((hard ? 1.6 : 2.9) + (luck - 0.5) * 2 * spread * 1.6), 1, 4);
  d.landing = { odds: o, factors: c.factors, wire, offset: off, hard }; aboard(s, d, v); d.phase = 'rollout'; d.leg = 0; d.phaseT = 0;
  if (hard) { d.hull = Math.max(0.05, d.hull - lerp(ODDS.hardDamage[0], ODDS.hardDamage[1], roll(s.seed, 'flight', d.id, n + 200000))); d.wear = Math.min(1, d.wear + 0.08); }
  bump(s, 'landings'); if (hard) bump(s, 'hardLandings');
}
/** Into the ship's frame, still moving at the closing speed. */
function aboard(s: SimState, d: Drone, v: number): void { toShipFrame(s, d); setPlace(s, d, { kind: 'strip' }); d.speed = v; d.pose.z = Math.max(0, d.pose.z); d.waypoint = null; d.waiting = null; d.approach = null; s.deck.strip.touchedAt = s.time; }
const alongOf = (d: Drone): number => { const o = stripPoint(0), u = stripPoint(1); return (d.pose.x - o.x) * (u.x - o.x) + (d.pose.y - o.y) * (u.y - o.y); };
function putAlong(d: Drone, along: number, off: number): void { const p = stripPoint(along, off); d.pose.x = p.x; d.pose.y = p.y; }

/** The wire is fixed on both sides and pulls whatever hangs in it towards the middle, so nobody stops with a wing over the edge. */
const pulled = (off: number, along: number, stop: number): number => off * (1 - AIR.rollout.centre * clamp((along - AIR.wires[0]!) / (stop - AIR.wires[0]!), 0, 1));

export function stepRollout(s: SimState, d: Drone): void {
  const L = d.landing, off = L?.offset ?? 0;
  if (d.leg === 2) { settle(s, d); return; }
  const from = alongOf(d);
  if (d.leg === 3) { slide(s, d, from, off); return; }
  d.pose.h = approachAngle(d.pose.h, STRIP_ANGLE, 0.6 * DT);
  if (d.leg === 0) {
    const hook = AIR.wires[(L?.wire ?? 3) - 1]!, wheels = hook - AIR.touchBefore, to = from + d.speed * DT; putAlong(d, to, pulled(off, to, STRIP.stop));
    d.pose.z = to >= wheels ? 0 : Math.max(0, d.pose.z * (1 - (d.speed * DT) / Math.max(d.speed * DT, wheels - from)));
    if (from < wheels && to >= wheels) {
      const hard = L?.hard ?? false; emit(s, 'touch', refOf(d), { x: d.pose.x, y: d.pose.y, mag: hard ? 2 : 1 });
      if (hard) emit(s, 'hardLanding', refOf(d), { x: d.pose.x, y: d.pose.y });
    }
    if (to >= hook) { d.leg = 1; emit(s, 'wire', { kind: 'strip', id: 'strip' }, { ...stripPoint(hook), mag: L?.wire ?? 3 }); }
    return;
  }
  // Even braking that ends exactly at the stopping point.
  const room = STRIP.stop + AIR.rollout.recoil - from, a = (d.speed * d.speed) / (2 * Math.max(room, 0.5)), v = d.speed - a * DT;
  if (room > 0.4 && v > 0.8) { const to = from + (d.speed + v) * 0.5 * DT; putAlong(d, to, pulled(off, to, STRIP.stop)); d.speed = v; return; }
  putAlong(d, STRIP.stop + AIR.rollout.recoil, pulled(off, STRIP.stop, STRIP.stop)); d.speed = 0; const hard = L?.hard ?? false; d.leg = 2; d.phaseT = 0; d.pose.h = wrapTau(STRIP_ANGLE);
  const w = L?.wire ?? 3, side = Math.abs(off) > 1.2 ? `, ${off < 0 ? 'left' : 'right'} of centre` : '', why = L?.factors[0];
  emit(s, 'stopped', refOf(d), { x: d.pose.x, y: d.pose.y }); remember(s, d, `${['One', 'Two', 'Three', 'Four'][w - 1]} wire, ${Math.abs(off).toFixed(1)} m ${off < 0 ? 'left' : 'right'}${hard ? ', hard' : ''}`);
  call(s, d, hard ? 'warn' : 'good', hard ? `${d.tail} aboard, hard. Hull ${Math.round(d.hull * 100)} percent.${why ? ` ${why.text}.` : ''}` : `${d.tail} aboard, ${['one', 'two', 'three', 'four'][w - 1]} wire${side}.`, 'Deck');
  if (d.units > 1) call(s, d, 'info', `${d.units} units of ${d.tail} are in the net. ${netSeconds(d)} seconds to pick them out.`, 'Deck');
}
/** The wire pulls it back a little, then the deck crew has it. */
function settle(s: SimState, d: Drone): void {
  const R = AIR.rollout, off = d.landing?.offset ?? 0; d.phaseT += DT; const k = clamp(d.phaseT / R.recoilTime, 0, 1);
  if (d.place.kind === 'strip') putAlong(d, STRIP.stop + R.recoil * (1 - k * k * (3 - 2 * k)), pulled(off, STRIP.stop, STRIP.stop));
  if (d.phaseT < R.recoilTime + DT * 1.5 + netSeconds(d)) return;
  landedHot(s, d);
  d.phase = 'none'; d.leg = 0; d.phaseT = 0; d.mission = null; d.cleared = false; d.approach = null; d.wear = Math.min(1, d.wear + 0.01);
  if (d.place.kind === 'strip') clearFromStrip(s, d);
}
function slide(s: SimState, d: Drone, from: number, off: number): void {
  const spin = roll(s.seed, 'flight', d.id, d.sorties * 1000 + 900) - 0.5; d.phaseT += DT; d.pose.z = 0;
  const room = AIR.wreckStop - from, v = d.speed - ((d.speed * d.speed) / (2 * Math.max(room, 0.5))) * DT, still = room < 0.4 || v < 0.8;
  if (still) { d.speed = 0; d.phase = 'none'; d.leg = 0; d.phaseT = 0; return; }
  const to = from + (d.speed + v) * 0.5 * DT; putAlong(d, to, pulled(off, to, AIR.wreckStop) + spin * d.phaseT * 1.4); d.pose.h += spin * 1.5 * (d.speed / 40) * DT; d.speed = v;
}
