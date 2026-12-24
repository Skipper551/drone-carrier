import { AIRFRAMES, type Airframe } from '../data/airframes.ts';
import { COMPS, DOORS, LIFTS, MOUNTS, SPOTS, type CompDef, type DoorDef, type MountDef, type SpotDef } from '../data/layout.ts';
import type { Drone, DroneTypeId, LiftId, Pose, SimState, SpotId, SystemId } from '../types.ts';

export const DT = 0.1;

const byId = <T extends { id: string }>(xs: readonly T[]): Record<string, T> => { const o: Record<string, T> = {}; for (const x of xs) o[x.id] = x; return o; };
const SPOT_BY: Record<string, SpotDef> = byId(SPOTS), COMP_BY: Record<string, CompDef> = byId(COMPS), DOOR_BY: Record<string, DoorDef> = byId(DOORS), MOUNT_BY: Record<string, MountDef> = byId(MOUNTS);

export const spotDef = (id: SpotId): SpotDef => { const s = SPOT_BY[id]; if (!s) throw new Error(`No spot ${id}`); return s; };
export const hasSpot = (id: string): boolean => id in SPOT_BY;
export const compDef = (id: string): CompDef => { const c = COMP_BY[id]; if (!c) throw new Error(`No compartment ${id}`); return c; };
export const doorDef = (id: string): DoorDef => { const d = DOOR_BY[id]; if (!d) throw new Error(`No door ${id}`); return d; };
export const mountDef = (id: string): MountDef => { const m = MOUNT_BY[id]; if (!m) throw new Error(`No mount ${id}`); return m; };
export const isLift = (id: string): id is LiftId => id in LIFTS;

export function findDrone(s: SimState, id: number): Drone | null { for (const d of s.drones) if (d.id === id) return d; return null; }
export function getDrone(s: SimState, id: number): Drone { const d = findDrone(s, id); if (!d) throw new Error(`No drone ${id}`); return d; }
export function frameOf(d: Drone | DroneTypeId): Airframe { return AIRFRAMES[typeof d === 'string' ? d : d.type]; }
export function onBoard(d: Drone): boolean { return d.place.kind !== 'air' && d.place.kind !== 'gone'; }
export function airborne(d: Drone): boolean { return d.place.kind === 'air'; }

export function pose(x: number, y: number, z = 0, h = 0): Pose { return { x, y, z, h, px: x, py: y, pz: z, ph: h }; }
/** Call once per step before moving something. */
export function keepPrev(p: Pose): void { p.px = p.x; p.py = p.y; p.pz = p.z; p.ph = p.h; }

/** Compartment containing a point on a level, or null. */
export function compAt(level: 0 | 1 | 2, x: number, y: number): CompDef | null {
  for (const c of COMPS) if (c.level === level && x >= c.x0 && x < c.x1 && y >= c.y0 && y < c.y1) return c;
  return null;
}

/** Mean health of the compartments that house a system, 0..1. */
export function systemHealth(s: SimState, id: SystemId): number {
  let sum = 0, n = 0;
  for (const c of s.comps) if (COMP_BY[c.id]?.system === id) { sum += c.health; n++; }
  return n ? sum / n : 1;
}
