const DEG = 0.017453292519943295;

/** Weapons drones carry: which store they use up, what flies, and when it is fired. Metres, seconds, radians. */
export interface Arm {
  store: string; round: string; against: ('air' | 'surface' | 'sub' | 'missile')[];
  range: number; least: number; cone: number; gap: number;
  /** Look at the result before firing again. */
  wait: boolean;
  /** Most on their way to one target in the air at once. */
  each?: number;
}

export const ARMS: Arm[] = [
  { store: 'dart', round: 'dart', against: ['air', 'missile'], range: 2800, least: 350, cone: 35 * DEG, gap: 3, wait: true },
  { store: 'asm', round: 'asm', against: ['surface'], range: 8000, least: 1500, cone: 25 * DEG, gap: 4, wait: false },
  { store: 'torpedo', round: 'torpedo', against: ['sub', 'surface'], range: 1300, least: 200, cone: 60 * DEG, gap: 20, wait: false },
  // A unit of the swarm leaves the group and flies into the target.
  { store: 'charge', round: 'unit', against: ['air', 'surface'], range: 1700, least: 0, cone: Math.PI, gap: 0.8, wait: false, each: 3 },
];
/** Listening buoys: metres between two, seconds from one drop to the next, seconds until they sink. */
export const BUOY = { apart: 2300, gap: 5, life: 480 };
/** A swarm is eleven units and a leader that holds the link. Seconds to pick one out of the net on the strip. */
export const SWARM = { units: 12, perUnit: 4, sight: 4200 };
/** Seconds before a jammer that has landed can be plugged in. */
export const POD = { cool: 40 };

export const WORK = {
  /** Fire only at what is thought hostile at least this sure. A player's mark always counts. On its own patrol or escort a drone wants to be surer. */
  sure: 0.5, surer: 0.7,
  /** Too close to aim: fly on and turn in again from this far. */
  again: 1900,
  /** What an armed drone on patrol or escort takes on: hostiles this far beyond its circle. */
  guard: 3500,
  /** Close enough to stay with something and look at it. */
  shadow: 700, shadowSlow: 450,
  /** After its target is gone it circles there and waits for orders. */
  after: 1200,
  rescue: { seconds: 5, perSea: 0.6, near: 45, z: 28 },
  deliver: { seconds: 18 },
  /** Hostile jamming at full strength takes this share of the reach of a link. */
  jam: 0.65,
};
