import type { DroneTypeId } from '../types.ts';

const km = 1000;

export const SENSORS = {
  /** Ticks between looks at each target. Targets take turns. */
  every: 5,
  /** Ship radar range on a freighter-sized target, by sensor notches. */
  radar: [0, 8 * km, 14 * km, 20 * km, 26 * km],
  /** Radar range left at full rain and fog, and lost per metre of wave for a target of no size. */
  rainRadar: 0.3, fogRadar: 0.05, clutter: 0.07, clutterFloor: 0.45,
  /** Things under this height hide in the clutter too. */
  low: 60, lowRadar: 0.85,
  /** Lookouts on the mast: clear day, and what is left in full rain, fog and dark. */
  eyes: 6 * km, eyesRain: 0.7, eyesFog: 0.25, eyesNight: 0.55, eyesNightLit: 0.85,
  /** Drone cameras see through weather a little better. */
  camRain: 0.75, camFog: 0.4, camNight: 0.8,
  /** A track that is held stays held a little further out, and first sight varies by this much. */
  hold: 1.12, fuzz: 0.1,
  weak: 0.5,
  /** Listening: hull and buoys, against a submarine or torpedo at normal noise. */
  hull: 1400, hullFast: 9, buoy: 3200, torpedoHeard: 4500,
};

/**
 * Confidence: how fast it rises per second in perfect view, and where it stops, by source. Far out
 * a camera sees a dot (`dot`), inside `full` of its reach it sees everything, and in between it
 * gets there gradually: that is why somebody has to go and look.
 */
export const TELL = { dot: 0.4, from: 0.65, full: 0.3 };
export const SOURCES = {
  radar: { rate: 0.05, cap: 0.6, err: 40, errPer: 0.018 },
  eyes: { rate: 0.11, cap: 0.97, err: 50, errPer: 0.035 },
  camera: { rate: 0.13, cap: 0.98, err: 15, errPer: 0.01 },
  droneRadar: { rate: 0.055, cap: 0.65, err: 30, errPer: 0.014 },
  sonar: { rate: 0.05, cap: 0.85, err: 120, errPer: 0.09 },
};
export type SourceId = keyof typeof SOURCES;

/** Sensor ranges of our own drones, metres on a freighter-sized target. `loadouts` replaces the plain row. */
interface Fit { radar: number; camera: number }
export const DRONE_SENSORS: Record<DroneTypeId, Fit & { loadouts?: Record<string, Fit> }> = {
  scout: { radar: 0, camera: 6 * km, loadouts: { longeyes: { radar: 19 * km, camera: 3 * km } } },
  interceptor: { radar: 8 * km, camera: 3 * km },
  strike: { radar: 9 * km, camera: 3 * km },
  subhunter: { radar: 5 * km, camera: 4 * km },
  relay: { radar: 0, camera: 3.5 * km },
  jammer: { radar: 0, camera: 2.5 * km },
  lifter: { radar: 0, camera: 3.5 * km },
  swarm: { radar: 0, camera: 1.5 * km, loadouts: { eyes: { radar: 0, camera: 5 * km } } },
};

export const TRACK = {
  start: 0.1,
  /** The first guess is made here, and here the truth is plain. */
  guess: 0.35, sure: 0.7, contradict: 0.85,
  /** Doubt grows in bad weather and under jamming. */
  doubtRain: 0.4, doubtJam: 0.6, doubtMax: 0.75,
  /** Called on the radio, an honest vessel answers after this many seconds. */
  answerMin: 18, answerMax: 45, answerRange: 30 * km, answered: 0.92,
  /** Fast, straight at us and close: it is treated as hostile whatever it looked like. */
  charge: { range: 4500, speed: 30, aim: 0.985, after: 8, confidence: 0.74 },
  follow: 0.35, velocity: 0.16, bias: 0.6, biasSeconds: 9,
  /** Error grows this fast when nobody looks, plus this share of its speed. */
  grow: 3, growSpeed: 0.35, errMax: 9000,
  fade: 0.012,
  /** Seconds without a look before a track counts as lost, and before it is dropped. */
  lost: { air: 6, surface: 12, sub: 25, missile: 3 }, drop: { air: 45, surface: 180, sub: 260, missile: 5 },
  /** Weak link: share of the time our own drone shows up as a stranger. */
  weakStranger: 0.4, weakWindow: 40, strangerDoubt: 0.3, strangerCap: 0.62,
  maxContacts: 90,
  /** More than this many new tracks at once are reported as a group. */
  group: 2,
  /** A dead reckoned report from the fleet: how rough, how sure, how often it is repeated. */
  cue: { err: 350, confidence: 0.75, every: 4 },
};

/** Sea clutter: false surface tracks per second in the worst weather, at 2 notches of radar. */
export const CLUTTER = { rate: 0.02, rain: 0.6, perSea: 0.12, calm: 2, least: 0.1, near: 1800, far: 9000, seconds: [35, 120] as [number, number], cap: 0.3, most: 4,
  /** Eyes this close, as a share of their reach, see that nothing is there. */
  exposed: 0.5 };

export const JAM = {
  /** Reach of a hostile jamming drone, and how much of it works outside its own sector. */
  reach: 26 * km, allRound: 0.35, sector: 0.8,
  own: 0.3, decoy: 0.1, decoyMax: 0.3,
  /** At full jamming: radar range lost, error multiplied, looks missed. */
  range: 0.6, err: 3.5, miss: 0.4, 
  /** False echoes per second at full jamming, most at once, how long they live. */
  echoes: 0.16, echoFloor: 0.12, maxEchoes: 6, echoMin: 6, echoMax: 24, echoCap: 0.45, echoGrow: 0.03,
  /** Sensor notches our own jamming takes. */
  notches: 2,
  /** Our own jammer drones: reach against hostile sensors. */
  ownReach: 9 * km,
};
