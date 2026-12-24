import { AIR, FLIGHT, ODDS } from '../../data/flight.ts';
import { DECK } from '../../data/layout.ts';
import { bump, emit } from '../../core/log.ts';
import { approachAngle, clamp, hypot, lerp } from '../../core/math.ts';
import { roll } from '../../core/rng.ts';
import { DT, spotDef } from '../../core/state.ts';
import type { Drone, SimState, Vec2 } from '../../types.ts';
import { reserveRecovery, setPlace, toShipFrame, toWorldFrame } from '../deck/api.ts';
import { flyTo } from './guidance.ts';
import { shipPoint, shipVelocity } from './geometry.ts';
import { crashOnDeck } from './losses.ts';
import { begin } from './missions.ts';
import { inDownwash, landCheck, padTrouble } from './odds.ts';
import { call, refOf, remember } from './radio.ts';

const P = AIR.pad;
/** Aim height of the hover above the sea. */
const HOVER = DECK.height + P.hoverZ;

/** The lifter's rotors push loose airframes near the pad about. */
function downwash(s: SimState, d: Drone): void {
  s.deck.hazards.push({ id: s.nextId++, kind: 'downwash', level: 0, x: P.x, y: P.y, r: P.r, until: s.time + P.hover + 2, ref: refOf(d) }); s.deck.rev++;
  for (const o of inDownwash(s)) {
    o.hull = Math.max(0.05, o.hull - P.nudge); remember(s, o, `Shoved by the downwash of ${d.tail}`);
    call(s, o, 'warn', `Downwash shoved ${o.tail} on ${o.place.kind === 'spot' ? spotDef(o.place.spot).name : 'deck'}. Hull ${Math.round(o.hull * 100)} percent. Lash it next time.`, 'Deck');
  }
}

/** Off the pad: phase 'hover', leg 0. */
export function hoverAway(s: SimState, d: Drone): void {
  toWorldFrame(s, d); setPlace(s, d, { kind: 'air' }); d.phase = 'hover'; d.leg = 0; d.phaseT = 0; d.speed = 0; downwash(s, d);
  emit(s, 'airborne', refOf(d), { x: d.pose.x, y: d.pose.y, z: d.pose.z, frame: 'world' }); call(s, d, 'info', `${d.tail} lifting off.`, 'Deck');
}

/**
 * Hold a point fixed in the ship's frame while she moves underneath. Closes in no faster than it can
 * brake, and changes velocity no faster than rotors allow. Returns the distance left.
 */
function keepOver(s: SimState, d: Drone, x: number, y: number, vel: Vec2): number {
  const to = shipPoint(s, x, y), v = shipVelocity(s), dx = to.x - d.pose.x, dy = to.y - d.pose.y, far = hypot(dx, dy);
  const pull = Math.min(far * 0.8, Math.sqrt(2 * P.brake * far), FLIGHT[d.type].cruise), k = far > 1e-6 ? pull / far : 0;
  const ax = v.x + dx * k - vel.x, ay = v.y + dy * k - vel.y, a = hypot(ax, ay), lim = a > P.push * DT ? (P.push * DT) / a : 1;
  const vx = vel.x + ax * lim, vy = vel.y + ay * lim; d.pose.x += vx * DT; d.pose.y += vy * DT; d.speed = hypot(vx, vy); return far;
}

export function stepHover(s: SimState, d: Drone, vel: Vec2): void {
  d.phaseT += DT;
  if (d.leg === 0) {
    // Straight up over the moving pad, then away.
    keepOver(s, d, P.x, P.y, vel); d.pose.h = approachAngle(d.pose.h, s.ship.heading, 0.3 * DT);
    const k = clamp(d.phaseT / P.hover, 0, 1); d.pose.z = Math.max(d.pose.z, DECK.height + P.hoverZ * k * k * (3 - 2 * k));
    if (k >= 1) begin(s, d, d.mission, null);
    return;
  }
  // Coming down. phaseT runs, height follows it, so ten seconds is ten seconds.
  keepOver(s, d, P.x, P.y, vel); d.pose.h = approachAngle(d.pose.h, s.ship.heading, 0.5 * DT);
  const k = clamp(d.phaseT / P.hover, 0, 1); d.pose.z = lerp(HOVER, DECK.height, k * k * (3 - 2 * k) * 0.35 + k * 0.65);
  const check = landCheck(s, d.id); d.landing = { odds: check.odds, factors: check.factors, wire: 0, offset: 0, hard: false };
  if (check.blocked.length && d.phaseT < P.hover - AIR.final.lastCall) { goRoundPad(s, d, check.blocked[0]!.text); return; }
  if (k < 1) return;
  touchPad(s, d);
}

function touchPad(s: SimState, d: Drone): void {
  const r = roll(s.seed, 'flight', d.id, d.sorties * 1000 + 500 + d.bolters), o = d.landing!.odds, why = d.landing!.factors[0];
  toShipFrame(s, d); d.pose.x = P.x; d.pose.y = P.y; d.pose.z = 0; d.pose.h = 0; d.speed = 0;
  emit(s, 'touch', refOf(d), { x: P.x, y: P.y });
  if (r < o.crash) { crashOnDeck(s, d, `${d.tail} came down hard and broke up on the pad.${why ? ` ${why.text}.` : ''}`, 'pad'); return; }
  setPlace(s, d, { kind: 'spot', spot: 'PAD' });
  const hard = r < o.crash + o.hard; if (hard) { d.landing!.hard = true; d.hull = Math.max(0.05, d.hull - lerp(ODDS.hardDamage[0], ODDS.hardDamage[1], roll(s.seed, 'flight', d.id, d.sorties * 1000 + 700))); emit(s, 'hardLanding', refOf(d), { x: P.x, y: P.y }); }
  emit(s, 'stopped', refOf(d), { x: P.x, y: P.y }); bump(s, 'landings');
  call(s, d, hard ? 'warn' : 'good', hard ? `${d.tail} on the pad, heavy. Hull ${Math.round(d.hull * 100)} percent.${why ? ` ${why.text}.` : ''}` : `${d.tail} on the pad.`, 'Deck'); remember(s, d, hard ? 'Heavy landing on the pad' : 'Landed on the pad');
  // One more still step so that views do not keep sliding it in.
  d.phase = 'rollout'; d.leg = 2; d.phaseT = 0; d.mission = null; d.cleared = false; d.approach = null; d.waypoint = null; d.recoverTo = null;
}

/** Cleared lifter: round to the gate off the starboard bow, over to the pad, down. Phases 'marshal' leg 1, 'final', 'hover' leg 1. */
export function stepPadApproach(s: SimState, d: Drone, vel: Vec2): void {
  const f = FLIGHT[d.type]; d.phaseT += DT;
  if (d.phase === 'marshal') {
    const g = shipPoint(s, P.gate.x, P.gate.y), far = flyTo(d, g, f.cruise, DECK.height + P.gateZ); d.waypoint = g;
    if (far > 130) return;
    const taken = padTrouble(s, d)[0], hold = taken ?? reasonOf(reserveRecovery(s, d));
    // A tow is past in seconds. Wait at the gate for it.
    if (taken?.code === 'padTraffic') return;
    if (hold) { goRoundPad(s, d, hold.text); return; }
    d.phase = 'final'; d.leg = 0; d.phaseT = 0; const i = s.deck.stack.indexOf(d.id); if (i >= 0) s.deck.stack.splice(i, 1);
    emit(s, 'ball', refOf(d), { x: d.pose.x, y: d.pose.y, z: d.pose.z, frame: 'world' }); call(s, d, 'info', `${d.tail} coming to the pad.`); return;
  }
  d.waypoint = null; const far = keepOver(s, d, P.x, P.y, vel);
  d.pose.z += clamp((HOVER - d.pose.z) * 0.5, -6, 6) * DT; d.pose.h = approachAngle(d.pose.h, s.ship.heading, 0.35 * DT);
  const check = landCheck(s, d.id); d.landing = { odds: check.odds, factors: check.factors, wire: 0, offset: 0, hard: false };
  if (check.blocked.length) { goRoundPad(s, d, check.blocked[0]!.text); return; }
  if (d.phaseT > P.patience) { goRoundPad(s, d, 'The ship is turning under it'); return; }
  if (far < 0.8 && Math.abs(d.pose.z - HOVER) < 1.5) { d.phase = 'hover'; d.leg = 1; d.phaseT = P.hover * 0.02; downwash(s, d); }
}
const reasonOf = (r: ReturnType<typeof reserveRecovery>): { code: string; text: string } | null => ('spot' in r || r.code === 'unbuilt' ? null : r);

export function goRoundPad(s: SimState, d: Drone, why: string): void {
  d.phase = 'return'; d.leg = 0; d.phaseT = 0; d.cleared = false; d.approach = null; d.waypoint = null; d.landing = null; d.recoverTo = null; if (!s.deck.stack.includes(d.id)) s.deck.stack.unshift(d.id);
  emit(s, 'waveOff', refOf(d), { x: d.pose.x, y: d.pose.y, z: d.pose.z, frame: 'world' }); call(s, d, 'warn', `${d.tail} waved off. ${why}.`, 'Deck');
}
