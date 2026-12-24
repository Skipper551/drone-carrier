import type { DroneTypeId, LoadoutId } from '../types.ts';

/** Collision shapes, in airframe axes: x forward, y right, metres. Convex. */
type Shape = readonly (readonly [number, number])[];

export interface Loadout { id: LoadoutId; name: string; stores: Record<string, number>; armed: boolean; seconds: number }

export interface Airframe {
  id: DroneTypeId; name: string; job: string;
  /** Tail numbers look like S-07. */
  letter: string;
  parked: Shape; spread: Shape;
  /** Wing span spread, for strip and catapult clearance. */
  span: number;
  folds: boolean; foldSeconds: number;
  /** Too big for lift 1 and ordinary spots. */
  big: boolean;
  vertical: boolean;
  loadouts: Loadout[];
  awkward: string;
}

const box = (l: number, w: number): Shape => [[l / 2, w / 2 - 1.2], [l / 2 - 1.2, w / 2], [-l / 2, w / 2], [-l / 2, -w / 2], [l / 2 - 1.2, -w / 2], [l / 2, -w / 2 + 1.2]];
const octagon = (r: number): Shape => { const k = r * 0.38268343, m = r * 0.92387953; return [[m, k], [k, m], [-k, m], [-m, k], [-m, -k], [-k, -m], [k, -m], [m, -k]]; };

export const AIRFRAMES: Record<DroneTypeId, Airframe> = {
  scout: {
    id: 'scout', name: 'Scout', job: 'Long searches', letter: 'S', span: 18,
    parked: box(9, 7.6), spread: [[4.5, 0.8], [1, 9], [-1, 9], [-4.5, 1.8], [-4.5, -1.8], [-1, -9], [1, -9], [4.5, -0.8]],
    folds: true, foldSeconds: 8, big: false, vertical: false,
    loadouts: [{ id: 'eyes', name: 'Search cameras', stores: {}, armed: false, seconds: 40 }, { id: 'longeyes', name: 'Search radar', stores: {}, armed: false, seconds: 60 }],
    awkward: 'Batteries are in the wings. Folded it takes one spot and charges slowly, spread it takes two.',
  },
  interceptor: {
    id: 'interceptor', name: 'Interceptor', job: 'Shoots down hostile drones', letter: 'N', span: 6,
    parked: [[4.5, 0.4], [-2.5, 3], [-4.5, 2.6], [-4.5, -2.6], [-2.5, -3], [4.5, -0.4]], spread: [[4.5, 0.4], [-2.5, 3], [-4.5, 2.6], [-4.5, -2.6], [-2.5, -3], [4.5, -0.4]],
    folds: false, foldSeconds: 0, big: false, vertical: false,
    loadouts: [{ id: 'darts', name: '4 air darts', stores: { dart: 4 }, armed: true, seconds: 50 }, { id: 'clean', name: 'No weapons', stores: {}, armed: false, seconds: 20 }],
    awkward: 'Minutes of battery. Always wants the strip soon.',
  },
  lifter: {
    id: 'lifter', name: 'Heavy lifter', job: 'Cargo, rescue, towing', letter: 'L', span: 16.8,
    parked: octagon(8.4), spread: octagon(8.4),
    folds: false, foldSeconds: 0, big: true, vertical: true,
    loadouts: [{ id: 'winch', name: 'Rescue winch', stores: { seats: 8 }, armed: false, seconds: 60 }, { id: 'cargo', name: 'Cargo sling', stores: { cargo: 1 }, armed: false, seconds: 60 }],
    awkward: 'Huge. Only lift 2 carries it, and its pad covers catapult 2.',
  },
  relay: {
    id: 'relay', name: 'Relay', job: 'Extends control range', letter: 'R', span: 10,
    parked: [[4.5, 0.6], [0.5, 5], [-0.8, 5], [-4.2, 0.8], [-4.2, -0.8], [-0.8, -5], [0.5, -5], [4.5, -0.6]], spread: [[4.5, 0.6], [0.5, 5], [-0.8, 5], [-4.2, 0.8], [-4.2, -0.8], [-0.8, -5], [0.5, -5], [4.5, -0.6]],
    folds: false, foldSeconds: 0, big: false, vertical: false,
    loadouts: [{ id: 'mast', name: 'Relay mast', stores: {}, armed: false, seconds: 40 }],
    awkward: 'Lose it and everything beyond it loses contact.',
  },
  strike: {
    id: 'strike', name: 'Strike', job: 'Heavy weapons against ships', letter: 'K', span: 8.4,
    parked: [[5, 0.6], [-1.8, 4.2], [-4.4, 4.2], [-4.4, -4.2], [-1.8, -4.2], [5, -0.6]], spread: [[5, 0.6], [-1.8, 4.2], [-4.4, 4.2], [-4.4, -4.2], [-1.8, -4.2], [5, -0.6]],
    folds: false, foldSeconds: 0, big: false, vertical: false,
    loadouts: [{ id: 'antiship', name: '2 anti-ship missiles', stores: { asm: 2 }, armed: true, seconds: 100 }, { id: 'clean', name: 'No weapons', stores: {}, armed: false, seconds: 40 }],
    awkward: 'Slow to arm, and armed ones cook off near a fire.',
  },
  jammer: {
    id: 'jammer', name: 'Jammer', job: 'Blinds hostile sensors and links', letter: 'J', span: 9,
    parked: box(9.2, 8), spread: box(9.2, 8),
    folds: false, foldSeconds: 0, big: false, vertical: false,
    loadouts: [{ id: 'pods', name: 'Jamming pods', stores: {}, armed: false, seconds: 60 }],
    awkward: 'Drinks power, cannot be charged until its pods have cooled, and weakens your own links nearby.',
  },
  subhunter: {
    id: 'subhunter', name: 'Submarine hunter', job: 'Listening buoys, light torpedoes', letter: 'H', span: 9.6,
    parked: [[4.4, 1.6], [1, 4.8], [-1, 4.8], [-5.8, 0.8], [-5.8, -0.8], [-1, -4.8], [1, -4.8], [4.4, -1.6]], spread: [[4.4, 1.6], [1, 4.8], [-1, 4.8], [-5.8, 0.8], [-5.8, -0.8], [-1, -4.8], [1, -4.8], [4.4, -1.6]],
    folds: false, foldSeconds: 0, big: false, vertical: false,
    loadouts: [{ id: 'mixed', name: '6 buoys, 1 torpedo', stores: { buoy: 6, torpedo: 1 }, armed: true, seconds: 80 }, { id: 'buoys', name: '10 buoys', stores: { buoy: 10 }, armed: false, seconds: 60 }],
    awkward: 'Slow on approach, must stay on station, and runs out of buoys.',
  },
  swarm: {
    id: 'swarm', name: 'Swarm rack', job: '12 small expendable drones', letter: 'W', span: 8,
    parked: box(6.5, 8), spread: box(6.5, 8),
    folds: false, foldSeconds: 0, big: false, vertical: false,
    loadouts: [{ id: 'charges', name: '11 with charges and a leader', stores: { charge: 11 }, armed: true, seconds: 90 }, { id: 'eyes', name: '11 with cameras and a leader', stores: {}, armed: false, seconds: 60 }],
    awkward: 'Quick to launch, but the strip stays blocked while they are picked out of the net one by one. Or leave some behind.',
  },
};
