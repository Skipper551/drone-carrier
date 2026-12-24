import type { DroneTypeId, LiftId } from '../types.ts';

/** Tuning for towing, lifts, charging and work on the deck. Metres, seconds, m/s, radians. */
export const TOW = {
  speed: 3.0, accel: 1.2,
  /** Robots drive alone faster than they tow. */
  botSpeed: 4.5, botRadius: 0.9,
  couple: 4, uncouple: 3,
  /** Extra coupling time when the airframe is lashed down. */
  unlash: 6,
  /** How fast a towed airframe can swing round, and how far off line it may be before it slows. */
  turn: 0.75,
  /** Room kept between a moving airframe's sweep and anything else. */
  clearance: 0.4,
  /** Least room at the ends of a trip, where the airframe is lined up and still. */
  endClearance: 0.2,
  /** Corners are rounded off by up to this much. */
  corner: 4.5,
  /** The corridor behind a tow is given back in steps of this length. */
  release: 3,
  /** Wind over the deck above this slows towing. */
  windSlow: 30 * 0.514444, windFactor: 0.6,
  /** Tow speed lost per degree of list, and the least that is left. */
  listLoss: 0.1, listMin: 0.4,
};

export const QUEUE = {
  /** After this long at the head of the queue nobody may cut in front any more. */
  starve: 20,
  /** A tow across the strip must be clear this long before the next final. */
  stripMargin: 5,
  /** Waiting on a lift this long with nowhere to go: turn back. */
  liftPatience: 20,
  /** Added to `Move.priority` by who asked. Landed airframes on the strip go first. */
  priority: { strip: 5, player: 2, scenario: 2, rule: 1, auto: 1 },
  /** Rules leave an airframe alone this long after the player's order is done. */
  manualHold: 20,
};

/** Seconds from flush to flush. */
export const LIFT_TIME: Record<LiftId, number> = { L1: 10, L2: 14 };
/** One way, slower when damaged: at half health it takes 1.4 times as long. */
export const liftSeconds = (l: { id: LiftId; health: number }): number => LIFT_TIME[l.id] / Math.min(1, 0.45 + 0.6 * Math.max(0, l.health));
/** Lifts stop when the ship lists more than this. */
export const LIFT_LIST = 6 * 0.017453292519943295;

/** What it costs to reach across things, when looking for the best way round or the cheapest thing to shift. */
export const COST = {
  strip: 2.2, lane: 0.35, tight: 0.5,
  blocker: { drone: 60, move: 12, hazard: 10, cat: 10, strip: 8, door: 400 },
};

/** Notches taken at each rate, and seconds from empty to full. */
export interface ChargePlug { slow: number; fast: number; slowSeconds: number; fastSeconds: number }
const plug = (slow: number, fast: number, slowSeconds: number, fastSeconds: number): ChargePlug => ({ slow, fast, slowSeconds, fastSeconds });
export const CHARGE: Record<DroneTypeId, ChargePlug> = {
  scout: plug(1, 2, 180, 90), interceptor: plug(1, 2, 120, 60), lifter: plug(1, 2, 180, 90), relay: plug(1, 2, 180, 90),
  strike: plug(1, 2, 180, 90), jammer: plug(2, 3, 150, 90), subhunter: plug(1, 2, 180, 90), swarm: plug(1, 2, 180, 90),
};
/** Batteries are in the wings: folded they cannot shed heat, so they charge slower. */
export const FOLDED_CHARGE = 0.5;
/** Wear added by one full fast charge. */
export const FAST_WEAR = 0.02;
/** No charging with live weapons on board. */
export const NO_LIVE_CHARGE: DroneTypeId[] = ['strike'];

export const WORK = {
  /** Seconds to rebuild an airframe from nothing, and the least any repair takes. */
  repairFull: 150, repairMin: 20,
  /** Share of wear a workshop visit takes out. */
  wearFixed: 0.6,
  /** Below this much damage and wear there is nothing to do. */
  soundHull: 0.995, soundWear: 0.1,
  lash: 20,
  /** Seconds to clear a wreck off the deck. */
  wreck: 40,
};

/** Parked airframes in heavy weather. Strain is degrees of roll, some of the pitch, and the push of the wind over the deck. */
export const LOOSE = {
  /** Steps between looks. */
  every: 10,
  pitchShare: 0.5,
  /** At 50 knots over the deck the wind counts for this many degrees. */
  wind: 50 * 0.514444, windPart: 5,
  /** Chocks and brakes alone hold this many degrees. */
  holds: 7,
  warnAt: 0.82, again: 75,
  /** Seconds at strain 1 before it slides, what one slide costs, and when the next one is the last. */
  slideAfter: 22, hurt: 0.16, overboardBelow: 0.3,
};
