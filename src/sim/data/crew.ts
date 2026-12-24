import type { CrewTask, TeamKind } from '../types.ts';

/** Sixty people in twelve teams. `home` is where a team waits, `post` the job it does when nothing is wrong. */
export interface TeamDef { id: number; kind: TeamKind; callsign: string; size: number; home: string; post: CrewTask }
const t = (id: number, kind: TeamKind, callsign: string, size: number, home: string, post: CrewTask = { kind: 'standby' }): TeamDef => ({ id, kind, callsign, size, home, post });
export const TEAMS: TeamDef[] = [
  t(1, 'deck', 'Deck 1', 6, 'FD2', { kind: 'handle', level: 0 }), t(2, 'deck', 'Deck 2', 6, 'FD3', { kind: 'handle', level: 0 }), t(3, 'deck', 'Deck 3', 6, 'HG2', { kind: 'handle', level: 1 }),
  t(4, 'repair', 'Repair 1', 5, 'WKS'), t(5, 'repair', 'Repair 2', 5, 'HG2'), t(6, 'repair', 'Repair 3', 5, 'QTR'),
  t(7, 'engineering', 'Engineers 1', 5, 'RCT', { kind: 'man', comp: 'RCT' }), t(8, 'engineering', 'Engineers 2', 5, 'PMP', { kind: 'man', comp: 'PMP' }),
  t(9, 'medical', 'Medics 1', 4, 'SCK', { kind: 'man', comp: 'SCK' }), t(10, 'medical', 'Medics 2', 4, 'SCK', { kind: 'man', comp: 'SCK' }),
  t(11, 'operations', 'Ops 1', 5, 'OPS', { kind: 'man', comp: 'OPS' }), t(12, 'operations', 'Ops 2', 4, 'OPS', { kind: 'man', comp: 'OPS' }),
];
export const KIND_NAME: Record<TeamKind, string> = { deck: 'deck', repair: 'repair', engineering: 'engineering', medical: 'medical', operations: 'operations' };

export const FIRST = ['Ana', 'Tomas', 'Ines', 'Karim', 'Freya', 'Owen', 'Mei', 'Luca', 'Nadia', 'Piotr', 'Sana', 'Jonas', 'Amara', 'Felix', 'Rosa', 'Idris', 'Hana', 'Marek', 'Lena', 'Diego', 'Priya', 'Callum', 'Yuki', 'Greta', 'Samir', 'Elsa', 'Kofi', 'Marta', 'Henrik', 'Zoe', 'Arjun', 'Nell', 'Viktor', 'Leila', 'Bram', 'Tess'];
export const LAST = ['Reyes', 'Novak', 'Haddad', 'Lindqvist', 'Okafor', 'Marsh', 'Tanaka', 'Rossi', 'Varga', 'Kowalski', 'Mensah', 'Brandt', 'Silva', 'Doyle', 'Petrov', 'Aziz', 'Holm', 'Castillo', 'Fraser', 'Sato', 'Weiss', 'Iyer', 'Moreau', 'Kaya', 'Duarte', 'Byrne', 'Eriksen', 'Popescu', 'Quinn', 'Achebe', 'Lund', 'Ferreira', 'Nowicki', 'Hale', 'Serrano', 'Vance', 'Ozturk', 'Penrose', 'Bakker', 'Yilmaz', 'Garnier'];

export const WALK = {
  /** On the way to trouble, and otherwise. */
  run: 2.8, walk: 1.5,
  /** Seconds at a ladder, and to get through a shut door. */
  ladder: 3, shut: 2,
  /** Full smoke and water take away this share of the pace, a stretcher this much. */
  smoke: 0.55, water: 0.6, carry: 0.35,
  /** Seconds a route is willing to go round to avoid a full fire, smoke or water. */
  avoidFire: 240, avoidSmoke: 40, avoidWater: 80,
};

/** How good each kind is at a job, 1 is trained and equipped for it. 0 cannot do it. */
export const SKILL: Record<'firefight' | 'patch' | 'fix' | 'treat', Record<TeamKind, number>> = {
  firefight: { repair: 1, deck: 0.7, engineering: 0.7, medical: 0.3, operations: 0.35 },
  patch: { repair: 1, engineering: 0.8, deck: 0.5, medical: 0.25, operations: 0.3 },
  fix: { repair: 1, engineering: 1.1, deck: 0.4, medical: 0.15, operations: 0.3 },
  treat: { medical: 1, repair: 0.35, deck: 0.35, engineering: 0.35, operations: 0.35 },
};
/** Share of smoke and heat that gets through what they wear. */
export const GEAR: Record<TeamKind, number> = { repair: 0.35, deck: 0.7, engineering: 0.6, medical: 0.5, operations: 1 };

export const WORKING = {
  /** Fire put out per second by a full, fresh, trained team. */
  hose: 0.0081,
  /** Hole closed per second. */
  patch: 0.00013,
  /** Machinery repaired per second, and deck gear and robots. */
  fix: 0.0034, gear: 0.006,
  /** Too much smoke or water to repair anything. */
  fixSmoke: 0.5, fixWater: 0.3,
  /** Without the bow stores spare parts run short. */
  noSpares: 0.6,
  /** What burnt out completely comes back to this. */
  patchedUp: 0.5,
};

export const TIRED = {
  /** Fatigue per second. Negative is rest. */
  firefight: 0.0026, patch: 0.0022, fix: 0.0011, treat: 0.0009, reload: 0.0009, walk: 0.0004, handle: 0.00016, man: 0.0001, standby: -0.0004, rest: -0.004,
  /** Resting anywhere but the crew quarters. */
  elsewhere: 0.4,
  /** Life support below 2 notches: everything tires twice as much. */
  stale: 2,
  /** Work suffers above this, down to `worst` at full fatigue. */
  from: 0.35, worst: 0.45,
  /** They ask to be relieved, and go back when rested. */
  relieve: 0.8, rested: 0.3,
};

export const HURT = {
  /** Chance per person and second in a full fire (goes with the cube), in full smoke above `smokeFrom`, under water. */
  fire: 0.006, smoke: 0.0013, smokeFrom: 0.45, water: 0.03, waterFrom: 0.85, faint: 0.03,
  /** Seconds a wounded one has, from and to. Fire, smoke and water around them take them faster. */
  bleed: [200, 330] as const, fireBleed: 5, smokeBleed: 1.2, waterBleed: 8, airBleed: 12,
  /** Seconds to get one onto a stretcher, and seconds in bed with a medical team at hand. */
  lift: 10, bed: 110, alone: 0.3,
  stretcher: 0.4,
  /** Extra seconds lost per second at which a place counts as harmful: their own team brings them out before it goes on. */
  harmful: 0.45,
};

/** How the forecast sees the crew. */
export const AHEAD = {
  /** Seconds a team is away from the hose for each of its people it has to bring out. */
  pull: 24,
  /** Look again for a team for a fire nobody is on, seconds. */
  again: 10,
};

/** What the crew does by itself, and when it holds back. */
export const JUDGE = {
  every: 10,
  /** Nobody is sent into this unless the player says so. */
  fire: 0.82, water: 0.75, air: 0.3,
  /** Fire in the room at which people leave their usual work: deck, hangar, below. Nobody goes back to a post before it is workable. */
  leave: [0.55, 0.32, 0.15], smoke: 0.55, wet: 0.45,
  /** Seconds after a fire is noticed until the first team is told. The player gets the first word. */
  react: 4,
};
