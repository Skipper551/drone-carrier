import { FLIGHT } from '../../data/flight.ts';
import { TAU, approach, approachAngle, atan, bearing, clamp, cos, hypot, sin, wrapPi, wrapTau } from '../../core/math.ts';
import { DT } from '../../core/state.ts';
import type { Drone, Vec2 } from '../../types.ts';

const STILL: Vec2 = { x: 0, y: 0 };

/** Turning circle at a speed. */
export function turnRadius(d: Drone, speed: number): number { return (speed * speed) / FLIGHT[d.type].turn; }

/** Turn towards a compass course within what the airframe can do, change speed and height, and move. */
export function fly(d: Drone, course: number, speed: number, z: number, over: Vec2 = STILL, climbScale = 1): void {
  const f = FLIGHT[d.type], p = d.pose;
  d.speed = approach(d.speed, speed, f.accel * DT);
  p.h = approachAngle(p.h, course, (f.turn / Math.max(d.speed, 20)) * DT);
  p.x += (sin(p.h) * d.speed + over.x) * DT; p.y += (cos(p.h) * d.speed + over.y) * DT;
  const climb = f.climb * climbScale; p.z += clamp((z - p.z) * 0.4, -climb, climb) * DT;
}
export function flyTo(d: Drone, to: Vec2, speed: number, z: number): number {
  fly(d, bearing(d.pose.x, d.pose.y, to.x, to.y), speed, z); return hypot(to.x - d.pose.x, to.y - d.pose.y);
}
/** Circle clockwise round a point that may itself be moving. Joins from any direction without a kink. */
export function orbit(d: Drone, c: Vec2, r: number, speed: number, z: number, over: Vec2 = STILL): void {
  const dx = d.pose.x - c.x, dy = d.pose.y - c.y, dist = hypot(dx, dy), out = bearing(0, 0, dx, dy);
  // Far out: straight at the circle's edge. On it: along the tangent.
  const lean = atan((dist - r) / (0.45 * r)) * (dist > r ? 1 : 0.9);
  fly(d, wrapTau(out + TAU / 4 + lean), speed, z, over);
}
/** How far round the circle a point is, compass angle from the centre. */
export function angleOn(c: Vec2, p: Vec2): number { return bearing(c.x, c.y, p.x, p.y); }
export { wrapPi };
