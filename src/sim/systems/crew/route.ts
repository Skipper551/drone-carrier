/** Ways through the ship for people. Sealed doors are walls. Burning, smoky and flooded rooms are worth a detour. */
import { hypot } from '../../core/math.ts';
import { compDef } from '../../core/state.ts';
import { WALK } from '../../data/crew.ts';
import { DOORS, type DoorDef } from '../../data/layout.ts';
import type { SimState, Vec2 } from '../../types.ts';
import { roomIndex } from '../damage/rooms.ts';

const N = DOORS.length, OF: Record<string, number[]> = {};
DOORS.forEach((d, i) => { (OF[d.a] ??= []).push(i); (OF[d.b] ??= []).push(i); });
export const doorsOf = (comp: string): DoorDef[] => (OF[comp] ?? []).map((i) => DOORS[i]!);
export const doorBetween = (a: string, b: string): DoorDef | null => { for (const i of OF[a] ?? []) { const d = DOORS[i]!; if (d.a === b || d.b === b) return d; } return null; };
export const isRealDoor = (id: string): boolean => !(id === 'FD1-FD2' || id === 'FD2-FD3');

export interface Way {
  /** Rooms to walk through after the first, ending at the goal. */
  rooms: string[]; seconds: number;
  /** Seconds until they are through the first door, and until they stand inside the last room. */
  first: number; inside: number;
  /** Sealed doors on the way, only when looking with `seals: false`. */
  sealed: string[];
  /** The worst room on the way, the goal not counted. */
  worst: { comp: string; fire: number } | null;
}

const cost = new Float64Array(N), via = new Int16Array(N), room = new Array<string>(N), done = new Uint8Array(N);
/** Seconds lost to what is in a room. */
function avoid(s: SimState, id: string): number { const c = s.comps[roomIndex[id]!]!; return c.fire * WALK.avoidFire + c.smoke * WALK.avoidSmoke + c.water * WALK.avoidWater; }

/** Quickest sensible way, or null when every way is sealed. `seals: false` looks through sealed doors, to name the one that is in the way. */
export function findWay(s: SimState, from: string, at: Vec2, to: string, opts: { pace?: number; seals?: boolean } = {}): Way | null {
  const pace = opts.pace ?? WALK.run, seals = opts.seals ?? true;
  if (from === to) return { rooms: [], seconds: 0, first: 0, inside: 0, sealed: [], worst: null };
  cost.fill(Infinity); done.fill(0); via.fill(-1);
  const enter = (i: number, base: number, prev: number, inRoom: string): void => {
    const d = DOORS[i]!, st = s.doors[i]!.state; if (st === 'sealed' && seals) return;
    const next = d.a === inRoom ? d.b : d.a, c = base + (d.ladder ? WALK.ladder : 0) + (st === 'open' ? 0 : WALK.shut) + (st === 'sealed' ? 1000 : 0) + (next === to ? 0 : avoid(s, next));
    if (c < cost[i]!) { cost[i] = c; via[i] = prev; room[i] = next; }
  };
  for (const i of OF[from]!) enter(i, hypot(DOORS[i]!.x - at.x, DOORS[i]!.y - at.y) / pace, -1, from);
  for (;;) {
    let i = -1; for (let k = 0; k < N; k++) if (!done[k] && cost[k]! < Infinity && (i < 0 || cost[k]! < cost[i]!)) i = k;
    if (i < 0) return null;
    done[i] = 1;
    if (room[i] === to) {
      const rooms: string[] = [], sealed: string[] = []; let k = i, worst: Way['worst'] = null;
      while (k >= 0) { rooms.unshift(room[k]!); if (s.doors[k]!.state === 'sealed') sealed.unshift(DOORS[k]!.id); k = via[k]!; }
      let seconds = 0, first = 0, p = at, here = from;
      for (const r of rooms) { const d = doorBetween(here, r)!; seconds += hypot(d.x - p.x, d.y - p.y) / pace + (d.ladder ? WALK.ladder : 0) + (s.doors[roomDoor[d.id]!]!.state === 'open' ? 0 : WALK.shut); first ||= seconds; p = d; here = r; const f = s.comps[roomIndex[r]!]!.fire; if (r !== to && f > (worst?.fire ?? 0)) worst = { comp: r, fire: f }; }
      const inside = seconds, c = compDef(to); seconds += Math.min(12, hypot((c.x0 + c.x1) / 2 - p.x, (c.y0 + c.y1) / 2 - p.y) / pace);
      return { rooms, seconds, first, inside, sealed, worst };
    }
    const here = room[i]!; for (const j of OF[here]!) if (!done[j]) enter(j, cost[i]! + hypot(DOORS[j]!.x - DOORS[i]!.x, DOORS[j]!.y - DOORS[i]!.y) / pace, i, here);
  }
}
const roomDoor: Record<string, number> = {}; DOORS.forEach((d, i) => { roomDoor[d.id] = i; });
export const doorIndex = roomDoor;

/** Rooms that can be reached from here without passing a sealed door. `as` tries a door in another state first. */
export function region(s: SimState, from: string, as: { door: string; sealed: boolean } | null = null): Record<string, boolean> {
  const seen: Record<string, boolean> = { [from]: true }, todo = [from];
  while (todo.length) { const r = todo.pop()!; for (const i of OF[r]!) { const d = DOORS[i]!, shut = as && as.door === d.id ? as.sealed : s.doors[i]!.state === 'sealed'; if (shut) continue; const n = d.a === r ? d.b : d.a; if (!seen[n]) { seen[n] = true; todo.push(n); } } }
  return seen;
}
/** Whoever is in a region with a piece of open deck in it can get out. */
export const hasSky = (r: Record<string, boolean>): boolean => !!(r['FD1'] || r['FD2'] || r['FD3']);
