import { AIR, FLIGHT } from '../../data/flight.ts';
import { airborne } from '../../core/state.ts';
import type { Drone, SimState } from '../../types.ts';
import { secondsToTouch } from './eta.ts';

/** Battery use against cruise for what the drone is doing now. */
export function drainFactor(d: Drone): number {
  const k = AIR.drain;
  switch (d.phase) {
    case 'launch': return d.place.kind === 'air' ? k.climb : 0;
    case 'station': return d.type === 'lifter' && (d.mission?.kind === 'rescue' || d.mission?.kind === 'deliver') ? k.hover : k.station;
    case 'transit': return d.mission?.kind === 'intercept' || d.mission?.kind === 'attack' ? k.dash : k.cruise;
    case 'marshal': return d.leg === 0 ? k.marshal : k.cruise;
    case 'hover': return k.hover;
    case 'final': case 'bolter': case 'waveOff': return k.final;
    default: return k.cruise;
  }
}
/** Battery share per second at a use factor. Worn and holed airframes drink more. */
export function drainRate(d: Drone, factor: number): number { return (factor * (1 + 0.25 * d.wear + 0.25 * (1 - d.hull))) / FLIGHT[d.type].endurance; }
/** Seconds of battery left at a use factor. */
export function secondsLeft(d: Drone, factor: number): number { return d.battery / drainRate(d, Math.max(factor, 0.1)); }

/** Minutes of battery left at the present rate of use. For a parked drone: at cruise. */
export function minutesLeft(_s: SimState, d: Drone): number { return secondsLeft(d, drainFactor(d) || AIR.drain.cruise) / 60; }
/** Seconds of flying to spare after getting home and landing. Negative means it will not make it. */
export function marginSeconds(s: SimState, d: Drone): number {
  if (!airborne(d)) return secondsLeft(d, AIR.drain.cruise);
  return secondsLeft(d, AIR.drain.cruise) - secondsToTouch(s, d);
}
