import { AIR, FLIGHT } from '../../data/flight.ts';
import { AIRFRAMES } from '../../data/airframes.ts';
import { PI, atan, bearing, cos, hypot, sin, wrapPi, wrapTau } from '../../core/math.ts';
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
  const out = d.approach?.out ?? 0;
  if (p.a > gate + 500 && Math.abs(p.l) < (p.a - gate) * 0.9 && !out) return { a: gate + 180, l: 0, straight: true };
  return { a: gate + 60 + out, l: (p.l > 0 ? 2 : -2) * r * 1.05, straight: false };
}

/** Already far enough out, and close enough to the line, to turn in from here without flying to the join point first. */
export function canTurnIn(s: SimState, d: Drone, j: { a: number; l: number; straight: boolean }): boolean {
  const p = toStrip(s, d.pose.x, d.pose.y); return !j.straight && p.a > j.a && Math.abs(p.l) < Math.abs(j.l) * 1.6;
}

/** It turns in this many metres before the point it aims for. */
const NEAR = 140;
/** Seconds for the last turn with this much of it still to go: at pattern speed first, braking to closing speed over the last radian. */
const turning = (left: number, r: number, v: number, c: number): number => (Math.max(0, left - 1) * r) / v + (Math.min(1, left) * r) / (0.5 * (v + c));
/**
 * Seconds from a place beside the line to the wires. `lean` is the heading measured from the way in
 * towards the line: half a turn is straight away from the ship, a quarter turn is square at the line.
 * Far from the line it turns square to it, crosses over and turns in. Close to it, it just turns in.
 */
function turnIn(a: number, off: number, lean: number, r: number, v: number, c: number): number {
  const first = Math.abs(lean - PI / 2), across = r * Math.abs(cos(lean)), over = off - r - across;
  if (over <= 0) return turning(Math.abs(lean), r, v, c) + Math.max(0, a - r * sin(Math.abs(lean))) / c;
  const outward = lean > PI / 2 ? r * (1 - sin(lean)) : -r * (1 - sin(lean));
  return (first * r + over) / v + turning(PI / 2, r, v, c) + Math.max(0, a + outward - r) / c;
}

/** The way to a point for something that has to turn towards it first, round its turning circle and then straight: metres, and the heading on getting there. */
function wayTo(d: Drone, at: Vec2, r: number): { far: number; h: number } {
  const far = hypot(at.x - d.pose.x, at.y - d.pose.y), off = wrapPi(bearing(d.pose.x, d.pose.y, at.x, at.y) - d.pose.h), side = off < 0 ? -1 : 1;
  const x = far * sin(Math.abs(off)) - r, y = far * cos(off), D = hypot(x, y), round = wrapTau(bearing(0, 0, x, y) + PI / 2);
  // Inside the circle, but it comes by close enough to count.
  if (D < r) return D > r - NEAR ? { far: r * round + NEAR, h: d.pose.h + side * round } : { far: far + PI * r, h: bearing(d.pose.x, d.pose.y, at.x, at.y) };
  const line = Math.sqrt(D * D - r * r), turn = wrapTau(round - atan(line / r));
  // Pointing straight at it already, rounding can make nothing look like a full circle.
  const arc = turn > PI * 2 - 0.02 ? 0 : turn; return { far: r * arc + line, h: d.pose.h + side * arc };
}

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
  const j = joinPoint(s, d);
  if (d.phase === 'marshal' && (d.leg === 2 || (d.leg === 1 && canTurnIn(s, d, j)))) {
    // In the turn on to the line, or free to begin it: the arc still to fly, then the run in.
    // The turn itself carries it towards the ship by the sine of what is left.
    const rel = wrapPi(d.pose.h - stripCourse(s)); return turnIn(p.a, Math.abs(p.l), p.l > 0 ? -rel : rel, turnRadius(d, v), v, c);
  }
  const { far, h } = wayTo(d, fromStrip(s, j.a, j.l), turnRadius(d, v));
  const cruise = far > 2500 ? (far - 2500) / f.cruise + 2500 / v : far / v;
  if (j.straight) return cruise + 3 + j.a / c;
  const rel = wrapPi(h - stripCourse(s));
  return Math.max(0, cruise - NEAR / v) + turnIn(j.a, Math.abs(j.l), j.l > 0 ? -rel : rel, turnRadius(d, v), v, c);
}

/**
 * Earliest moment this drone may touch, in seconds from now: the strip has to be clear again behind
 * everybody ahead of it in the line. One that has not left the stack yet is behind all of them.
 */
export function slotFor(s: SimState, d: Drone): number {
  const F = AIR.final, mine = d.approach?.turn ?? Infinity; let t = 0;
  for (const o of s.drones) {
    if (o.id === d.id || AIRFRAMES[o.type].vertical) continue;
    if (o.place.kind === 'strip') t = Math.max(t, Math.max(F.clearLeast, F.clear - (s.time - s.deck.strip.touchedAt)) + F.spacing - F.clear);
    else if (o.place.kind === 'air' && o.phase === 'bolter' && o.leg === 0) t = Math.max(t, F.claimBy);
    else if (o.place.kind === 'air' && (o.phase === 'final' || (o.approach && o.approach.turn < mine))) t = Math.max(t, secondsToTouch(s, o) + F.spacing);
  }
  return t;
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
    if (d.cleared && airborne(d)) t = Math.min(t, Math.max(0.5, secondsToTouch(s, d) - AIR.final.seconds));
  }
  return t;
}
