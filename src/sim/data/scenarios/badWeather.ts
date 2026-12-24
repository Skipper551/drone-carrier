import type { ScenarioDef } from '../scenario.ts';

/**
 * A missing trawler, two heavy lifters of which one is broken, and a cold front nine minutes away.
 *
 * The weather is a front coming through from the west. Ahead of it the wind blows from the south and
 * rises, with rain. It passes within a minute and a half: the wind goes round to the west, hard and
 * in gusts, and the rain stops. The old sea keeps running from the south, so afterwards there is no
 * course that is good for everything. Into the wind she rolls, into the sea she has the wind across
 * the deck. Drones that land on the wires want wind over the bow. Lifters want little wind over the
 * pad, and get it when she runs before it. Later the wind drops and the waves stay.
 */
export const BAD_WEATHER: ScenarioDef = {
  id: 'badWeather', name: 'Bad weather', minutes: 15,
  blurb: 'A trawler is missing with fourteen aboard and a front is coming in. Find her, fetch them, get everybody back on deck before the sea makes that hard.',
  env: { windFrom: 200, windSpeed: 21, seaState: 2.2, waveFrom: 205, rain: 0.25, fog: 0.35, hour: 14 },
  weather: [
    { t: 120, over: 100, windFrom: 192, windSpeed: 26, seaState: 3, rain: 0.8 },
    { t: 280, over: 140, windSpeed: 31, seaState: 4 },
    { t: 560, over: 80, windFrom: 285, windSpeed: 38, seaState: 5.6, rain: 0.1, fog: 0 },
    { t: 780, over: 120, windSpeed: 30, seaState: 4.8 },
  ],
  ship: { heading: 215, speed: 10 },
  power: { propulsion: 6, catapults: 3, charging: 3, sensors: 2, weapons: 0, life: 3 },
  capacitor: 0.9,
  airgroup: [
    { type: 'scout', num: 3, spot: 'C1', spread: true },
    { type: 'relay', num: 2, spot: 'A4', battery: 0.62 },
    { type: 'interceptor', num: 7, spot: 'S1', battery: 0.9 },
    { type: 'scout', num: 5, spot: 'S2', battery: 0.75 },
    { type: 'relay', num: 4, spot: 'H2', battery: 0.35 },
    { type: 'lifter', num: 1, spot: 'HV2', battery: 0.84 },
    { type: 'lifter', num: 2, spot: 'HV1', battery: 0.8, hull: 0.4 },
  ],
  beats: [
    { id: 'open', when: [{ is: 'time', t: 0 }], do: [
      { do: 'spawn', key: 'trawler', kind: 'trawler', side: 'neutral', name: 'Sanna Vik', bearing: 240, range: 12500, scatter: 3400, heading: 200, speed: 0, orders: 'drift', silent: true, people: 14 },
      { do: 'spawn', key: 'petrel', kind: 'trawler', side: 'neutral', name: 'Grey Petrel', bearing: 240, range: 12500, scatter: 4200, heading: 60, speed: 3, silent: true },
      { do: 'spawn', key: 'box', kind: 'wreck', side: 'neutral', name: 'drifting container', bearing: 240, range: 11500, scatter: 4000, heading: 0, speed: 0 },
      { do: 'spawn', key: 'liner', kind: 'liner', side: 'neutral', name: 'Solveig', bearing: 75, range: 7500, heading: 300, speed: 9, people: 1 },
      { do: 'tasking', key: 'find', kind: 'search', title: 'Trawler missing', brief: 'The Sanna Vik, fourteen aboard, has not answered for four hours. She was fishing in this circle. Find her.', target: 'trawler', area: { bearing: 240, range: 12500, r: 4200 }, seconds: 560, reward: 10, penalty: 40 },
      { do: 'say', level: 'warn', from: 'Weather', text: 'A front comes through in nine minutes. Until then 31 knots from the south and four metre waves. After it 38 knots from the west.' },
    ] },
    { id: 'lifter', when: [{ is: 'time', t: 45 }], do: [{ do: 'say', level: 'info', from: 'Workshop', text: 'L-02 has a cracked rotor arm, hull 40 percent. Ninety seconds to repair. It takes eight people, like L-01.' }] },
    { id: 'petrel', when: [{ is: 'seen', key: 'petrel' }], do: [{ do: 'say', level: 'info', from: 'Grey Petrel', text: 'You startled us. Our radio is out. We are all well, and we have not seen the Sanna Vik.' }] },
    { id: 'box', when: [{ is: 'seen', key: 'box' }], do: [{ do: 'say', level: 'info', from: 'Air', text: 'That is only a drifting container.' }] },
    { id: 'beacon', when: [{ is: 'time', t: 330 }, { is: 'tasking', key: 'find', status: 'active' }], do: [{ do: 'narrow', key: 'find', r: 1700 }] },
    { id: 'found', when: [{ is: 'tasking', key: 'find', status: 'done' }], do: [
      { do: 'tasking', key: 'crew', kind: 'rescue', title: 'Fourteen people', brief: 'She is taking water and will not last past eleven and a half minutes. A lifter carries eight. Bring home at least ten.', target: 'trawler', seconds: 0, need: 10, reward: 25, penalty: 40 },
    ] },
    { id: 'medical', when: [{ is: 'time', t: 450 }], do: [
      { do: 'tasking', key: 'patient', kind: 'rescue', title: 'Sick passenger', brief: 'The liner Solveig has a man with a failing heart. He needs our sickbay within seven minutes. Accept only if you can spare a lifter.', target: 'liner', seconds: 420, need: 1, reward: 12, penalty: 15, auto: false },
    ] },
    { id: 'green', when: [{ is: 'time', t: 300 }, { is: 'ship', what: 'pitching', above: 2.1 }], do: [
      { do: 'damage', comp: 'STR', breach: 0.012, health: 0.7, text: 'She put her bow under at this speed. A hatch is gone and the bow stores are flooding.' },
    ] },
    { id: 'soon', when: [{ is: 'time', t: 490 }], do: [{ do: 'say', level: 'warn', from: 'Weather', text: 'The front is a minute off. The wind will go round to the west in little more than a minute. The old sea will keep coming from the south.' }] },
    { id: 'sinks', when: [{ is: 'time', t: 690 }], do: [{ do: 'founder', key: 'trawler', text: 'She is going down. We are in the rafts, and it is cold.' }] },
    { id: 'eases', when: [{ is: 'time', t: 790 }], do: [{ do: 'say', level: 'info', from: 'Weather', text: 'The wind is easing. The waves will take longer.' }] },
  ],
  win: { title: 'Everybody home', when: [{ is: 'atLeast', name: 'rescue:crew', value: 14 }, { is: 'allAboard' }] },
  wins: [
    { title: 'Ten or more saved', when: [{ is: 'tasking', key: 'crew', status: 'done' }, { is: 'allAboard' }, { is: 'taskingsOver' }] },
    { title: 'Eight and the passenger', when: [{ is: 'atLeast', name: 'rescue:crew', value: 8 }, { is: 'atLeast', name: 'rescue:patient', value: 1 }, { is: 'taskingsOver' }, { is: 'allAboard' }] },
  ],
  lose: [
    { title: 'Nobody found the Sanna Vik', when: [{ is: 'tasking', key: 'find', status: 'failed' }] },
    // Not while eight and the passenger are safe: that is a way to win.
    { title: 'Too few came back', when: [{ is: 'tasking', key: 'crew', status: 'failed' }, { is: 'any', conds: [{ is: 'not', cond: { is: 'atLeast', name: 'rescue:crew', value: 8 } }, { is: 'not', cond: { is: 'atLeast', name: 'rescue:patient', value: 1 } }] }, { is: 'taskingsOver' }, { is: 'allAboard' }] },
  ],
  coach: [
    { id: 'wind', line: 'Turn into the wind and send S-03 into the circle.', anchor: { kind: 'env', id: 'polar' }, gesture: 'drag', done: [{ is: 'any', conds: [{ is: 'drone', tail: 'S-03', state: 'in the air' }, { is: 'time', t: 100 }] }] },
    { id: 'relay', line: 'She is at the edge of our reach. Send a relay halfway.', anchor: { kind: 'drone', id: 'R-02' }, gesture: 'click', done: [{ is: 'any', conds: [{ is: 'someDrone', type: 'relay', state: 'in the air', count: 1 }, { is: 'time', t: 200 }] }] },
    { id: 'pad', line: 'A lifter takes long to come up. Bring L-01 to the pad.', anchor: { kind: 'drone', id: 'L-01' }, to: { kind: 'spot', id: 'PAD' }, gesture: 'drag', done: [{ is: 'any', conds: [{ is: 'drone', tail: 'L-01', state: 'moving' }, { is: 'drone', tail: 'L-01', state: 'in the air' }, { is: 'tasking', key: 'find', status: 'done' }, { is: 'time', t: 420 }] }] },
    { id: 'lash', urgent: true, line: 'Click a parked drone and lash it down, or take it below.', anchor: null, gesture: 'click', when: [{ is: 'time', t: 240 }, { is: 'ship', what: 'strain on deck', above: 0.82 }], done: [{ is: 'not', cond: { is: 'ship', what: 'strain on deck', above: 0.6 } }] },
    { id: 'run', line: 'Lifters want little wind over the pad. Run before it.', anchor: { kind: 'env', id: 'polar' }, gesture: 'drag', when: [{ is: 'time', t: 600 }, { is: 'someDrone', type: 'lifter', state: 'returning', count: 1 }], done: [{ is: 'any', conds: [{ is: 'odds', tail: 'L-01', for: 'land', above: 0.9 }, { is: 'time', t: 840 }] }] },
  ],
};
