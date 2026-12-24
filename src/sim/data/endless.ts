import type { ScenarioDef } from './scenario.ts';

/** Things of one family never come twice in a row, so the player is not asked the same question again. */
export type Family = 'look' | 'people' | 'cargo' | 'air' | 'sea' | 'fault' | 'weather';
export interface Happening {
  id: string; family: Family;
  /** Pressure from which it may happen, and how often compared with the others. */
  from: number; weight: number;
  /** Airframes that can deal with it. Without one of them left it is not asked for. */
  needs?: string[];
}

export const ENDLESS = {
  /** Pressure is minutes on watch divided by this. */
  perStep: 3.5,
  first: 6, second: 80,
  /** Seconds between two happenings, at no pressure and at full pressure. */
  gap: 135, gapFull: 68, full: 6,
  /** Weather and faults come on top of the work: the next call follows after this share of the usual wait. */
  aside: 0.45,
  /** Every so often it goes quiet and the fleet offers something. */
  lullEvery: 480, lull: 90, choose: 75,
  /** After full pressure repairs get slower by this share for each step, down to the floor. */
  tired: 0.1, tiredFloor: 0.5,
  /** Game hours that pass in an hour of play, so that night falls during a long watch. */
  clock: 15,
  score: { minute: 20, airframe: 15, crew: 5 },
} as const;

export const HAPPENINGS: Happening[] = [
  { id: 'stranger', family: 'look', from: 0, weight: 3, needs: ['scout', 'interceptor'] },
  { id: 'missing', family: 'look', from: 0, weight: 3, needs: ['scout'] },
  { id: 'veer', family: 'weather', from: 0.3, weight: 1 },
  { id: 'parts', family: 'cargo', from: 0.2, weight: 2, needs: ['lifter'] },
  { id: 'escort', family: 'cargo', from: 1.2, weight: 2, needs: ['interceptor', 'scout'] },
  { id: 'runaway', family: 'air', from: 0.9, weight: 2, needs: ['interceptor'] },
  { id: 'patient', family: 'people', from: 0.9, weight: 2, needs: ['lifter'] },
  { id: 'fault', family: 'fault', from: 1.2, weight: 2.4 },
  { id: 'raid', family: 'air', from: 2.6, weight: 4 },
  { id: 'sinking', family: 'people', from: 3, weight: 2.4, needs: ['lifter'] },
  { id: 'submarine', family: 'sea', from: 2, weight: 2.2, needs: ['subhunter'] },
  { id: 'front', family: 'weather', from: 3.2, weight: 1.6 },
  { id: 'fog', family: 'weather', from: 4, weight: 1 },
  { id: 'corvette', family: 'sea', from: 4.6, weight: 1.8, needs: ['strike'] },
  { id: 'jammed', family: 'air', from: 5.4, weight: 2.6 },
];

export const SHIPS = ['Tern Bay', 'Ardent Rose', 'Kittiwake', 'Holm Star', 'Vesla', 'Baltic Heron', 'Maren Lind', 'Port Ellis', 'Silver Gannet', 'Nordkap', 'Aster', 'Lady Quill', 'Osprey Light', 'Fjordane', 'Merlin Sound', 'Calder'];

export const ENDLESS_WATCH: ScenarioDef = {
  id: 'endless', name: 'Endless', minutes: 0, endless: true,
  blurb: 'One call after another, and every few minutes the pressure goes up a step. How long can you hold the watch?',
  env: { windFrom: 230, windSpeed: 13, seaState: 1, waveFrom: 235, hour: 15.5 },
  ship: { heading: 200, speed: 10 },
  power: { propulsion: 5, catapults: 4, charging: 4, sensors: 3, weapons: 0, life: 2 },
  capacitor: 1, confidence: 60,
  airgroup: [
    { type: 'scout', num: 1, spot: 'C1', spread: true, battery: 1 }, { type: 'scout', num: 3, spot: 'S2', battery: 0.8 },
    { type: 'interceptor', num: 4, spot: 'S1', battery: 1 }, { type: 'interceptor', num: 7, spot: 'H5', battery: 0.9 }, { type: 'interceptor', num: 9, spot: 'H6', battery: 0.7 },
    { type: 'lifter', num: 1, spot: 'HV1', battery: 0.95 }, { type: 'lifter', num: 2, spot: 'HV2', battery: 0.6 },
    { type: 'relay', num: 2, spot: 'A4', battery: 0.9 }, { type: 'strike', num: 1, spot: 'H1', battery: 0.9, loadout: 'antiship' },
    { type: 'subhunter', num: 1, spot: 'A3', battery: 0.9 }, { type: 'jammer', num: 1, spot: 'H3', battery: 0.9 }, { type: 'swarm', num: 1, spot: 'S3', battery: 0.95 },
  ],
  beats: [
    { id: 'open', when: [{ is: 'time', t: 0 }], do: [
      { do: 'say', level: 'info', from: 'Fleet', text: 'You have the watch until you are relieved, Halcyon. We do not know you yet, so show us. We will send you what comes up.' },
      { do: 'spawn', key: 'passer', kind: 'freighter', side: 'neutral', name: 'Corran Light', bearing: 300, range: 9000, heading: 120, speed: 11 },
    ] },
  ],
  win: { when: [], title: '' }, lose: [],
};
