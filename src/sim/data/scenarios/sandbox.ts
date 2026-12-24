import type { ScenarioDef } from '../scenario.ts';

/** Development deck: enough airframes to try everything, nothing that goes wrong by itself. */
export const SANDBOX: ScenarioDef = {
  id: 'sandbox', name: 'Alongside', blurb: 'A quiet deck to try things on. Nothing goes wrong by itself.', minutes: 0,
  env: { windFrom: 60, windSpeed: 14, seaState: 0.8, hour: 9 },
  ship: { heading: 0, speed: 10 },
  power: { propulsion: 4, catapults: 3, charging: 3, sensors: 2, weapons: 0, life: 2 },
  airgroup: [
    { type: 'scout', num: 3, spot: 'C1', spread: true }, { type: 'interceptor', num: 7, spot: 'S1' }, { type: 'relay', num: 2, spot: 'A5', battery: 0.6 },
    { type: 'interceptor', num: 12, spot: 'A4', battery: 0.3 }, { type: 'scout', num: 1, spot: 'H5' }, { type: 'interceptor', num: 9, spot: 'H6' },
    { type: 'interceptor', num: 4, spot: 'H8' }, { type: 'relay', num: 5, spot: 'H2' }, { type: 'lifter', num: 1, spot: 'HV1' },
  ],
  beats: [], win: { when: [], title: '' }, lose: [],
};
