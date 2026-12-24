import type { ScenarioDef } from '../scenario.ts';

/**
 * Waves of hostile drones, one dead catapult and a fire below that creeps towards the aft magazine.
 *
 * Nothing on the hull shoots: the interceptors are the defence. Each of them has four darts and four
 * and a half minutes of battery, so the real fight is on deck. One catapult, one strip and one wind have to
 * bring some down, charge them and put others up before the next wave. What gets through burns.
 */
export const SATURATION: ScenarioDef = {
  id: 'saturation', name: 'Saturation', minutes: 15,
  blurb: 'Three waves of hostile drones are coming, one catapult is dead and something is burning below. Keep fighters in the air and the fire away from the magazine.',
  env: { windFrom: 55, windSpeed: 18, seaState: 1.4, waveFrom: 60, rain: 0, fog: 0, hour: 17 },
  weather: [{ t: 360, over: 180, windFrom: 80, windSpeed: 20 }],
  ship: { heading: 45, speed: 8 },
  power: { propulsion: 4, catapults: 4, charging: 5, sensors: 3, weapons: 0, life: 2 },
  capacitor: 1,
  airgroup: [
    { type: 'interceptor', num: 4, air: { x: 900, y: 2600, phase: 'station' }, battery: 0.62, mission: { kind: 'patrol', x: 1800, y: 2600, r: 1500 } },
    { type: 'interceptor', num: 11, air: { x: 2400, y: 900, phase: 'station' }, battery: 0.8, mission: { kind: 'patrol', x: 2800, y: 1200, r: 1500 } },
    { type: 'interceptor', num: 7, spot: 'C2', battery: 1 },
    { type: 'interceptor', num: 9, spot: 'S1', battery: 0.7 },
    { type: 'interceptor', num: 12, spot: 'H5', battery: 0.35 },
    { type: 'scout', num: 3, spot: 'S2', battery: 0.9 },
    { type: 'relay', num: 2, spot: 'A4', battery: 0.8 },
    { type: 'strike', num: 1, spot: 'H2', battery: 0.9, loadout: 'antiship' },
  ],
  beats: [
    { id: 'open', when: [{ is: 'time', t: 0 }], do: [
      { do: 'catapult', id: 'C1', health: 0, wrecked: true },
      { do: 'say', level: 'bad', from: 'Fleet', text: 'Hostile drones have found you. The first ones come from the north-east in about five minutes, more behind them.' },
      { do: 'say', level: 'warn', from: 'Deck', text: 'The track of catapult 1 is bent. That is a job for the yard. Everything goes off catapult 2.' },
      { do: 'spawn', key: 'freighter', kind: 'freighter', side: 'neutral', name: 'Halden Trader', bearing: 150, range: 9500, heading: 40, speed: 13 },
    ] },
    { id: 'fire', when: [{ is: 'time', t: 45 }], do: [
      { do: 'damage', comp: 'CHG', fire: 0.4, smoke: 0.3, health: 0.8, text: 'A battery has caught fire in the charger room. The aft magazine is two doors away.' },
    ] },
    { id: 'airliner', when: [{ is: 'time', t: 110 }], do: [
      { do: 'spawn', key: 'airliner', kind: 'airliner', side: 'neutral', bearing: 350, range: 27000, heading: 150, speed: 390 },
      { do: 'say', level: 'info', from: 'Sensors', text: 'There is an airline route through here. Not everything that flies is an enemy.' },
    ] },
    { id: 'wave1', when: [{ is: 'time', t: 30 }], do: [{ do: 'raid', key: 'one', kind: 'loiter', count: 4, bait: 0, bearing: 40, range: 15000, spread: 900 }] },
    { id: 'heads1', when: [{ is: 'time', t: 200 }], do: [{ do: 'say', level: 'warn', from: 'Fleet', text: 'First wave a minute and a half out, four of them, from the north-east.' }] },
    { id: 'wave2', when: [{ is: 'time', t: 205 }], do: [
      { do: 'raid', key: 'two', kind: 'loiter', count: 4, bait: 1, bearing: 25, range: 15000, spread: 900 },
      { do: 'raid', key: 'twoB', kind: 'loiter', count: 3, bait: 1, bearing: 120, range: 15500, spread: 900 },
    ] },
    { id: 'heads2', when: [{ is: 'time', t: 345 }], do: [{ do: 'say', level: 'warn', from: 'Fleet', text: 'Second wave in two minutes, seven in two groups: north-east and south-east. Some of them are decoys without a charge.' }] },
    { id: 'wave3', when: [{ is: 'time', t: 380 }], do: [
      { do: 'spawn', key: 'jammer', kind: 'jamDrone', side: 'hostile', bearing: 75, range: 24000, heading: 255, speed: 97 },
      { do: 'raid', key: 'three', kind: 'loiter', count: 8, bait: 2, bearing: 75, range: 15500, spread: 700 },
    ] },
    { id: 'heads3', when: [{ is: 'time', t: 520 }], do: [{ do: 'say', level: 'bad', from: 'Fleet', text: 'Last wave in two minutes, eight from the east, and something with them that jams radio and radar.' }] },
    { id: 'corvette', when: [{ is: 'time', t: 510 }], do: [
      { do: 'spawn', key: 'corvette', kind: 'corvette', side: 'hostile', bearing: 95, range: 20500, heading: 275, speed: 26 },
      { do: 'tasking', key: 'ship', kind: 'strike', title: 'Hostile corvette', brief: 'She brought the drones and has missiles of her own. K-01 can drive her off if it gets into the air before she is in range.', target: 'corvette', seconds: 0, reward: 15, penalty: 10 },
    ] },
  ],
  win: { title: 'Still afloat', when: [{ is: 'time', t: 900 }, { is: 'raidOver' }, { is: 'allAboard' }] },
  wins: [{ title: 'Afloat, just about', when: [{ is: 'time', t: 1050 }, { is: 'raidOver' }] }],
  lose: [],
};
