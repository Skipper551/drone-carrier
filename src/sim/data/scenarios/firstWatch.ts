import type { ScenarioDef } from '../scenario.ts';

/**
 * Teaches launch, turning into wind, recovery, charging and the order of the stack by doing.
 * Low waves but 18 knots of wind from the side, because with no wind there is nothing to learn: across it
 * three launches in four work, into it practically all.
 */
export const FIRST_WATCH: ScenarioDef = {
  id: 'firstWatch', name: 'First watch', minutes: 10,
  blurb: 'Calm sea, steady wind, a small air group. Get drones off the deck, get them back, keep them charged.',
  env: { windFrom: 60, windSpeed: 18, seaState: 0.7, hour: 8.5 },
  ship: { heading: 0, speed: 10 },
  power: { propulsion: 5, catapults: 3, charging: 1, sensors: 2, weapons: 0, life: 2 },
  capacitor: 0.8,
  airgroup: [
    { type: 'scout', num: 3, spot: 'C1', spread: true },
    { type: 'interceptor', num: 7, spot: 'S1', battery: 0.95 },
    { type: 'relay', num: 2, spot: 'A4', battery: 0.4 },
    { type: 'scout', num: 5, spot: 'H6', battery: 0.9 },
    { type: 'interceptor', num: 9, spot: 'H8', battery: 1 },
    { type: 'relay', num: 4, spot: 'H2', battery: 1 },
  ],
  beats: [
    { id: 'open', when: [{ is: 'time', t: 0 }], do: [
      { do: 'spawn', key: 'stranger', kind: 'trawler', side: 'neutral', name: 'Marrow Bay', bearing: 48, range: 8200, heading: 60, speed: 4, silent: true },
      { do: 'spawn', key: 'freighter', kind: 'freighter', side: 'neutral', name: 'Corran Light', bearing: 300, range: 9000, heading: 90, speed: 11 },
      { do: 'tasking', key: 'look', kind: 'identify', title: 'Who is that?', brief: 'A vessel to the north-east does not answer the radio. Radar cannot tell what it is. Send somebody to look.', target: 'stranger', seconds: 420, need: 6, reward: 10, penalty: 30 },
    ] },
    { id: 'return', when: [{ is: 'any', conds: [{ is: 'time', t: 150 }, { is: 'tasking', key: 'look', status: 'done' }] }], do: [
      { do: 'arrive', type: 'scout', num: 1, bearing: 200, range: 5200, battery: 0.24 },
      { do: 'say', level: 'warn', from: 'Air', text: 'S-01 coming home from the last watch. Battery 24 percent.' },
    ] },
    { id: 'veer', when: [{ is: 'time', t: 330 }], do: [
      { do: 'weather', windFrom: 110, over: 60 }, { do: 'say', level: 'info', from: 'Bridge', text: 'Wind is veering east.' },
    ] },
    { id: 'runaway', when: [{ is: 'time', t: 390 }], do: [
      { do: 'spawn', key: 'survey', kind: 'surveyDrone', side: 'hostile', name: 'runaway survey drone', bearing: 330, range: 12200, z: 200, heading: 120, speed: 70, orders: 'collide', at: 'freighter' },
      { do: 'tasking', key: 'survey', kind: 'intercept', title: 'Runaway drone', brief: 'A survey drone is out of control and flying at the Corran Light. Shoot it down before it gets there.', target: 'survey', seconds: 240, reward: 15, penalty: 45 },
    ] },
    { id: 'mayday', when: [{ is: 'since', beat: 'runaway', t: 166 }, { is: 'tasking', key: 'survey', status: 'active' }], do: [{ do: 'say', level: 'bad', from: 'Corran Light', text: 'That thing is coming straight at us. One minute, Halcyon.' }] },
    { id: 'tyre', when: [{ is: 'time', t: 525 }], do: [{ do: 'closeStrip', seconds: 40, text: 'Loose wire on the strip, clearing it' }, { do: 'say', level: 'warn', from: 'Deck', text: 'Loose wire on the strip. Forty seconds.' }] },
  ],
  win: { title: 'All aboard', when: [{ is: 'since', beat: 'tyre', t: 20 }, { is: 'taskingsOver' }, { is: 'allAboard' }, { is: 'not', cond: { is: 'lost', count: 2 } }] },
  lose: [{ title: 'The Corran Light was hit', when: [{ is: 'tasking', key: 'survey', status: 'failed' }] }, { title: 'Too many airframes lost', when: [{ is: 'lost', count: 2 }] }],
  coach: [
    { id: 'turn', line: 'Too much crosswind. Drag the bow marker towards the wind.', anchor: { kind: 'env', id: 'polar' }, gesture: 'drag', done: [{ is: 'odds', tail: 'S-03', for: 'launch', above: 0.95 }] },
    { id: 'launch', line: 'S-03 is ready. Click LAUNCH.', anchor: { kind: 'cat', id: 'C1' }, gesture: 'click', done: [{ is: 'any', conds: [{ is: 'drone', tail: 'S-03', state: 'launching' }, { is: 'drone', tail: 'S-03', state: 'airborne' }] }] },
    { id: 'look', line: 'Hold E to look up.', anchor: null, gesture: 'hold', done: [{ is: 'any', conds: [{ is: 'note', what: 'lookUp' }, { is: 'drone', tail: 'S-03', state: 'airborne' }] }] },
    { id: 'send', line: 'Who is that? Drag S-03 onto the contact.', anchor: { kind: 'drone', id: 'S-03' }, to: { kind: 'contact', id: 'stranger' }, gesture: 'drag', done: [{ is: 'any', conds: [{ is: 'drone', tail: 'S-03', state: 'on a mission' }, { is: 'tasking', key: 'look', status: 'done' }, { is: 'time', t: 240 }] }] },
    { id: 'second', line: 'Ready the next one: drag N-09 onto catapult 2.', anchor: { kind: 'drone', id: 'N-09' }, to: { kind: 'spot', id: 'C2' }, gesture: 'drag', done: [{ is: 'any', conds: [{ is: 'drone', tail: 'N-09', state: 'moving' }, { is: 'drone', tail: 'N-09', state: 'on catapult' }, { is: 'drone', tail: 'N-09', state: 'airborne' }] }] },
    { id: 'strip', line: 'S-01 needs the strip. Bring the wind down it.', anchor: { kind: 'env', id: 'polar' }, gesture: 'drag', when: [{ is: 'drone', tail: 'S-01', state: 'returning' }], done: [{ is: 'any', conds: [{ is: 'odds', tail: 'S-01', for: 'land', above: 0.93 }, { is: 'drone', tail: 'S-01', state: 'on final' }, { is: 'drone', tail: 'S-01', state: 'aboard' }] }] },
    { id: 'land', line: 'Good odds. Click LAND.', anchor: { kind: 'strip', id: 'strip' }, gesture: 'click', when: [{ is: 'drone', tail: 'S-01', state: 'returning' }, { is: 'free', tail: 'S-01', for: 'land' }], done: [{ is: 'any', conds: [{ is: 'drone', tail: 'S-01', state: 'cleared' }, { is: 'drone', tail: 'S-01', state: 'on final' }, { is: 'drone', tail: 'S-01', state: 'aboard' }] }] },
    { id: 'watch', line: 'Hold E to watch it land.', anchor: null, gesture: 'hold', when: [{ is: 'drone', tail: 'S-01', state: 'on final' }], done: [{ is: 'any', conds: [{ is: 'note', what: 'lookUp' }, { is: 'drone', tail: 'S-01', state: 'aboard' }] }] },
    // The deck crew tows it to a plug by itself. This is for a player who sent it somewhere else.
    { id: 'plug', line: 'Drag S-01 to a spot with a plug.', anchor: { kind: 'drone', id: 'S-01' }, to: { kind: 'spot', id: 'A5' }, gesture: 'drag', when: [{ is: 'drone', tail: 'S-01', state: 'parked' }, { is: 'not', cond: { is: 'drone', tail: 'S-01', state: 'on a charger' } }], done: [{ is: 'drone', tail: 'S-01', state: 'on a charger' }] },
    { id: 'fast', line: 'Slow. Click S-01, then Charge fast.', anchor: { kind: 'drone', id: 'S-01' }, gesture: 'click', when: [{ is: 'drone', tail: 'S-01', state: 'on a charger' }], done: [{ is: 'any', conds: [{ is: 'drone', tail: 'S-01', state: 'charging fast' }, { is: 'tasking', key: 'survey', status: 'done' }] }] },
    // The same lesson picked up again after the runaway, with a word on where we left off.
    { id: 'again', line: 'Back to S-01: charging slowly. Click it, then Charge fast.', anchor: { kind: 'drone', id: 'S-01' }, gesture: 'click', when: [{ is: 'drone', tail: 'S-01', state: 'on a charger' }], done: [{ is: 'drone', tail: 'S-01', state: 'charging fast' }] },
    { id: 'power', line: 'S-01 needs 2 power to charge fast. Drag charging up.', anchor: { kind: 'bus', id: 'charging' }, gesture: 'drag', when: [{ is: 'drone', tail: 'S-01', state: 'charging fast' }], done: [{ is: 'drone', tail: 'S-01', state: 'charging fast' }, { is: 'power', bus: 'charging', value: 2 }] },
    // The runaway cuts in on everything else: first the target, then the shot off the deck.
    { id: 'hunt', urgent: true, line: 'Drag {drone} onto the runaway drone.', anchor: { kind: 'drone', id: 'quickest:survey' }, to: { kind: 'contact', id: 'survey' }, gesture: 'drag', when: [{ is: 'tasking', key: 'survey', status: 'active' }], done: [{ is: 'someDrone', type: 'interceptor', state: 'intercepting', count: 1 }] },
    { id: 'scramble', urgent: true, line: 'Launch it now. Turn into wind if you must.', anchor: { kind: 'cat', id: 'interceptor' }, gesture: 'click', when: [{ is: 'tasking', key: 'survey', status: 'active' }, { is: 'someDrone', type: 'interceptor', state: 'intercepting', count: 1 }, { is: 'someDrone', type: 'interceptor', state: 'on catapult', count: 1 }], done: [{ is: 'someDrone', type: 'interceptor', state: 'in the air', count: 1 }] },
  ],
};
