import type { ScenarioDef } from '../scenario.ts';

/**
 * A dark ship, twelve people in rafts and somebody overhead who is looking for lights.
 *
 * Nothing can land on a dark deck and nothing finds a dark ship from far away. So the lamps go on
 * for the last half minute of every landing and off again. While the reconnaissance drones know
 * where the ship is, small flights of attackers follow. An interceptor drives a watcher off, a
 * course change in the dark loses him, and fog helps everybody who does not want to be seen.
 */
export const NIGHT_WATCH: ScenarioDef = {
  id: 'nightWatch', name: 'Night watch', minutes: 13,
  blurb: 'Twelve people are in rafts and somebody overhead is looking for your lamps. Keep the deck dark, and lit when somebody has to land on it.',
  env: { windFrom: 300, windSpeed: 13, seaState: 1.1, waveFrom: 290, rain: 0, fog: 0.05, hour: 23.2 },
  weather: [{ t: 360, over: 120, fog: 0.35 }, { t: 600, over: 90, fog: 0.05, windSpeed: 16 }],
  ship: { heading: 280, speed: 7, lights: 'dark' },
  power: { propulsion: 4, catapults: 3, charging: 4, sensors: 2, weapons: 0, life: 3 },
  capacitor: 0.9,
  airgroup: [
    { type: 'scout', num: 3, air: { x: 2600, y: 3200, phase: 'return' }, battery: 0.3 },
    { type: 'interceptor', num: 7, spot: 'C1', battery: 1, spread: true },
    { type: 'interceptor', num: 9, spot: 'S1', battery: 0.85 },
    { type: 'scout', num: 5, spot: 'S2', battery: 0.9 },
    { type: 'relay', num: 2, spot: 'A4', battery: 0.8 },
    { type: 'scout', num: 4, spot: 'H2', battery: 0.4 },
    { type: 'interceptor', num: 11, spot: 'H5', battery: 0.5 },
    { type: 'lifter', num: 1, spot: 'HV2', battery: 0.95 },
    { type: 'lifter', num: 2, spot: 'HV1', battery: 0.6 },
  ],
  beats: [
    { id: 'open', when: [{ is: 'time', t: 0 }], do: [
      { do: 'spawn', key: 'rafts', kind: 'survivors', side: 'neutral', name: 'Merle', bearing: 205, range: 8200, scatter: 2300, heading: 0, speed: 0, people: 12 },
      { do: 'spawn', key: 'wreck', kind: 'wreck', side: 'neutral', name: 'capsized hull', bearing: 215, range: 8600, scatter: 2200, heading: 0, speed: 0 },
      { do: 'spawn', key: 'ferry', kind: 'liner', side: 'neutral', name: 'Aurelia', bearing: 20, range: 9500, heading: 120, speed: 16 },
      { do: 'tasking', key: 'find', kind: 'search', title: 'Rafts in the dark', brief: 'The Merle went down an hour ago. Twelve people are in rafts somewhere in this circle, with small lamps. Find them.', target: 'rafts', area: { bearing: 205, range: 8200, r: 3000 }, seconds: 300, reward: 10, penalty: 40 },
      { do: 'say', level: 'warn', from: 'Fleet', text: 'Reconnaissance drones are out tonight, looking for you. If one of them finds you, attackers follow. They see a lit deck from ten kilometres, a dark one from five.' },
      { do: 'say', level: 'info', from: 'Deck', text: 'The deck is dark. S-03 is coming home and cannot land like that.' },
    ] },
    { id: 'eye', when: [{ is: 'time', t: 50 }], do: [{ do: 'tip', bearing: 70, range: 7600 }, { do: 'spawn', key: 'eye', kind: 'recon', side: 'hostile', bearing: 60, range: 17000, heading: 240, speed: 87 }] },
    { id: 'eyeOff', when: [{ is: 'time', t: 270 }], do: [{ do: 'retreat', key: 'eye' }] },
    { id: 'eyeBOff', when: [{ is: 'time', t: 570 }], do: [{ do: 'retreat', key: 'eyeB' }] },
    { id: 'eye2', when: [{ is: 'time', t: 370 }], do: [{ do: 'tip', bearing: 150, range: 7600 }, { do: 'spawn', key: 'eyeB', kind: 'recon', side: 'hostile', bearing: 150, range: 17000, heading: 330, speed: 87 }] },
    { id: 'found', when: [{ is: 'tasking', key: 'find', status: 'done' }], do: [
      { do: 'tasking', key: 'people', kind: 'rescue', title: 'Twelve in the rafts', brief: 'They are cold and will not last eight minutes. A lifter carries eight. Bring home at least eight.', target: 'rafts', seconds: 480, need: 8, reward: 25, penalty: 60 },
    ] },
    { id: 'attack', repeat: 110, when: [{ is: 'time', t: 75 }, { is: 'watched', seconds: 3, by: 'recon' }], do: [
      { do: 'raid', key: 'followers', kind: 'loiter', count: 4, bait: 0, bearing: 75, range: 13000, spread: 700 },
      { do: 'say', level: 'bad', from: 'Fleet', text: 'They have found you. Four hostile drones have turned towards you from the east, four minutes out.' },
    ] },
    { id: 'stranger', when: [{ is: 'time', t: 270 }], do: [
      { do: 'spawn', key: 'dark', kind: 'freighter', side: 'neutral', name: 'Corvina', bearing: 325, range: 9000, heading: 170, speed: 14, silent: true },
      { do: 'tasking', key: 'look', kind: 'identify', title: 'Ship without lights', brief: 'Something large comes down from the north-west without a lamp and does not answer. Find out who that is.', target: 'dark', seconds: 260, need: 6, reward: 10, penalty: 15 },
    ] },
    { id: 'known', when: [{ is: 'seen', key: 'dark' }], do: [{ do: 'say', level: 'info', from: 'Corvina', text: 'Sorry. We heard about the drones too and switched everything off.' }] },
    { id: 'fog', when: [{ is: 'time', t: 350 }], do: [{ do: 'say', level: 'info', from: 'Weather', text: 'Fog is coming up for four minutes. It hides you as well as them.' }] },
    { id: 'offer', when: [{ is: 'time', t: 100 }, { is: 'lights', to: 'dark' }, { is: 'sorties', tail: 'S-03', count: 1 }, { is: 'drone', tail: 'S-03', state: 'aboard' }], do: [
      { do: 'offerRule', def: { name: 'Lamps for landings', enabled: true, scope: { kind: 'ship', args: {} }, when: { kind: 'onFinal', args: {} }, ifs: [{ kind: 'night', args: {} }], then: [{ kind: 'lights', args: { to: 'landing' } }], cooldown: 0 } },
    ] },
  ],
  win: { title: 'Everybody out of the water', when: [{ is: 'atLeast', name: 'rescue:people', value: 12 }, { is: 'taskingsOver' }, { is: 'allAboard' }, { is: 'raidOver' }] },
  wins: [{ title: 'Eight or more saved', when: [{ is: 'tasking', key: 'people', status: 'done' }, { is: 'taskingsOver' }, { is: 'allAboard' }, { is: 'raidOver' }] }],
  lose: [
    { title: 'Nobody found the rafts', when: [{ is: 'tasking', key: 'find', status: 'failed' }] },
    { title: 'Too few came back', when: [{ is: 'tasking', key: 'people', status: 'failed' }] },
  ],
  coach: [
    { id: 'lamps', line: 'S-03 comes home to a dark deck. Switch the landing lights on.', anchor: null, gesture: 'click', when: [{ is: 'drone', tail: 'S-03', state: 'returning' }], done: [{ is: 'any', conds: [{ is: 'lights', to: 'landing' }, { is: 'lights', to: 'flood' }, { is: 'drone', tail: 'S-03', state: 'aboard' }] }] },
    { id: 'out', line: 'S-03 is down. Lamps out again, or they will find us.', anchor: null, gesture: 'click', when: [{ is: 'drone', tail: 'S-03', state: 'aboard' }], done: [{ is: 'any', conds: [{ is: 'lights', to: 'dark' }, { is: 'time', t: 240 }] }] },
  ],
};
