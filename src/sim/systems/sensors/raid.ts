/** Hostile aircraft on their way to the ship, from the picture alone. */
import { hypot } from '../../core/math.ts';
import type { Contact, SimState } from '../../types.ts';

/** `t`: seconds until it is here if it goes on like this. */
export interface Inbound { c: Contact; t: number }
const FLYING = 28000, STALE = 60;
/** Everything in the air that we take for hostile and that comes nearer, soonest first. A contact marked friendly or neutral by the player does not count. */
export function inbound(s: SimState): Inbound[] {
  const out: Inbound[] = [];
  for (const c of s.contacts) {
    if (c.domain !== 'air' && c.domain !== 'missile') continue; if ((c.playerId ?? c.guess) !== 'hostile' || s.time - c.seenAt > STALE) continue;
    const dx = s.ship.x - c.x, dy = s.ship.y - c.y, r = hypot(dx, dy), v = (c.vx * dx + c.vy * dy) / Math.max(1, r); if (r > FLYING || (v < 8 && r > 3000)) continue; out.push({ c, t: r / Math.max(8, v) });
  }
  return out.sort((a, b) => a.t - b.t || a.c.id - b.c.id);
}
