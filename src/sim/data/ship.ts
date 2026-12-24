import type { ShipLights } from '../types.ts';
import { DEG, KN } from '../core/math.ts';

/** How the ship handles. Speeds in m/s, angles in radians, times in seconds. */
export const SHIP = {
  topSpeed: 30 * KN,

  /**
   * Turn rate she settles at with full rudder, by speed. Pods under the stern keep her turning when
   * slow, so the radius shrinks with speed: about 130 m at 10 knots, 450 m at 30.
   */
  turnRate: [[0, 0.25 * DEG], [2, 1.2 * DEG], [4, 2.1 * DEG], [6, 2.1 * DEG], [9, 1.8 * DEG], [12, 1.6 * DEG], [16, 1.5 * DEG]] as [number, number][],
  /** The yaw rate follows the rudder with this lag. Together with rudderTime it is the wait the player feels. */
  yawLag: 3,
  /** Hard over to hard over takes twice this. */
  rudderTime: 2.2,
  /** Heading error at which she still uses full rudder. Smaller = later and harder check at the end. */
  rudderFull: 5 * DEG,
  /** How many seconds of present turn the helmsman allows for when checking the turn. */
  rudderLead: 3.8,

  /** Acceleration with all propulsion notches, and the share left with none. */
  accel: 0.122, accelFloor: 0.35,
  decel: 0.15,
  /** Closes in on the ordered speed exponentially at the end, per second. */
  settle: 0.085,
  /** Share of speed a sustained hard turn costs. */
  turnDrag: 0.33,

  /** Outward heel per (m/s times rad/s): 7 degrees in a hard turn at 30 knots. */
  heelPerTurn: 0.26,
  roll: { period: 13, damping: 0.24 },
  pitch: { period: 6.5, damping: 0.5 },

  /** Peak angles and heave for 1 m of significant wave height. */
  sea: {
    /** Pitch amplitude per metre: head seas, 15 knots. */
    pitch: 0.49 * DEG,
    /** Share of pitch left in a beam sea, and how sharply it falls off the bow. */
    pitchBeam: 0.12, pitchFocus: 5,
    /** Pitch at zero speed as a share of pitch at 15 knots. */
    pitchStill: 0.55, pitchSpeed: 15 * KN,
    /** Running before the sea at 15 knots leaves this share: the waves pass under her slowly. */
    pitchRun: 0.35,
    rollBeam: 1.15 * DEG, rollHead: 0.22 * DEG,
    heave: 0.24,
    /** Three swells: angular frequency, share. The first two beat against each other and make sets with lulls. */
    waves: [[0.60, 0.46], [0.69, 0.38], [0.97, 0.16]] as [number, number][],
  },
  /** deckMotion = 1 means this much peak angle. */
  motionFull: 4 * DEG,
  /** Roll counts for this much of pitch when judging deck motion. */
  rollShare: 0.45,
  /** Seconds a peak in deck motion stays remembered. */
  motionMemory: 7,

  gust: {
    /** Typical gust as a share of wind speed up to 15 knots, the share at 40, and how long one lasts. Hard wind comes in lumps. */
    share: 0.05, hardShare: 0.085, from: 15 * KN, to: 40 * KN, time: 9,
    /** Slow swing of the wind direction. */
    swing: 2.5 * DEG,
  },
  /** Waves come round to a new wind slowly, per second. */
  waveTurn: 0.03 * DEG,

  preview: { seconds: 90, every: 5 },
};

/**
 * What the ship shows of herself in the dark. `seen` multiplies the range at which others find her,
 * `tow` the pace of the handlers on the flight deck. By day none of it matters.
 */
export const LIGHTS: Record<ShipLights, { name: string; seen: number; tow: number }> = {
  dark: { name: 'dark', seen: 0.55, tow: 0.6 },
  landing: { name: 'landing lights', seen: 1, tow: 0.85 },
  flood: { name: 'floodlights', seen: 1.7, tow: 1 },
};
