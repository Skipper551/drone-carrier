import { KN } from '../core/math.ts';
import type { BusId } from '../types.ts';

export const BUSES: BusId[] = ['propulsion', 'catapults', 'charging', 'sensors', 'weapons', 'life'];
/** The lines the player can use. There is nothing mounted on the hull for now, so the weapons line stays in the model but off the table. */
export const LINES: BusId[] = BUSES.filter((b) => b !== 'weapons');
export const BUS_NAME: Record<BusId, string> = { propulsion: 'propulsion', catapults: 'catapults', charging: 'charging', sensors: 'sensors', weapons: 'weapons', life: 'life support' };

export const POWER = {
  /** Most notches each bus can take. 30 in all, the reactor makes 18. */
  max: { propulsion: 8, catapults: 4, charging: 6, sensors: 4, weapons: 5, life: 3 } as Record<BusId, number>,
  /** Top speed by propulsion notches, m/s. Steep at the end: the last knots are the dear ones. */
  speed: [0, 7, 11, 14.5, 18, 21, 24, 27, 30].map((k) => k * KN),
  push: {
    notches: 4,
    /** Seconds from cold to scram, and from there back to cold. */
    heatTime: 120, coolTime: 240,
    warnAt: 0.7, scramSeconds: 45, scramNotches: 9,
    /** The reactor cannot be pushed again until it has cooled to this. */
    againBelow: 0.6,
  },
  /** Capacitor bank share per second for each catapult notch. */
  capPerNotch: 0.01,
};
