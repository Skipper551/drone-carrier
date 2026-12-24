import { AIR, FLIGHT } from '../../data/flight.ts';
import { AIRFRAMES } from '../../data/airframes.ts';
import { PI, bearing, hypot, wrapPi } from '../../core/math.ts';
import { airborne } from '../../core/state.ts';
import type { Drone, SimState, Vec2 } from '../../types.ts';
import { closure, gateDistance, shipPoint, stripCourse, toStrip, fromStrip } from './geometry.ts';
import { turnRadius } from './guidance.ts';

/** Speed used while flying round to the gate. */
export function patternSpeed(d: Drone): number { return Math.min(FLIGHT[d.type].cruise, 82); }

/**
 * Where to fly to line up. Coming from behind: straight at the extended centre line. From abeam or
 * ahead: past the gate on this side, then half a circle on to the line.
 */
export function joinPoint(s: SimState, d: Drone): { a: number; l: number; straight: boolean } {
  const p = toStrip(s, d.pose.x, d.pose.y), gate = gateDistance(s, d), r = turnRadius(d, patternSpeed(d));
  if (p.a > gate + 500 && Math.abs(p.l) < (p.a - gate) * 0.9) return { a: gate + 180, l: 0, straight: true };
  return { a: gate + 60, l: (p.l > 0 ? 2 : -2) * r * 1.05, straight: false };
}

/** Mean speed round the last turn, where it brakes from pattern speed to closing speed. */
const slowing = (v: number, c: number): number => 0.5 * (v + c);

/** Best estimate of the seconds until this drone touches the deck if cleared now. */
export function secondsToTouch(s: SimState, d: Drone): number {
  if (!airborne(d)) return 0;
  const f = FLIGHT[d.type], v = patternSpeed(d);
  if (AIRFRAMES[d.type].vertical) {
    if (d.phase === 'hover' && d.leg === 1) return Math.max(0, d.pose.z - 16) / (AIR.pad.hoverZ / AIR.pad.hover);
    const g = shipPoint(s, AIR.pad.gate.x, AIR.pad.gate.y); if (d.phase === 'final') return AIR.pad.run + AIR.pad.hover;
    return hypot(g.x - d.pose.x, g.y - d.pose.y) / Math.max(20, f.cruise - s.ship.speed) + 3 + AIR.pad.run + AIR.pad.hover;
  }
  const p = toStrip(s, d.pose.x, d.pose.y), c = closure(s, d);
  if (d.phase === 'final' || (d.phase === 'marshal' && d.leg === 3)) return Math.max(0, p.a) / c;
  if (d.phase === 'marshal' && d.leg === 2) {
    // In the turn on to the line: the arc still to fly, then the run in.
    const arc = Math.abs(wrapPi(stripCourse(s) - d.pose.h)) * turnRadius(d, v); return arc / slowing(v, c) + Math.max(0, p.a) / c;
  }
  const j = joinPoint(s, d), at = fromStrip(s, j.a, j.l), far = hypot(at.x - d.pose.x, at.y - d.pose.y);
  const cruise = far > 2500 ? (far - 2500) / f.cruise + 2500 / v : far / v;
  // Turning towards the join point costs time as well when pointing the wrong way.
  const swing = Math.abs(wrapPi(bearing(d.pose.x, d.pose.y, at.x, at.y) - d.pose.h)) * turnRadius(d, v) / v * 0.3;
  return cruise + swing + (j.straight ? 3 : (PI * turnRadius(d, v)) / slowing(v, c)) + j.a / c;
}

/** Distance and time home from anywhere, for judging how far a drone may go. */
export function secondsHomeFrom(s: SimState, d: Drone, at: Vec2): number {
  return Math.max(0, hypot(at.x - s.ship.x, at.y - s.ship.y) - 1500) / FLIGHT[d.type].cruise + (AIRFRAMES[d.type].vertical ? AIR.final.fromStackVertical : AIR.final.fromStack);
}

/**
 * Seconds until the next drone will be on final and the strip must be its own. 0 while one is on
 * it, Infinity when nobody is cleared.
 */
export function nextFinalIn(s: SimState): number {
  let t = Infinity;
  for (const d of s.drones) {
    if (AIRFRAMES[d.type].vertical) continue;
    if (d.phase === 'final' || d.phase === 'bolter' || d.phase === 'waveOff' || d.phase === 'rollout') return 0;
    if (d.cleared && airborne(d)) t = Math.min(t, Math.max(0, secondsToTouch(s, d) - AIR.final.seconds));
  }
  return t;
}
