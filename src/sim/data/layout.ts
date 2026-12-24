import type { LiftId, SpotId, SystemId, Vec2 } from '../types.ts';

/** Ship frame, metres: x forward, y starboard, origin amidships. 220 m long, 54 m across the deck. */
export const DECK = {
  x0: -110, x1: 110, y0: -27, y1: 27,
  /** Flight deck outline, clockwise from port quarter. */
  outline: [
    [-110, -15], [-96, -23.5], [-40, -25.5], [0, -27], [88, -27], [104, -20], [110, -13],
    [110, 11], [103, 23], [88, 27], [-103, 27], [-110, 23],
  ] as [number, number][],
  /** Metres above the waterline. */
  height: 16,
};

/** Hull below the flight deck, seen from above: hangar level, then engineering level. For drawing. */
export const HULL_LINES: Record<1 | 2, [number, number][]> = {
  1: [[-109, -14.5], [-96, -22], [62, -22], [80, -19], [96, -14.5], [107, -5], [110, 0], [107, 5], [96, 14.5], [80, 19], [66, 26], [-96, 26], [-109, 22]],
  2: [[-108, -13], [-92, -21.5], [56, -21], [78, -15], [97, -12.6], [107, -3], [110, 0], [107, 3], [97, 12.6], [78, 15], [56, 21], [-30, 22.6], [-92, 21.5], [-108, 13]],
};

/** The hangar floor is this far below the flight deck. Heights aboard are measured from the flight deck. */
export const HANGAR_DROP = 8;

export const ISLAND = { x0: 8, x1: 32, y0: 18.5, y1: 27, height: 20 };

/** Landing strip centre line, stern to angled bow end. */
export const STRIP = {
  from: { x: -109, y: 4 } as Vec2, to: { x: 34, y: -19 } as Vec2,
  width: 14,
  /** Distance along the strip where the hook should catch, and where rollout ends. */
  touchdown: 30, stop: 108,
};

export const CATS = {
  C1: { from: { x: 40, y: -10 } as Vec2, to: { x: 108, y: -10 } as Vec2, width: 9 },
  C2: { from: { x: 40, y: 5 } as Vec2, to: { x: 108, y: 5 } as Vec2, width: 9 },
};

export const LIFTS: Record<LiftId, { x: number; y: number; l: number; w: number; big: boolean; name: string }> = {
  // Narrow enough for a scout to open its wings on catapult 2 beside it.
  L1: { x: 42, y: 19.6, l: 13, w: 11, big: false, name: 'Lift 1' },
  L2: { x: -20, y: 17, l: 18, w: 18, big: true, name: 'Lift 2' },
};

export type SpotKind = 'park' | 'cat' | 'pad' | 'lift' | 'bay' | 'heavy';

export interface SpotDef {
  id: SpotId; level: 0 | 1; kind: SpotKind; x: number; y: number; h: number;
  charger: boolean;
  /** Where loadouts can be changed and airframes repaired. */
  workshop: boolean;
  name: string; note?: string;
}

const park = (id: string, x: number, y: number, h: number, charger: boolean, note?: string): SpotDef =>
  ({ id, level: 0, kind: 'park', x, y, h, charger, workshop: false, name: id, ...(note ? { note } : {}) });
const bay = (id: string, x: number, y: number, h: number, charger: boolean, workshop: boolean): SpotDef =>
  ({ id, level: 1, kind: 'bay', x, y, h, charger, workshop, name: id });

const S = -Math.PI / 2, P = Math.PI / 2;

export const SPOTS: SpotDef[] = [
  // Aft park, starboard quarter. A1 to A3 foul the strip when the row ahead of them is full.
  park('A1', -100.5, 20.25, S, false), park('A2', -86.5, 20.25, S, false), park('A3', -72.5, 20.25, S, false),
  park('A4', -58.5, 20.25, S, true), park('A5', -44.5, 20.25, S, true),
  // The street, starboard bow. Last in, first out: a drone in S1 leaves only catapult 2 as the way to S2 and S3.
  park('S1', 56, 20, S, true), park('S2', 70, 20, S, true), park('S3', 88, 17, S, false),
  // Port bow. Reached across catapult 1 or the strip end, and under the path of a bolter.
  park('P1', 53, -20, P, false, 'Under the bolter path'), park('P2', 67, -20, P, false, 'Under the bolter path'),
  // In the junction. Handy, and pushes other traffic over the strip.
  park('J1', 13.5, 8, 0, false, 'Pushes traffic over the strip'), park('J2', 26.5, 8, 0, false, 'Pushes traffic over the strip'),
  { id: 'C1', level: 0, kind: 'cat', x: 44, y: -10, h: 0, charger: false, workshop: false, name: 'Catapult 1' },
  { id: 'C2', level: 0, kind: 'cat', x: 44, y: 5, h: 0, charger: false, workshop: false, name: 'Catapult 2' },
  { id: 'PAD', level: 0, kind: 'pad', x: 64, y: 5, h: 0, charger: false, workshop: false, name: 'Pad', note: 'Covers catapult 2' },
  { id: 'L1', level: 0, kind: 'lift', x: 42, y: 19.6, h: 0, charger: false, workshop: false, name: 'Lift 1' },
  { id: 'L2', level: 0, kind: 'lift', x: -20, y: 17, h: 0, charger: false, workshop: false, name: 'Lift 2' },
  // Hangar, port row. Each bay keeps clear of the bulkheads at -42 and 14, so a section still works
  // on its own with its doors shut.
  bay('H1', -84, -15.25, P, true, true), bay('H2', -69, -15.25, P, true, true), bay('H3', -54, -15.25, P, false, true),
  bay('H4', -35, -15.25, P, false, true), bay('H5', -21, -15.25, P, true, true), bay('H6', -7, -15.25, P, true, true),
  bay('H7', 7, -15.25, P, false, true), bay('H8', 23, -15.25, P, false, true), bay('H9', 38.5, -15.25, P, false, false), bay('H12', 54, -15.25, P, false, false),
  // Hangar, starboard row, around the lifts.
  bay('H10', 6.4, 17, S, false, false), bay('H11', 24, 17, S, false, false),
  { id: 'HV1', level: 1, kind: 'heavy', x: -52, y: 17, h: S, charger: true, workshop: true, name: 'Heavy bay 1' },
  { id: 'HV2', level: 1, kind: 'heavy', x: -74, y: 17, h: S, charger: true, workshop: true, name: 'Heavy bay 2' },
];

export const HANGAR = { x0: -94, x1: 62, y0: -22, y1: 26 };

/** Hangar bulkheads that shut across the whole width, by door id. */
export const BULKHEADS: { door: string; x: number; name: string }[] = [
  { door: 'HG1-HG2', x: -42, name: 'aft hangar door' }, { door: 'HG2-HG3', x: 14, name: 'forward hangar door' },
];

/** Where idle tow robots wait, two per level. */
export const BOT_HOMES: { level: 0 | 1; x: number; y: number; h: number }[] = [
  { level: 0, x: -0.6, y: 23, h: S }, { level: 0, x: 33.8, y: 22, h: S },
  { level: 1, x: 0, y: 21, h: S }, { level: 1, x: 31.5, y: 24, h: S },
];

// ---------------------------------------------------------------- compartments

export interface CompDef {
  id: string; name: string; level: 0 | 1 | 2;
  x0: number; y0: number; x1: number; y1: number;
  system: SystemId;
  /** 0..1, how eagerly it burns. */
  fuel: number;
}

const c = (id: string, name: string, level: 0 | 1 | 2, x0: number, y0: number, x1: number, y1: number, system: SystemId, fuel: number): CompDef =>
  ({ id, name, level, x0, y0, x1, y1, system, fuel });

export const COMPS: CompDef[] = [
  c('FD1', 'Deck aft', 0, -110, -27, -38, 27, 'deck', 0.35),
  c('FD2', 'Deck midships', 0, -38, -27, 38, 27, 'deck', 0.35),
  c('FD3', 'Deck forward', 0, 38, -27, 110, 27, 'deck', 0.35),
  c('HG1', 'Hangar aft', 1, -94, -22, -42, 26, 'hangar', 0.6),
  c('HG2', 'Hangar midships', 1, -42, -22, 14, 26, 'hangar', 0.6),
  c('HG3', 'Hangar forward', 1, 14, -22, 62, 26, 'hangar', 0.6),
  c('WKS', 'Workshop', 1, -108, -14, -94, 22, 'workshop', 0.7),
  c('SEN', 'Sensor room', 1, 62, -18, 78, 18, 'sensors', 0.4),
  c('CAT', 'Capacitor bank', 1, 78, -14, 100, 14, 'capacitors', 0.5),
  c('STG', 'Steering gear', 2, -106, -12, -88, 12, 'steering', 0.4),
  c('ENP', 'Engine room port', 2, -88, -20, -54, 0, 'engines', 0.7),
  c('ENS', 'Engine room starboard', 2, -88, 0, -54, 20, 'engines', 0.7),
  c('RCT', 'Reactor', 2, -54, -10, -30, 10, 'reactor', 0.3),
  c('PMP', 'Pump room', 2, -54, -22, -30, -10, 'pumps', 0.3),
  c('CHG', 'Charger room', 2, -54, 10, -30, 22, 'chargers', 0.6),
  c('MGA', 'Aft magazine', 2, -30, -22, -6, -2, 'magAft', 0.5),
  c('LIF', 'Life support', 2, -30, -2, -6, 22, 'life', 0.4),
  c('SCK', 'Sick bay', 2, -6, -22, 18, 0, 'sickbay', 0.4),
  c('OPS', 'Operations room', 2, -6, 0, 18, 22, 'ops', 0.4),
  c('QTR', 'Crew quarters', 2, 18, -20, 44, 20, 'quarters', 0.6),
  c('MGF', 'Forward magazine', 2, 44, -18, 66, 18, 'magFwd', 0.5),
  c('STR', 'Bow stores', 2, 66, -12, 96, 12, 'stores', 0.6),
];

/** Doors join two compartments. `ladder` doors join levels. */
export interface DoorDef { id: string; a: string; b: string; x: number; y: number; ladder: boolean }

const d = (a: string, b: string, x: number, y: number, ladder = false): DoorDef => ({ id: `${a}-${b}`, a, b, x, y, ladder });

/** Where teams wait on the flight deck: clear of the strip, the catapults, the lifts and every parking spot. */
export const DECK_POSTS: Record<string, Vec2[]> = {
  FD1: [{ x: -40, y: 8 }, { x: -77, y: -17 }, { x: -93, y: -15.5 }, { x: -62, y: -18.5 }],
  FD2: [{ x: -2, y: 13 }, { x: -36, y: 9 }, { x: -1, y: 5 }, { x: 0, y: 20.5 }],
  FD3: [{ x: 82, y: -21.5 }, { x: 100, y: 16.5 }, { x: 80, y: 23 }, { x: 88, y: -21 }],
};

export const DOORS: DoorDef[] = [
  // The flight deck is open: these two are not real doors and cannot be shut.
  d('FD1', 'FD2', -38, 10), d('FD2', 'FD3', 38, 10),
  d('WKS', 'HG1', -94, 0), d('HG1', 'HG2', -42, 0), d('HG2', 'HG3', 14, 0), d('HG3', 'SEN', 62, 0), d('SEN', 'CAT', 78, 0),
  d('STG', 'ENP', -88, -6), d('STG', 'ENS', -88, 6), d('ENP', 'ENS', -71, 0),
  d('ENP', 'RCT', -54, -5), d('ENS', 'RCT', -54, 5), d('ENP', 'PMP', -54, -15), d('ENS', 'CHG', -54, 15),
  d('PMP', 'RCT', -42, -10), d('CHG', 'RCT', -42, 10),
  d('PMP', 'MGA', -30, -15), d('CHG', 'LIF', -30, 15), d('RCT', 'LIF', -30, 4),
  d('MGA', 'LIF', -18, -2), d('MGA', 'SCK', -6, -12), d('LIF', 'OPS', -6, 11),
  d('SCK', 'OPS', 6, 0), d('SCK', 'QTR', 18, -10), d('OPS', 'QTR', 18, 10),
  d('QTR', 'MGF', 44, 0), d('MGF', 'STR', 66, 0),
  d('FD2', 'HG2', 0, 23, true), d('FD1', 'HG1', -93, 24.5, true), d('FD3', 'HG3', 50.3, 24.5, true),
  d('HG1', 'ENS', -63, 10, true), d('HG2', 'OPS', 0.5, 13, true), d('HG3', 'QTR', 31, -18, true), d('CAT', 'STR', 86, 0, true),
];

// ---------------------------------------------------------------- weapon mounts

export interface MountDef {
  id: string; name: string; kind: 'gun' | 'laser' | 'sam' | 'swarm' | 'rail' | 'decoy';
  x: number; y: number; z: number;
  /** Centre of the firing arc and half-width, ship frame. */
  arc: number; half: number;
  magazine: 'magFwd' | 'magAft';
}

const deg = Math.PI / 180;
export const MOUNTS: MountDef[] = [
  { id: 'GP', name: 'Port gun', kind: 'gun', x: -46, y: -27, z: 1, arc: -90 * deg, half: 65 * deg, magazine: 'magAft' },
  { id: 'GS', name: 'Starboard gun', kind: 'gun', x: 34, y: 27, z: 1, arc: 90 * deg, half: 65 * deg, magazine: 'magFwd' },
  { id: 'LS', name: 'Laser turret', kind: 'laser', x: 20, y: 23, z: 22, arc: 0, half: 155 * deg, magazine: 'magFwd' },
  { id: 'VL', name: 'Interceptor cells', kind: 'sam', x: 82, y: -21, z: 0, arc: 0, half: 180 * deg, magazine: 'magFwd' },
  { id: 'SP', name: 'Port swarm rack', kind: 'swarm', x: 8, y: -27, z: -1, arc: -90 * deg, half: 55 * deg, magazine: 'magAft' },
  { id: 'SS', name: 'Starboard swarm rack', kind: 'swarm', x: -33, y: 27, z: -1, arc: 90 * deg, half: 55 * deg, magazine: 'magAft' },
  { id: 'RG', name: 'Railgun', kind: 'rail', x: 108, y: -2, z: -2, arc: 0, half: 12 * deg, magazine: 'magFwd' },
  { id: 'DC', name: 'Decoy launchers', kind: 'decoy', x: 32, y: 24, z: 6, arc: 0, half: 180 * deg, magazine: 'magFwd' },
];
