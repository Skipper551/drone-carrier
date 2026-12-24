import { DEG, KN } from '../core/math.ts';
import type { DroneTypeId, Mission } from '../types.ts';
import { SPOTS, STRIP } from './layout.ts';

const PAD = SPOTS.find((s) => s.id === 'PAD')!;

/** Need for headwind, limits for crosswind and deck motion. */
export interface Limits { head: number; cross: number; pitch: number }

export interface FlightPerf {
  /** m/s. The play area is about 20 km in radius, so a scout crosses 5 km in about a minute. */
  cruise: number;
  /** Seconds of battery at cruise. */
  endurance: number;
  /** Sideways acceleration in a turn, forward acceleration, climb, m/s. */
  turn: number; accel: number; climb: number;
  /** Airspeed on final. Headwind takes away from it, which is why headwind matters. */
  approach: number;
  altitude: number;
  launch: Limits; land: Limits;
  /** Seconds of catapult stroke and share of the capacitor bank it takes. */
  stroke: number; capacitor: number;
  /** Mission kinds this airframe can fly. */
  can: Mission['kind'][];
}

const lim = (head: number, cross: number, pitch: number): Limits => ({ head: head * KN, cross: cross * KN, pitch: pitch * DEG });
const LOOK: Mission['kind'][] = ['scout', 'patrol', 'escort', 'intercept'];

export const FLIGHT: Record<DroneTypeId, FlightPerf> = {
  scout: { cruise: 78, endurance: 1200, turn: 14, accel: 7, climb: 9, approach: 48, altitude: 300, launch: lim(14, 8, 2.2), land: lim(12, 10, 2.0), stroke: 2.7, capacitor: 0.25, can: LOOK },
  interceptor: { cruise: 165, endurance: 270, turn: 32, accel: 22, climb: 26, approach: 62, altitude: 400, launch: lim(20, 10, 2.5), land: lim(18, 10, 2.0), stroke: 1.9, capacitor: 0.28, can: LOOK },
  lifter: { cruise: 62, endurance: 720, turn: 9, accel: 5, climb: 6, approach: 0, altitude: 120, launch: lim(0, 30, 1.8), land: lim(0, 30, 1.8), stroke: 0, capacitor: 0, can: ['rescue', 'deliver', 'escort', 'patrol'] },
  relay: { cruise: 72, endurance: 720, turn: 11, accel: 6, climb: 9, approach: 50, altitude: 700, launch: lim(20, 7, 2.0), land: lim(14, 8, 1.8), stroke: 2.6, capacitor: 0.30, can: ['relay', 'patrol', 'escort'] },
  strike: { cruise: 125, endurance: 480, turn: 20, accel: 12, climb: 14, approach: 64, altitude: 350, launch: lim(30, 9, 2.4), land: lim(20, 9, 2.0), stroke: 2.9, capacitor: 0.40, can: ['attack', 'patrol', 'escort'] },
  jammer: { cruise: 88, endurance: 600, turn: 12, accel: 7, climb: 9, approach: 56, altitude: 500, launch: lim(26, 8, 2.0), land: lim(18, 8, 1.8), stroke: 2.9, capacitor: 0.40, can: ['jam', 'patrol', 'escort'] },
  subhunter: { cruise: 58, endurance: 1080, turn: 11, accel: 5, climb: 6, approach: 40, altitude: 160, launch: lim(18, 9, 2.2), land: lim(8, 10, 2.0), stroke: 2.9, capacitor: 0.35, can: ['listen', 'attack', 'patrol', 'escort'] },
  swarm: { cruise: 64, endurance: 420, turn: 16, accel: 8, climb: 9, approach: 38, altitude: 180, launch: lim(12, 11, 2.8), land: lim(8, 9, 2.4), stroke: 2.0, capacitor: 0.30, can: ['scout', 'patrol', 'escort', 'intercept', 'attack'] },
};

export const AIR = {
  /** Hardest any path may bend where one manoeuvre hands over to the next, m/s2. */
  bend: 45,
  /** Battery use against cruise, by what the drone is doing. */
  drain: { cruise: 1, station: 0.85, marshal: 0.8, final: 1, climb: 1.5, dash: 1.25, hover: 2.2 },

  launch: {
    tension: 4,
    /** The bank empties into the catapult during the last second of tension. */
    drain: 1,
    /** A catapult that cannot fire (track fouled, bank empty) gives up after this. */
    patience: 40,
    reset: 5,
    /** What climbing out, turning and picking up speed cost against flying straight there at cruise, seconds. Measured, for estimates only. */
    workUp: 16,
    /** Dip below the deck edge after the stroke, metres, and what each missing knot of headwind adds. */
    sag: 3, sagPerKnot: 0.35, sagTime: 2.6, climbOut: 7,
    /** Extra charge for each knot of headwind missing. */
    chargePerKnot: 0.01,
    /** Below this a drone is not worth launching. */
    leastBattery: 0.08,
  },

  /** Holding orbit off the port beam, ship frame, inside the port gun and rack arcs. */
  marshal: { x: -250, y: -1500, r: 380, lap: 40, z: 150, step: 45, catch: 650 },
  /** Coming home it asks for the strip this many seconds from the stack. */
  askToLand: 30,
  /** Where a drone without a mission waits: off the starboard bow, out of everyone's way. */
  overhead: { x: 700, y: 1700, r: 450 },

  final: {
    seconds: 25,
    /** Seconds from the wire until the strip is clear again: roll out, hook up, tow off. Never less than `clearLeast` while something stands there. */
    clear: 34, clearLeast: 8,
    /** A second lander touches at least this far behind the first: `clear`, in time to be promised the strip (`claimBy`), and a few seconds because no estimate is perfect. */
    spacing: 49,
    /** One that would come too early flies up to this many metres further out before it turns in, at this rate, or slows down to this share of its speed. */
    outMost: 2600, outRate: 90, slowMost: 0.62,
    /** Height gained per metre from the wire. */
    slope: 0.055,
    slowest: 24, fastest: 58,
    /** Strip clearance must be in hand this many seconds out. */
    claimBy: 10,
    /** Wave-off by order until here. The ship may still call one until `lastCall`. */
    waveOffUntil: 6, lastCall: 2,
    /** Metres off the line that forces a wave-off close in. */
    lineup: 6,
    /** Sideways speed for getting back on the line, m/s: this much at the wires, and more for each metre further out. */
    correct: [4, 0.032] as [number, number],
    /** Wave-off and bolter climb straight ahead this long before turning for the stack. */
    goAround: 8,
    /** Seconds from leaving the stack to the wire, for estimates. */
    fromStack: 56, fromStackVertical: 50,
  },
  /** Distances along the strip, metres from the stern. The third is the one to catch. */
  wires: [-12, -6, 0, 6].map((x) => STRIP.touchdown + x),
  touchBefore: 5,
  /** `centre` is the share of the distance off the line that the wire takes back. */
  rollout: { recoil: 2, recoilTime: 0.7, centre: 0.6 },
  /** A wreck comes to rest this far along the strip, still between the wires and the angled end. */
  wreckStop: STRIP.touchdown + 48,

  /** `run` is the time from the gate to over the pad, for estimates. */
  pad: { x: PAD.x, y: PAD.y, r: 18, gate: { x: 190, y: 250 }, gateZ: 55, hoverZ: 22, /* Seconds it tries to get over the pad before it goes round. */ patience: 45, hover: 10, spool: 3, run: 19, nudge: 0.06, brake: 4, push: 11 },

  link: {
    /** Metres from the ship, and from a relay. Weak beyond this share of it. */
    ship: 10000, relay: 10000, weak: 0.85, regain: 0.96,
    /** Share of the range left with the sensor bus off. */
    unpowered: 0.6,
    /** A jammer working closer to the ship than this spoils links near it. */
    jamNear: 5000,
  },

  battery: { low: 75, bingo: 30, last: 80 },

  /** Search legs: distance between them. */
  search: { least: 700, most: 2200, share: 0.55 },
};

/**
 * What each trouble adds to the chances, per unit beyond its limit. Wind in knots, motion and list
 * in degrees. Every number here is shown to the player through landCheck and launchCheck.
 */
/** Gear works as new above this health. */
export const WORN = 0.9;
export const ODDS = {
  /** Refuse without `force` above this chance of a crash. */
  refuse: 0.25,
  most: 0.97,
  land: {
    base: { bolter: 0.018, hard: 0.010, crash: 0.002 },
    cross: { bolter: 0.020, hard: 0.030, crash: 0.013 },
    head: { bolter: 0.016, hard: 0.016, crash: 0.006 },
    motion: { bolter: 0.12, hard: 0.13, crash: 0.06 },
    /** From the first degree on: 3 degrees of list cost 8 percent. */
    list: { bolter: 0.007, hard: 0.013, crash: 0.007 },
    turning: { bolter: 0.08, hard: 0.06, crash: 0.03 },
    lineup: { bolter: 0.02, hard: 0.06, crash: 0.03 },
    hull: { bolter: 0.02, hard: 0.16, crash: 0.12 },
    battery: { bolter: 0, hard: 0.03, crash: 0.03 },
    /** Coming down in the night on a deck without a single lamp. */
    dark: { bolter: 0.22, hard: 0.13, crash: 0.05 },
    /** Flat before it is even on final. Once there it glides in. */
    dry: { bolter: 0, hard: 0, crash: 2 },
    weakLink: { bolter: 0.15, hard: 0, crash: 0 },
    wing: { bolter: 0, hard: 0.08, crash: 0.15 },
    /** Fewer wires: at half health every fifth landing misses them. */
    wires: { bolter: 0.5, hard: 0.02, crash: 0 },
  },
  launch: {
    base: 0.005,
    head: 0.01, cross: 0.03, motion: 0.06, list: 0.02, turning: 0.02, hull: 0.35,
    /** A worn catapult: at half health one launch in seven goes wrong. */
    worn: 0.35,
    /** Share of launch trouble that loses the airframe. The rest only hurts it. */
    crash: 0.6,
  },
  hardDamage: [0.12, 0.32] as [number, number],
};
