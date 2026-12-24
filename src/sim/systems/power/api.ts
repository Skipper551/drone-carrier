import type { BusId, SimState } from '../../types.ts';

/** Top speed in m/s for a number of propulsion notches. */
export function maxSpeedFor(_s: SimState, notches: number): number { return notches * 1.9; }
export function notchesForSpeed(_s: SimState, speed: number): number { return Math.ceil(speed / 1.9); }
/** What each bus would really get if these notches were asked for. */
export function powerAfter(s: SimState, want: Partial<Record<BusId, number>>): Record<BusId, number> { return { ...s.power.want, ...want }; }
