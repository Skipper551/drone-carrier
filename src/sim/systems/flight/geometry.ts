import { STRIP } from '../../data/layout.ts';
import { AIR, FLIGHT } from '../../data/flight.ts';
import { clamp, dirWorld, hypot, shipToWorld, worldToShip } from '../../core/math.ts';
import type { Drone, SimState, Vec2 } from '../../types.ts';
import { stripPoint } from '../deck/api.ts';
import { STRIP_ANGLE, STRIP_LENGTH, STRIP_X, STRIP_Y, steadyWind } from '../ship/api.ts';

const AIM = stripPoint(STRIP.touchdown);

/** Position against the strip: metres still to fly to the aiming point, and metres to starboard of the centre line. */
export interface StripPos { a: number; l: number }
export function toStrip(s: SimState, x: number, y: number): StripPos {
  const S = s.ship, p = worldToShip(x, y, S.x, S.y, S.heading), dx = p.x - AIM.x, dy = p.y - AIM.y;
  return { a: -(dx * STRIP_X + dy * STRIP_Y), l: -dx * STRIP_Y + dy * STRIP_X };
}
export function fromStrip(s: SimState, a: number, l: number): Vec2 { const p = stripPoint(STRIP.touchdown - a, l); return shipPoint(s, p.x, p.y); }
export function shipPoint(s: SimState, x: number, y: number): Vec2 { return shipToWorld(x, y, s.ship.x, s.ship.y, s.ship.heading); }
export function shipVelocity(s: SimState): Vec2 { const d = dirWorld(s.ship.heading); return { x: d.x * s.ship.speed, y: d.y * s.ship.speed }; }
/** Compass direction of the strip now. */
export function stripCourse(s: SimState): number { return s.ship.heading + STRIP_ANGLE; }
/** How far behind the aiming point the angled end lies. */
export const STRIP_END = -(STRIP_LENGTH - STRIP.touchdown);

/** Speed over the strip on final: airspeed less headwind. This is why wind down the strip matters. */
export function closure(s: SimState, d: Drone): number { return clamp(FLIGHT[d.type].approach - steadyWind(s, s.ship.heading, s.ship.speed).strip.head, AIR.final.slowest, AIR.final.fastest); }
export function gateDistance(s: SimState, d: Drone): number { return closure(s, d) * AIR.final.seconds; }
export function toShip(s: SimState, d: Drone): number { return hypot(d.pose.x - s.ship.x, d.pose.y - s.ship.y); }
