import { DT, keepPrev } from '../../core/state.ts';
import { approach, approachAngle, bearing, clamp, cos, dirWorld, HALF_PI, hypot, sin, wrapTau } from '../../core/math.ts';
import { ACTORS, MOVES } from '../../data/actors.ts';
import type { Actor, SimState } from '../../types.ts';

/**
 * How things move. Decisions (`steer`, `orbit`) write a wanted heading, speed and height into
 * actor.stores (hd, sp, zt). `moveActor` turns and accelerates towards them every step.
 */
export function steer(a: Actor, x: number, y: number, speed: number): number {
  a.stores.hd = bearing(a.pose.x, a.pose.y, x, y); a.stores.sp = speed;
  return hypot(x - a.pose.x, y - a.pose.y);
}
export function steerAway(a: Actor, x: number, y: number, speed: number): number {
  a.stores.hd = bearing(x, y, a.pose.x, a.pose.y); a.stores.sp = speed;
  return hypot(x - a.pose.x, y - a.pose.y);
}
/** Close in on a circle and then stay on it. Odd and even ids go round in opposite directions. */
export function orbit(a: Actor, x: number, y: number, r: number, speed: number): number {
  const d = hypot(x - a.pose.x, y - a.pose.y), side = a.id % 2 === 0 ? 1 : -1;
  a.stores.hd = wrapTau(bearing(a.pose.x, a.pose.y, x, y) + side * HALF_PI * (1 - clamp((d - r) / (0.5 * r), -1, 1))); a.stores.sp = speed;
  return d;
}

export function moveActor(s: SimState, a: Actor): void {
  const p = a.pose, def = ACTORS[a.kind]; keepPrev(p); a.t = Math.round((a.t + DT) * 10) / 10;
  if (a.dead && !a.stores.struck) {
    // Falling from the sky or going down by the stern, for whoever is watching through the glass.
    if (def.domain === 'air') { p.z = Math.max(0, p.z - Math.min(60, 9.8 * a.t) * DT); a.speed = approach(a.speed, 20, 6 * DT); }
    else { p.z -= 0.35 * DT; a.speed = approach(a.speed, 0, 0.4 * DT); }
  } else if (!a.dead) {
    p.h = approachAngle(p.h, a.stores.hd!, def.turn * DT);
    a.speed = approach(a.speed, a.stores.sp!, def.accel * DT);
    const dz = a.stores.zt! - p.z;
    if (dz !== 0) p.z += clamp(dz, -(a.stores.sink ?? (def.domain === 'air' ? 14 : 0.8)) * DT, (def.domain === 'air' ? 12 : 0.8) * DT);
  }
  if (a.speed > 0) { p.x += sin(p.h) * a.speed * DT; p.y += cos(p.h) * a.speed * DT; }
  if (a.orders.kind === 'drift' && !a.dead) { const w = dirWorld(s.env.windFrom), k = -s.env.windSpeed * MOVES.leeway * DT; p.x += w.x * k; p.y += w.y * k; }
}
