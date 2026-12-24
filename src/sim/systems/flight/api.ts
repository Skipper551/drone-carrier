/** What other systems, previews and bots may ask of the flight system. */
import { findDrone } from '../../core/state.ts';
import { reason } from '../../core/log.ts';
import { FLIGHT, type Limits } from '../../data/flight.ts';
import type { DroneTypeId, SimState } from '../../types.ts';
import type { Check } from '../../queries.ts';
import { checkLaunch, type From } from './launch.ts';

export type { Limits };
export { landCheck, launchCost } from './odds.ts';
export { minutesLeft, marginSeconds } from './energy.ts';
export { nextFinalIn, secondsToTouch } from './eta.ts';
export { linkRange } from './link.ts';
export { lose } from './losses.ts';
export { pickCatapult } from './orders.ts';

/** Needs and limits for an airframe, m/s and radians. */
export function launchLimits(type: DroneTypeId): Limits { return FLIGHT[type].launch; }
export function landLimits(type: DroneTypeId): Limits { return FLIGHT[type].land; }

/** `at` asks about another course and speed (radians, m/s) instead of now. Numbers in factors are in knots, degrees and percent, as in their text. */
export function launchCheck(s: SimState, drone: number, from: From, at?: { heading: number; speed: number }): Check {
  const d = findDrone(s, drone); if (!d) return { odds: { good: 0, bolter: 0, hard: 0, crash: 1 }, factors: [], blocked: [reason('noDrone', 'No such airframe')] };
  return checkLaunch(s, d, from, at);
}
