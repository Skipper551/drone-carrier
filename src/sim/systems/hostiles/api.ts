import { pose } from '../../core/state.ts';
import type { Actor, ActorKind, SimState } from '../../types.ts';

export interface SpawnSpec { kind: ActorKind; side: Actor['side']; name?: string; x: number; y: number; z?: number; heading: number; speed: number; orders?: Actor['orders'] }
/** Put a vessel or aircraft into the world. */
export function spawnActor(s: SimState, a: SpawnSpec): Actor {
  const x: Actor = { id: s.nextId++, kind: a.kind, side: a.side, name: a.name ?? a.kind, pose: pose(a.x, a.y, a.z ?? 0, a.heading), speed: a.speed, hull: 1, orders: a.orders ?? { kind: 'course', x: a.x, y: a.y, target: null }, stores: {}, t: 0, dead: false };
  s.actors.push(x); return x;
}
