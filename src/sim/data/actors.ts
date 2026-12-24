import type { ActorKind, DroneTypeId, Looks } from '../types.ts';

/** Metres, m/s, radians per second. */
export interface ActorDef {
  kind: ActorKind;
  /** Plain name for reports, with its article. */
  name: string; a: 'a' | 'an' | '';
  domain: 'air' | 'surface' | 'sub';
  /** Real length, and how large it looks from the side, for drawing and for the eye. */
  length: number; silhouette: number;
  cruise: number; top: number; accel: number; turn: number;
  /** Usual height above the sea. */
  z: number;
  /** Multiplies radar range and the range at which eyes and cameras pick it up. 1 = a freighter. */
  radar: number; visual: number;
  /** Carries lights at night. */
  lit: boolean;
  /** Damage points it takes to kill it. A swarm seeker does about 1. */
  tough: number;
  /** Answers when called on the radio, so it identifies itself after a while. */
  answers: boolean;
  /** Chance that the first guess is wrong, and what it is mistaken for. */
  doubt: number; confuse: ActorKind[];
  /** How far it can see a ship with signature 1. */
  sees: number;
  /** Score for a kill. */
  value: number;
  /** Weapons and working numbers it starts with. */
  stores: Record<string, number>;
}

const HOSTILE: ActorKind[] = ['recon', 'loiter', 'bomber', 'raider', 'corvette', 'jamDrone', 'submarine'];
/** Sides are guessed from the kind of thing it looks like. */
export const hostileKind = (k: Looks): boolean => k === 'missile' || k === 'seeker' || k === 'torpedo' || (HOSTILE as Looks[]).includes(k);

type Row = Omit<ActorDef, 'kind'>;
const ROWS: Record<ActorKind, Row> = {
  freighter: { name: 'freighter', a: 'a', domain: 'surface', length: 180, silhouette: 180, cruise: 7, top: 8.5, accel: 0.03, turn: 0.008, z: 0, radar: 1, visual: 1.2, lit: true, tough: 30, answers: true, doubt: 0.12, confuse: ['corvette'], sees: 0, value: 0, stores: {} },
  trawler: { name: 'trawler', a: 'a', domain: 'surface', length: 34, silhouette: 34, cruise: 4, top: 6, accel: 0.08, turn: 0.04, z: 0, radar: 0.7, visual: 0.85, lit: true, tough: 5, answers: true, doubt: 0.3, confuse: ['raider'], sees: 0, value: 0, stores: {} },
  liner: { name: 'liner', a: 'a', domain: 'surface', length: 260, silhouette: 260, cruise: 10, top: 11.5, accel: 0.03, turn: 0.008, z: 0, radar: 1.15, visual: 1.4, lit: true, tough: 40, answers: true, doubt: 0.06, confuse: ['freighter'], sees: 0, value: 0, stores: {} },
  yacht: { name: 'yacht', a: 'a', domain: 'surface', length: 16, silhouette: 20, cruise: 3.5, top: 7, accel: 0.15, turn: 0.1, z: 0, radar: 0.45, visual: 0.7, lit: true, tough: 2, answers: true, doubt: 0.35, confuse: ['raider'], sees: 0, value: 0, stores: {} },
  airliner: { name: 'airliner', a: 'an', domain: 'air', length: 60, silhouette: 60, cruise: 200, top: 230, accel: 1, turn: 0.02, z: 6000, radar: 1.15, visual: 1.2, lit: true, tough: 3, answers: true, doubt: 0.3, confuse: ['bomber'], sees: 0, value: 0, stores: {} },
  surveyDrone: { name: 'survey drone', a: 'a', domain: 'air', length: 9, silhouette: 14, cruise: 35, top: 45, accel: 2, turn: 0.18, z: 260, radar: 0.6, visual: 0.5, lit: true, tough: 1, answers: false, doubt: 0.35, confuse: ['recon', 'loiter'], sees: 0, value: 0, stores: {} },
  recon: { name: 'recon drone', a: 'a', domain: 'air', length: 8, silhouette: 16, cruise: 45, top: 60, accel: 2, turn: 0.15, z: 900, radar: 0.5, visual: 0.4, lit: false, tough: 1, answers: false, doubt: 0.35, confuse: ['surveyDrone'], sees: 10000, value: 20, stores: { fuel: 1200 } },
  loiter: { name: 'loitering munition', a: 'a', domain: 'air', length: 3.2, silhouette: 4, cruise: 55, top: 85, accel: 4, turn: 0.45, z: 150, radar: 0.5, visual: 0.38, lit: false, tough: 1, answers: false, doubt: 0.18, confuse: ['surveyDrone'], sees: 2200, value: 10, stores: { fuel: 700, warhead: 1 } },
  bomber: { name: 'bomber', a: 'a', domain: 'air', length: 19, silhouette: 24, cruise: 130, top: 170, accel: 3, turn: 0.09, z: 1200, radar: 0.7, visual: 0.8, lit: false, tough: 3, answers: false, doubt: 0.3, confuse: ['airliner'], sees: 12000, value: 40, stores: { missile: 2 } },
  raider: { name: 'raider', a: 'a', domain: 'surface', length: 15, silhouette: 15, cruise: 15, top: 21, accel: 1, turn: 0.2, z: 0, radar: 0.45, visual: 0.6, lit: false, tough: 4, answers: false, doubt: 0.3, confuse: ['yacht', 'trawler'], sees: 6000, value: 30, stores: { bursts: 24 } },
  corvette: { name: 'corvette', a: 'a', domain: 'surface', length: 78, silhouette: 78, cruise: 10, top: 14.5, accel: 0.12, turn: 0.03, z: 0, radar: 0.85, visual: 1.05, lit: false, tough: 24, answers: false, doubt: 0.2, confuse: ['freighter'], sees: 16000, value: 120, stores: { missile: 4, salvo: 1 } },
  jamDrone: { name: 'jamming drone', a: 'a', domain: 'air', length: 10, silhouette: 15, cruise: 50, top: 65, accel: 2, turn: 0.14, z: 1500, radar: 0.6, visual: 0.45, lit: false, tough: 1.5, answers: false, doubt: 0.2, confuse: ['recon'], sees: 7000, value: 25, stores: { fuel: 1200 } },
  submarine: { name: 'submarine', a: 'a', domain: 'sub', length: 68, silhouette: 6, cruise: 3, top: 6.5, accel: 0.05, turn: 0.02, z: -60, radar: 0.12, visual: 0.25, lit: false, tough: 8, answers: false, doubt: 0.25, confuse: ['wreck'], sees: 3000, value: 100, stores: { torpedo: 6 } },
  survivors: { name: 'life rafts', a: '', domain: 'surface', length: 5, silhouette: 6, cruise: 0, top: 0, accel: 0, turn: 0, z: 0, radar: 0.1, visual: 0.45, lit: true, tough: 0.5, answers: false, doubt: 0.35, confuse: ['wreck'], sees: 0, value: 0, stores: {} },
  wreck: { name: 'wreck', a: 'a', domain: 'surface', length: 30, silhouette: 20, cruise: 0, top: 0, accel: 0, turn: 0, z: 0, radar: 0.35, visual: 0.7, lit: false, tough: 10, answers: false, doubt: 0.2, confuse: ['survivors'], sees: 0, value: 0, stores: {} },
};
export const ACTORS = Object.fromEntries((Object.keys(ROWS) as ActorKind[]).map((k) => [k, { kind: k, ...ROWS[k] }])) as Record<ActorKind, ActorDef>;

/** Hostile weapons in flight and our own airframes, as a sensor sees them. */
export const THINGS: Record<'missile' | 'seeker' | 'torpedo', { name: string; radar: number; visual: number }> = {
  missile: { name: 'missile', radar: 0.38, visual: 0.45 }, seeker: { name: 'seeker', radar: 0.24, visual: 0.3 }, torpedo: { name: 'torpedo', radar: 0, visual: 0.12 },
};
export const OWN_RADAR: Record<DroneTypeId, number> = { scout: 0.6, interceptor: 0.45, lifter: 0.8, relay: 0.55, strike: 0.6, jammer: 0.65, subhunter: 0.65, swarm: 0.3 };
export const OWN_VISUAL = 0.5;

/** Names are given by id, so the same seed meets the same ships. */
export const NAMES: Partial<Record<ActorKind, string[]>> = {
  freighter: ['Marrow Star', 'Tern Island', 'Halden Trader', 'Corrie Venture', 'Lindholm', 'Ostrava Bay', 'Kestrel Point'],
  trawler: ['Sanna Vik', 'Grey Petrel', 'Bryony Ann', 'Two Brothers', 'Kittiwake', 'Marta Lund'],
  liner: ['Aurelia Nord', 'Solveig', 'Northern Crown'],
  yacht: ['Small Hours', 'Second Wind', 'Pippin', 'Long Way Round'],
  airliner: ['Norrland 402', 'Transpolar 17', 'Skerry Air 88', 'Norrland 219'],
  surveyDrone: ['Survey 12', 'Survey 31', 'Survey 7'],
};

export const MOVES = {
  /** Ticks between decisions for each actor. */
  think: 5,
  /** Hostiles that go home and actors that have done their part vanish beyond this range of the ship. */
  gone: 45000,
  /** Dead things stay this long for the view through the glass: falling and sinking. */
  fall: 60, sink: 40, struck: 5,
  followAstern: 900, circle: { air: 1200, surface: 900 },
  /** Fraction of the wind speed at which a drifting hull moves. */
  leeway: 0.035,
  /** Runaway drones start down at this range and hit within this range. Damage is a share of the victim's toughness. */
  collide: { descend: 1200, hit: 45, share: 0.55 },
  maxActors: 80,
};

export const RAID = {
  /** Without fresher news, raids follow the last known course for this long, seconds. */
  reckon: 150, errGrowth: 8, freshErr: 60, tipErr: 1500,
  /** Range at which a jamming ship gives itself away, and how rough that fix is. */
  beacon: 40000, beaconErr: 800,
  silent: 0.75, perNotch: 0.15, jamSignature: 1.5, rain: 0.25, fog: 0.3,
  /** Seconds unseen before being seen again is worth telling the player, and how often at most. */
  watchedAfter: 60, watchedEvery: 180,
  flee: { range: 3000, seconds: 25 },
  recon: { orbit: 7500 },
  /** Arrive this close to where the ship should be before starting to search in a widening circle. */
  /** Closer than this they see the ship with their own cameras, whatever a jammer does. */
  burnThrough: 1000,
  loiter: { dive: 1600, arrive: 700, searchMin: 900, searchGrow: 11, searchMax: 5200, hit: 14, diveSpeed: 82, baitPower: 0.12 },
  bomber: { release: 9000, blind: 4500, fresh: 45, gap: 4 },
  raider: { open: 1300, close: 500, gap: 2.6, breakAt: 0.4 },
  corvette: { near: 13500, far: 17000, gap: 42, fresh: 60, salvoAfter: 90, salvoRange: 9500, breakAt: 0.4 },
  jam: { orbit: 12000 },
  sub: { attack: 2600, gap: 9, volley: 2, evade: 260, deep: -110, scope: -16, hearBase: 3000, hearPerSpeed: 350, fears: 2600, hunts: 2, breakAt: 0.5 },
};

/** What a hit on the wrong ship costs. */
export const BLAME = { neutral: -40, friendly: -40 };
