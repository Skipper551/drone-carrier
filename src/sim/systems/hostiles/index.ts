import type { Handlers } from '../../core/orders.ts';
import { hypot } from '../../core/math.ts';
import { ACTORS, MOVES } from '../../data/actors.ts';
import type { Actor, SimState } from '../../types.ts';
import { terminal, think } from './brains.ts';
import { moveActor } from './move.ts';

/** Other vessels and aircraft: truth. Decisions are staggered, movement happens every step. */
export function hostilesSystem(s: SimState): void {
  let gone = false;
  for (const a of s.actors) {
    if (!a.dead) { if ((s.tick + a.id) % MOVES.think === 0) think(s, a); terminal(s, a); }
    moveActor(s, a); if (over(s, a)) { a.stores.gone = 1; gone = true; }
  }
  if (gone) s.actors = s.actors.filter((a) => a.stores.gone !== 1);
}
/** Out of the story: sunk, fallen, crashed into something, or far away and not coming back. */
function over(s: SimState, a: Actor): boolean {
  if (a.stores.gone === 1) return true; const air = ACTORS[a.kind].domain === 'air';
  if (a.dead) return a.stores.struck ? a.t > MOVES.struck : a.t > (air ? MOVES.fall : MOVES.sink) || (air && a.pose.z <= 0);
  return (a.orders.kind === 'leave' || a.kind === 'airliner') && hypot(a.pose.x - s.ship.x, a.pose.y - s.ship.y) > MOVES.gone;
}

export const hostilesOrders: Handlers = {};
