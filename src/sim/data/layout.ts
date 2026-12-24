import type { LiftId, SpotId, SystemId, Vec2 } from '../types.ts';

/** Ship frame, metres: x forward, y starboard, origin amidships. */
export const DECK = {
  x0: -84, x1: 84, y0: -27, y1: 27,
  /** Flight deck outline, clockwise from port quarter. */
  outline: [
    [-84, -15], [-72, -23.5], [-30, -25.5], [0, -27], [66, -27], [80, -20], [84, -14],
    [84, 12], [78, 24], [66, 27], [-78, 27], [-84, 23],
  ] as [number, number][],
  /** Metres above the waterline. */
  height: 16,
};

/** The hangar floor is this far below the flight deck. Heights aboard are measured from the flight deck. */
export const HANGAR_DROP = 8;

export const ISLAND = { x0: 2, x1: 26, y0: 18.5, y1: 27, height: 20 };

/** Landing strip centre line, stern to angled bow end. */
export const STRIP = {
  from: { x: -83, y: 3 } as Vec2, to: { x: 28, y: -17 } as Vec2,
  width: 14,
  /** Distance along the strip where the hook should catch, and where rollout ends. */
  touchdown: 24, stop: 90,
};

export const CATS = {
  C1: { from: { x: 34, y: -10 } as Vec2, to: { x: 83, y: -10 } as Vec2, width: 9 },
  C2: { from: { x: 34, y: 5 } as Vec2, to: { x: 83, y: 5 } as Vec2, width: 9 },
};

export const LIFTS: Record<LiftId, { x: number; y: number; l: number; w: number; big: boolean; name: string }> = {
  // Narrow enough for a scout to open its wings on catapult 2 beside it.
  L1: { x: 36, y: 19.6, l: 13, w: 11, big: false, name: 'Lift 1' },
  L2: { x: -12, y: 17, l: 18, w: 18, big: true, name: 'Lift 2' },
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
  park('A1', -75.4, 20.25, S, false), park('A2', -63.8, 20.25, S, false), park('A3', -52.2, 20.25, S, false),
  park('A4', -40.6, 20.25, S, true), park('A5', -29, 20.25, S, true),
  // The street, starboard bow. Last in, first out: a drone in S1 leaves only catapult 2 as the way to S2 and S3.
  park('S1', 50, 20, S, true), park('S2', 61.5, 20, S, true), park('S3', 73, 17, S, false),
  // Port bow. Reached across catapult 1 or the strip end, and under the path of a bolter.
  park('P1', 47, -20, P, false, 'Under the bolter path'), park('P2', 58.5, -20, P, false, 'Under the bolter path'),
  // In the junction. Handy, and pushes other traffic over the strip.
  park('J1', 8, 11.5, 0, false, 'Pushes traffic over the strip'), park('J2', 20.2, 11.5, 0, false, 'Pushes traffic over the strip'),
  { id: 'C1', level: 0, kind: 'cat', x: 38, y: -10, h: 0, charger: false, workshop: false, name: 'Catapult 1' },
  { id: 'C2', level: 0, kind: 'cat', x: 38, y: 5, h: 0, charger: false, workshop: false, name: 'Catapult 2' },
  { id: 'PAD', level: 0, kind: 'pad', x: 58, y: 5, h: 0, charger: false, workshop: false, name: 'Pad', note: 'Covers catapult 2' },
  { id: 'L1', level: 0, kind: 'lift', x: 36, y: 19.6, h: 0, charger: false, workshop: false, name: 'Lift 1' },
  { id: 'L2', level: 0, kind: 'lift', x: -12, y: 17, h: 0, charger: false, workshop: false, name: 'Lift 2' },
  // Hangar, port row. Each bay keeps clear of the bulkheads at -32 and 16, so a section still works
  // on its own with its doors shut.
  bay('H1', -62.6, -15.25, P, true, true), bay('H2', -50.6, -15.25, P, true, true), bay('H3', -38.6, -15.25, P, false, true),
  bay('H4', -25.4, -15.25, P, false, true), bay('H5', -13.8, -15.25, P, true, true), bay('H6', -2.2, -15.25, P, true, true),
  bay('H7', 9.4, -15.25, P, false, true), bay('H8', 22.6, -15.25, P, false, true), bay('H9', 34.6, -15.25, P, false, false),
  // Hangar, starboard row, around the lifts.
  bay('H10', 8, 17, S, false, false), bay('H11', 22.8, 17, S, false, false),
  { id: 'HV1', level: 1, kind: 'heavy', x: -41.5, y: 17, h: S, charger: true, workshop: true, name: 'Heavy bay 1' },
  { id: 'HV2', level: 1, kind: 'heavy', x: -60.5, y: 17, h: S, charger: true, workshop: true, name: 'Heavy bay 2' },
];

export const HANGAR = { x0: -70, x1: 50, y0: -22, y1: 26 };

/** Hangar bulkheads that shut across the whole width, by door id. */
export const BULKHEADS: { door: string; x: number; name: string }[] = [
  { door: 'HG1-HG2', x: -32, name: 'aft hangar door' }, { door: 'HG2-HG3', x: 16, name: 'forward hangar door' },
];

/** Where idle tow robots wait, two per level. */
export const BOT_HOMES: { level: 0 | 1; x: number; y: number; h: number }[] = [
  { level: 0, x: -0.6, y: 23, h: S }, { level: 0, x: 27.8, y: 22, h: S },
  { level: 1, x: 0, y: 21, h: S }, { level: 1, x: 28, y: 24, h: S },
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
  c('FD1', 'Deck aft', 0, -84, -27, -30, 27, 'deck', 0.35),
  c('FD2', 'Deck midships', 0, -30, -27, 30, 27, 'deck', 0.35),
  c('FD3', 'Deck forward', 0, 30, -27, 84, 27, 'deck', 0.35),
  c('HG1', 'Hangar aft', 1, -70, -22, -32, 26, 'hangar', 0.6),
  c('HG2', 'Hangar midships', 1, -32, -22, 16, 26, 'hangar', 0.6),
  c('HG3', 'Hangar forward', 1, 16, -22, 50, 26, 'hangar', 0.6),
  c('WKS', 'Workshop', 1, -82, -14, -70, 22, 'workshop', 0.7),
  c('SEN', 'Sensor room', 1, 50, -18, 64, 18, 'sensors', 0.4),
  c('CAT', 'Capacitor bank', 1, 64, -14, 80, 14, 'capacitors', 0.5),
  c('STG', 'Steering gear', 2, -80, -12, -66, 12, 'steering', 0.4),
  c('ENP', 'Engine room port', 2, -66, -20, -40, 0, 'engines', 0.7),
  c('ENS', 'Engine room starboard', 2, -66, 0, -40, 20, 'engines', 0.7),
  c('RCT', 'Reactor', 2, -40, -10, -22, 10, 'reactor', 0.3),
  c('PMP', 'Pump room', 2, -40, -22, -22, -10, 'pumps', 0.3),
  c('CHG', 'Charger room', 2, -40, 10, -22, 22, 'chargers', 0.6),
  c('MGA', 'Aft magazine', 2, -22, -22, -4, -2, 'magAft', 0.5),
  c('LIF', 'Life support', 2, -22, -2, -4, 22, 'life', 0.4),
  c('SCK', 'Sick bay', 2, -4, -22, 14, 0, 'sickbay', 0.4),
  c('OPS', 'Operations room', 2, -4, 0, 14, 22, 'ops', 0.4),
  c('QTR', 'Crew quarters', 2, 14, -20, 34, 20, 'quarters', 0.6),
  c('MGF', 'Forward magazine', 2, 34, -18, 50, 18, 'magFwd', 0.5),
  c('STR', 'Bow stores', 2, 50, -12, 74, 12, 'stores', 0.6),
];

/** Doors join two compartments. `ladder` doors join levels. */
export interface DoorDef { id: string; a: string; b: string; x: number; y: number; ladder: boolean }

const d = (a: string, b: string, x: number, y: number, ladder = false): DoorDef => ({ id: `${a}-${b}`, a, b, x, y, ladder });

export const DOORS: DoorDef[] = [
  // The flight deck is open: these two are not real doors and cannot be shut.
  d('FD1', 'FD2', -30, 10), d('FD2', 'FD3', 30, 10),
  d('WKS', 'HG1', -70, 0), d('HG1', 'HG2', -32, 0), d('HG2', 'HG3', 16, 0), d('HG3', 'SEN', 50, 0), d('SEN', 'CAT', 64, 0),
  d('STG', 'ENP', -66, -6), d('STG', 'ENS', -66, 6), d('ENP', 'ENS', -53, 0),
  d('ENP', 'RCT', -40, -5), d('ENS', 'RCT', -40, 5), d('ENP', 'PMP', -40, -15), d('ENS', 'CHG', -40, 15),
  d('PMP', 'RCT', -31, -10), d('CHG', 'RCT', -31, 10),
  d('PMP', 'MGA', -22, -15), d('CHG', 'LIF', -22, 15), d('RCT', 'LIF', -22, 4),
  d('MGA', 'LIF', -13, -2), d('MGA', 'SCK', -4, -12), d('LIF', 'OPS', -4, 11),
  d('SCK', 'OPS', 5, 0), d('SCK', 'QTR', 14, -10), d('OPS', 'QTR', 14, 10),
  d('QTR', 'MGF', 34, 0), d('MGF', 'STR', 50, 0),
  d('FD2', 'HG2', 0, 23, true), d('FD1', 'HG1', -69.6, 24.5, true), d('FD3', 'HG3', 44.2, 24.5, true),
  d('HG1', 'ENS', -51, 10, true), d('HG2', 'OPS', 0.5, 13, true), d('HG3', 'QTR', 28, -18, true), d('CAT', 'STR', 70, 0, true),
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
  { id: 'GP', name: 'Port gun', kind: 'gun', x: -34, y: -27, z: 1, arc: -90 * deg, half: 65 * deg, magazine: 'magAft' },
  { id: 'GS', name: 'Starboard gun', kind: 'gun', x: 30, y: 27, z: 1, arc: 90 * deg, half: 65 * deg, magazine: 'magFwd' },
  { id: 'LS', name: 'Laser turret', kind: 'laser', x: 14, y: 23, z: 22, arc: 0, half: 155 * deg, magazine: 'magFwd' },
  { id: 'VL', name: 'Interceptor cells', kind: 'sam', x: 72, y: -21, z: 0, arc: 0, half: 180 * deg, magazine: 'magFwd' },
  { id: 'SP', name: 'Port swarm rack', kind: 'swarm', x: 6, y: -27, z: -1, arc: -90 * deg, half: 55 * deg, magazine: 'magAft' },
  { id: 'SS', name: 'Starboard swarm rack', kind: 'swarm', x: -22, y: 27, z: -1, arc: 90 * deg, half: 55 * deg, magazine: 'magAft' },
  { id: 'RG', name: 'Railgun', kind: 'rail', x: 82, y: -2, z: -2, arc: 0, half: 12 * deg, magazine: 'magFwd' },
  { id: 'DC', name: 'Decoy launchers', kind: 'decoy', x: 26, y: 24, z: 6, arc: 0, half: 180 * deg, magazine: 'magFwd' },
];
