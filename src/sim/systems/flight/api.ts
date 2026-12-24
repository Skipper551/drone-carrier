import type { Drone, DroneTypeId, SimState } from '../../types.ts';
import type { Check } from '../../queries.ts';

const FINE: Check = { odds: { good: 1, bolter: 0, hard: 0, crash: 0 }, factors: [], blocked: [] };

/** Needs and limits for an airframe, m/s and radians. */
export interface Limits { head: number; cross: number; pitch: number }
export function launchLimits(_type: DroneTypeId): Limits { return { head: 8, cross: 5, pitch: 0.035 }; }
export function landLimits(_type: DroneTypeId): Limits { return { head: 8, cross: 5, pitch: 0.035 }; }

/** `at` asks about another course and speed instead of now. */
export function launchCheck(_s: SimState, _drone: number, _from: 'C1' | 'C2' | 'PAD', _at?: { heading: number; speed: number }): Check { return FINE; }
export function landCheck(_s: SimState, _drone: number, _at?: { heading: number; speed: number }): Check { return FINE; }

/** Minutes of battery left at the present rate of use. */
export function minutesLeft(_s: SimState, d: Drone): number { return d.battery * 10; }
/** Seconds of flying to spare after getting home and landing. Negative means it will not make it. */
export function marginSeconds(_s: SimState, d: Drone): number { return d.battery * 600; }
