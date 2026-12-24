import type { ProjectileKind } from '../types.ts';
import type { StrikeKind } from './damage.ts';

const DEG = 0.017453292519943295;

/** Everything that is fired. Metres, seconds, radians. Damage in points against ActorDef.tough, `energy` against the ship. */
export interface Round {
  id: string; kind: ProjectileKind; name: string;
  /** Speed off the rail, top speed and how fast it gets there. */
  start: number; speed: number; accel: number;
  /** Turn limit in radians per second, and seconds of straight flight before it may turn. */
  turn: number; arm: number;
  /** Seeker: half angle of what it sees and how far. Outside that it flies to where the target was thought to be. */
  cone: number; sees: number;
  life: number;
  /** It goes off within this distance of the target, and hurts it with this chance. */
  fuse: number; hit: number;
  damage: number; energy: number; strike: StrikeKind;
  /** Height it cruises at until the last stretch, null for straight at the target. */
  skim: number | null;
  /** Radians of side to side weave, each round on its own path. */
  weave: number;
  /** Loses a target that turns hard: share of the hit chance left against an evading aircraft. */
  agile: number;
}

export const ROUNDS: Record<string, Round> = {
  /** Interceptor drones. Four of them, 3 km or so. */
  dart: { id: 'dart', kind: 'missile', name: 'air dart', start: 180, speed: 520, accel: 260, turn: 55 * DEG, arm: 0.2, cone: 50 * DEG, sees: 5000, life: 11, fuse: 9, hit: 0.85, damage: 1.2, energy: 0.2, strike: 'shell', skim: null, weave: 0, agile: 0.7 },
  /** Strike drones, against ships. */
  asm: { id: 'asm', kind: 'missile', name: 'anti-ship missile', start: 130, speed: 270, accel: 60, turn: 20 * DEG, arm: 0.6, cone: 40 * DEG, sees: 7000, life: 60, fuse: 16, hit: 0.85, damage: 9, energy: 1.6, strike: 'missile', skim: 14, weave: 0, agile: 1 },
  /** Light torpedo from the submarine hunter. */
  torpedo: { id: 'torpedo', kind: 'torpedo', name: 'light torpedo', start: 20, speed: 24, accel: 4, turn: 12 * DEG, arm: 1, cone: 70 * DEG, sees: 2200, life: 160, fuse: 9, hit: 0.75, damage: 6, energy: 0.8, strike: 'torpedo', skim: null, weave: 0, agile: 1 },
  /** One small drone out of a swarm. */
  unit: { id: 'unit', kind: 'seeker', name: 'swarm unit', start: 64, speed: 105, accel: 25, turn: 60 * DEG, arm: 0.3, cone: 100 * DEG, sees: 3000, life: 45, fuse: 8, hit: 0.6, damage: 1, energy: 0.3, strike: 'seeker', skim: null, weave: 22 * DEG, agile: 0.8 },
  /** Hostile: what they fire at us. */
  cruise: { id: 'cruise', kind: 'missile', name: 'missile', start: 120, speed: 240, accel: 40, turn: 16 * DEG, arm: 1, cone: 45 * DEG, sees: 8000, life: 120, fuse: 14, hit: 0.9, damage: 8, energy: 1.6, strike: 'missile', skim: 18, weave: 0, agile: 1 },
  seeker: { id: 'seeker', kind: 'seeker', name: 'swarm seeker', start: 90, speed: 190, accel: 70, turn: 40 * DEG, arm: 0.5, cone: 70 * DEG, sees: 4000, life: 75, fuse: 9, hit: 0.7, damage: 1, energy: 1, strike: 'seeker', skim: null, weave: 35 * DEG, agile: 0.9 },
  heavyTorpedo: { id: 'heavyTorpedo', kind: 'torpedo', name: 'torpedo', start: 14, speed: 25, accel: 3, turn: 6 * DEG, arm: 2, cone: 60 * DEG, sees: 2500, life: 260, fuse: 12, hit: 0.85, damage: 10, energy: 1.2, strike: 'torpedo', skim: -6, weave: 0, agile: 1 },
  burst: { id: 'burst', kind: 'round', name: 'burst of fire', start: 700, speed: 700, accel: 0, turn: 0, arm: 0, cone: 0, sees: 0, life: 2.4, fuse: 14, hit: 0.35, damage: 0.4, energy: 0.06, strike: 'shell', skim: null, weave: 0, agile: 0.4 },
};

export const FLYOUT = {
  /** Drop to the target's own height inside this range. */
  dive: 900,
  /** Most projectiles in the air at once. New ones beyond this are refused. */
  most: 160,
  /** Weaving stops at this range, so all of them arrive. */
  settle: 450, weavePeriod: 3.1,
  /** Damage points it takes to bring down one of our own drones. */
  droneTough: 1,
};
