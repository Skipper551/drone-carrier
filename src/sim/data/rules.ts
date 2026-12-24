/**
 * The words standing rules are written in, as data. An editor can build itself from this: every word
 * has a label, its arguments with limits and defaults, what it can be about, and how it reads in a sentence.
 * What the words do is in systems/rules/words.ts under the same names.
 */
import type { BusId, RuleChip, RuleDef } from '../types.ts';
import { BUS_NAME, LINES } from './power.ts';

/** What a rule looks at: a drone, a compartment, a contact, a tasking or the ship herself. */
export type SubjectKind = 'drone' | 'comp' | 'contact' | 'tasking' | 'ship';
export interface Choice { id: string; label: string }
/** Lists that depend on the watch, see ruleChoices. */
export type ChoiceSource = 'types' | 'tails' | 'spots' | 'loadouts' | 'comps';
export type RuleArg =
  | { name: string; label: string; type: 'number'; min: number; max: number; step: number; unit: string; def: number }
  | { name: string; label: string; type: 'choice'; options: Choice[]; def: string }
  | { name: string; label: string; type: 'list'; from: ChoiceSource; def: string };
export interface RuleWord {
  label: string; group: string; args: RuleArg[];
  /** How it reads. {name} is replaced by the argument. */
  say: string; not?: string;
  about: SubjectKind[];
  /** Triggers: a moment, not a state. Never fires for what was already so when the rule was switched on. */
  event?: boolean;
  /** Goes off when what it tests stops being so. */
  falls?: boolean;
  /** Actions: kept up for as long as the reason lasts. */
  keep?: boolean;
  /** Reads by itself, without what the rule is about. */
  whole?: boolean;
  /** One more thing worth knowing, for a hint. */
  hint?: string;
}
export type RuleWords = Record<string, RuleWord>;

const ALL: SubjectKind[] = ['drone', 'comp', 'contact', 'tasking', 'ship'];
const opt = (...xs: (string | [string, string])[]): Choice[] => xs.map((x) => (typeof x === 'string' ? { id: x, label: x } : { id: x[0], label: x[1] }));
const num = (name: string, label: string, min: number, max: number, step: number, unit: string, def: number): RuleArg => ({ name, label, type: 'number', min, max, step, unit, def });
const pick = (name: string, label: string, options: Choice[], def = options[0]!.id): RuleArg => ({ name, label, type: 'choice', options, def });
const from = (name: string, label: string, source: ChoiceSource, def: string): RuleArg => ({ name, label, type: 'list', from: source, def });
const percent = (def: number): RuleArg => num('value', 'percent', 0, 100, 5, '%', def);
const cmp = (def: 'above' | 'below', more = 'above', less = 'below'): RuleArg => pick('cmp', 'is', opt(['above', more], ['below', less]), def);
const count = (def: 'above' | 'below', less = 'fewer than'): RuleArg => cmp(def, 'more than', less);

/** Groups of parking places a rule can ask for. */
export const SPOT_GROUPS = opt(['charger', 'nearest free charger'], ['deckCharger', 'nearest free charger on deck'], ['ready', 'nearest ready spot'], ['aft', 'aft park'], ['bow', 'bow park'], ['deck', 'nearest free deck spot'], ['hangar', 'hangar']);
const ROOM = pick('group', 'places', opt(['charger', 'chargers'], ['deckCharger', 'chargers on deck'], ['ready', 'ready spots'], ['aft', 'aft park spots'], ['bow', 'bow park spots'], ['deck', 'deck spots'], ['hangar', 'hangar bays']));
const GROUP = pick('group', 'place', SPOT_GROUPS), BUS = pick('bus', 'power line', LINES.map((b: BusId) => ({ id: b, label: BUS_NAME[b] })), 'charging');
const TEAM_KINDS = opt('repair', 'deck', 'engineering', 'medical', 'operations'), LIFT = pick('lift', 'lift', opt(['L1', 'lift 1'], ['L2', 'lift 2'])), LEVEL = pick('level', 'level', opt(['0', 'the flight deck'], ['1', 'the hangar']));
const ZONES = opt(['air', 'in the air'], ['stack', 'in the stack'], ['deck', 'on the flight deck'], ['hangar', 'in the hangar'], ['plug', 'at a plug'], ['cat', 'on a catapult or the pad'], ['parked', 'parked'], ['still', 'parked with nothing to do']);

export const SCOPES: RuleWords = {
  drone: { label: 'Any drone', group: 'Drones', args: [], say: 'any drone', about: ['drone'] },
  type: { label: 'Drones of one type', group: 'Drones', args: [from('type', 'type', 'types', 'scout')], say: 'any {type}', about: ['drone'] },
  tail: { label: 'One drone', group: 'Drones', args: [from('tail', 'tail number', 'tails', '')], say: '{tail}', about: ['drone'] },
  loadout: { label: 'Drones with one loadout', group: 'Drones', args: [from('loadout', 'loadout', 'loadouts', 'clean')], say: 'any drone with {loadout}', about: ['drone'] },
  ship: { label: 'The ship', group: 'Ship', args: [], say: 'the ship', about: ['ship'] },
  comp: { label: 'Any compartment', group: 'Ship', args: [], say: 'any compartment', about: ['comp'] },
  room: { label: 'One compartment', group: 'Ship', args: [from('comp', 'compartment', 'comps', 'CHG')], say: '{comp}', about: ['comp'] },
  contact: { label: 'Any contact', group: 'Picture', args: [], say: 'any contact', about: ['contact'] },
  domain: { label: 'Contacts of one kind', group: 'Picture', args: [pick('domain', 'kind', opt(['air', 'air contact'], ['surface', 'surface contact'], ['sub', 'submarine contact'], ['missile', 'missile']))], say: 'any {domain}', about: ['contact'] },
  tasking: { label: 'Any tasking', group: 'Picture', args: [], say: 'any tasking', about: ['tasking'] },
};

export const TRIGGERS: RuleWords = {
  batteryBelow: { label: 'Battery drops below', group: 'Drones', args: [percent(25)], say: 'has less than {value} percent battery', about: ['drone'] },
  batteryAbove: { label: 'Battery reaches', group: 'Drones', args: [percent(95)], say: 'has reached {value} percent battery', about: ['drone'] },
  spareBelow: { label: 'Time to spare drops below', group: 'Drones', args: [num('seconds', 'seconds', 0, 600, 10, 's', 120)], say: 'has less than {seconds} seconds of flying to spare', about: ['drone'], hint: 'What is left in the battery after flying home and landing. Fairer than a percentage: an interceptor empties its battery four times as fast as a scout.' },
  hullBelow: { label: 'Hull drops below', group: 'Drones', args: [percent(60)], say: 'is down to {value} percent hull', about: ['drone'] },
  landed: { label: 'Has landed', group: 'Drones', args: [], say: 'has landed', about: ['drone'], event: true },
  launched: { label: 'Has launched', group: 'Drones', args: [], say: 'has launched', about: ['drone'], event: true },
  onStation: { label: 'Arrives on station', group: 'Drones', args: [], say: 'arrives on station', about: ['drone'], event: true },
  stacked: { label: 'Enters the stack', group: 'Drones', args: [], say: 'is waiting in the stack', about: ['drone'] },
  boltered: { label: 'Misses the wires', group: 'Drones', args: [], say: 'misses the wires', about: ['drone'], event: true },
  ready: { label: 'Stands ready to launch', group: 'Drones', args: [], say: 'stands ready to launch', about: ['drone'] },
  linkLost: { label: 'Link lost', group: 'Drones', args: [], say: 'loses contact', about: ['drone'] },
  linkBack: { label: 'Link restored', group: 'Drones', args: [], say: 'is back in contact', about: ['drone'], event: true, falls: true },
  empty: { label: 'Has nothing left to shoot', group: 'Drones', args: [], say: 'has nothing left to shoot', about: ['drone'] },
  workDone: { label: 'Work on it is done', group: 'Drones', args: [], say: 'has been worked on', about: ['drone'], event: true, falls: true },
  towWaits: { label: 'Tow is held up', group: 'Drones', args: [num('seconds', 'seconds', 5, 300, 5, 's', 30)], say: 'has waited {seconds} seconds for its tow', about: ['drone'] },
  fire: { label: 'Fire starts', group: 'Damage', args: [], say: 'is on fire', about: ['comp'] },
  smoke: { label: 'Smoke above', group: 'Damage', args: [percent(40)], say: 'has more than {value} percent smoke', about: ['comp'] },
  water: { label: 'Water above', group: 'Damage', args: [percent(20)], say: 'is more than {value} percent under water', about: ['comp'] },
  list: { label: 'List above', group: 'Ship', args: [num('degrees', 'degrees', 1, 15, 1, '°', 4)], say: 'lists more than {degrees} degrees', about: ['ship'] },
  heat: { label: 'Reactor heat above', group: 'Ship', args: [percent(70)], say: 'has more than {value} percent reactor heat', about: ['ship'] },
  capacitorBelow: { label: 'Capacitors below', group: 'Ship', args: [percent(30)], say: 'has less than {value} percent in the capacitors', about: ['ship'] },
  stackOf: { label: 'Drones wait to land', group: 'Deck', args: [num('count', 'at least', 1, 10, 1, '', 1)], say: 'has at least {count|drone} waiting to land', about: ['ship'] },
  onFinal: { label: 'Somebody waits or comes in to land', group: 'Deck', args: [], say: 'has somebody waiting or coming in to land', about: ['ship'] },
  stripFoul: { label: 'Strip is foul', group: 'Deck', args: [], say: 'has something on the strip', about: ['ship'] },
  stripClear: { label: 'Strip is clear', group: 'Deck', args: [], say: 'has a clear strip', about: ['ship'] },
  placeFree: { label: 'A place becomes free', group: 'Deck', args: [ROOM], say: 'When one of the {group} is free', about: ['ship'], whole: true },
  liftThere: { label: 'Lift arrives', group: 'Deck', args: [LIFT, LEVEL], say: 'has {lift} at {level}', about: ['ship'], event: true },
  every: { label: 'Every so often', group: 'Ship', args: [num('seconds', 'seconds', 10, 600, 10, 's', 60)], say: 'Every {seconds} seconds', about: ['ship'], event: true, whole: true },
  newContact: { label: 'New contact', group: 'Picture', args: [], say: 'appears', about: ['contact'], event: true },
  hostile: { label: 'Turns out hostile', group: 'Picture', args: [], say: 'looks hostile', about: ['contact'] },
  near: { label: 'Comes nearer than', group: 'Picture', args: [num('km', 'kilometres', 0.5, 20, 0.5, 'km', 5)], say: 'is within {km} km', about: ['contact'] },
  offered: { label: 'Tasking arrives', group: 'Picture', args: [], say: 'is offered', about: ['tasking'] },
  unmanned: { label: 'Nobody is on it', group: 'Picture', args: [], say: 'is accepted and nobody is on it', about: ['tasking'] },
};

export const CONDITIONS: RuleWords = {
  battery: { label: 'Battery', group: 'Drone', args: [cmp('above'), percent(50)], say: 'its battery is {cmp} {value} percent', about: ['drone'] },
  hull: { label: 'Hull', group: 'Drone', args: [cmp('above'), percent(60)], say: 'its hull is {cmp} {value} percent', about: ['drone'] },
  wear: { label: 'Wear', group: 'Drone', args: [cmp('below'), percent(50)], say: 'its wear is {cmp} {value} percent', about: ['drone'] },
  shots: { label: 'Shots left', group: 'Drone', args: [count('above'), num('count', 'count', 0, 12, 1, '', 0)], say: 'it has {cmp} {count|shot} left', not: 'it does not have {cmp} {count|shot} left', about: ['drone'] },
  range: { label: 'Distance from the ship', group: 'Drone', args: [cmp('below'), num('km', 'kilometres', 0, 20, 0.5, 'km', 5)], say: 'it is {cmp} {km} km from the ship', about: ['drone', 'contact'] },
  zone: { label: 'Where it is', group: 'Drone', args: [pick('zone', 'place', ZONES)], say: 'it is {zone}', not: 'it is not {zone}', about: ['drone'] },
  type: { label: 'Type', group: 'Drone', args: [from('type', 'type', 'types', 'scout')], say: 'it is a {type}', not: 'it is not a {type}', about: ['drone'] },
  armed: { label: 'Armed', group: 'Drone', args: [], say: 'it is armed', not: 'it is not armed', about: ['drone'] },
  folded: { label: 'Wings folded', group: 'Drone', args: [], say: 'its wings are folded', not: 'its wings are spread', about: ['drone'] },
  mission: { label: 'Has a mission', group: 'Drone', args: [], say: 'it has a mission', not: 'it has no mission', about: ['drone'] },
  tasked: { label: 'Is needed for a tasking', group: 'Drone', args: [], say: 'a tasking needs it', not: 'no tasking needs it', about: ['drone'] },
  charging: { label: 'Is charging', group: 'Drone', args: [], say: 'it is charging', not: 'it is not charging', about: ['drone'] },
  launchOdds: { label: 'Launch odds', group: 'Drone', args: [cmp('above'), percent(90)], say: 'the odds of a good launch are {cmp} {value} percent', about: ['drone'] },
  landOdds: { label: 'Landing odds', group: 'Drone', args: [cmp('above'), percent(80)], say: 'the odds of a good landing are {cmp} {value} percent', about: ['drone'] },
  placeFree: { label: 'A place is free', group: 'Deck', args: [ROOM, num('count', 'at least', 1, 10, 1, '', 1)], say: 'at least {count} of the {group} are free', not: 'fewer than {count} of the {group} are free', about: ALL },
  stack: { label: 'Drones waiting to land', group: 'Deck', args: [count('below'), num('count', 'count', 0, 10, 1, '', 2)], say: '{cmp} {count|drone} wait to land', not: 'not {cmp} {count|drone} wait to land', about: ALL },
  stripClear: { label: 'Strip clear', group: 'Deck', args: [], say: 'the strip is clear', not: 'the strip is foul', about: ALL },
  catFree: { label: 'A catapult is free', group: 'Deck', args: [], say: 'a catapult is free', not: 'no catapult is free', about: ALL },
  wind: { label: 'Wind over the deck', group: 'Ship', args: [cmp('below'), num('knots', 'knots', 0, 60, 1, 'kn', 30)], say: 'the wind over the deck is {cmp} {knots} knots', about: ALL },
  speed: { label: 'Ship speed', group: 'Ship', args: [count('below', 'less than'), num('knots', 'knots', 0, 30, 1, 'kn', 15)], say: 'she makes {cmp} {knots|knot}', not: 'she does not make {cmp} {knots|knot}', about: ALL },
  list: { label: 'List', group: 'Ship', args: [cmp('below'), num('degrees', 'degrees', 0, 15, 1, '°', 3)], say: 'the list is {cmp} {degrees} degrees', about: ALL },
  motion: { label: 'Deck motion', group: 'Ship', args: [cmp('below'), percent(50)], say: 'deck motion is {cmp} {value} percent', about: ALL },
  bus: { label: 'Power on a line', group: 'Ship', args: [BUS, count('below'), num('notches', 'notches', 0, 8, 1, '', 3)], say: '{bus} has {cmp} {notches|notch}', not: '{bus} does not have {cmp} {notches|notch}', about: ALL },
  capacitor: { label: 'Capacitors', group: 'Ship', args: [cmp('above'), percent(50)], say: 'the capacitor charge is {cmp} {value} percent', about: ALL },
  heat: { label: 'Reactor heat', group: 'Ship', args: [cmp('below'), percent(50)], say: 'reactor heat is {cmp} {value} percent', about: ALL },
  nearMagazine: { label: 'Close to a magazine', group: 'Damage', args: [num('rooms', 'rooms', 0, 3, 1, '', 1)], say: 'it is within {rooms|room} of a magazine', not: 'it is not within {rooms|room} of a magazine', about: ['comp'] },
  night: { label: 'Night', group: 'Ship', args: [], say: 'it is night', not: 'it is day', about: ALL },
  anyFire: { label: 'Fire aboard', group: 'Damage', args: [], say: 'there is a fire aboard', not: 'nothing is burning', about: ALL },
  teamFree: { label: 'A team is free', group: 'Crew', args: [pick('team', 'team', TEAM_KINDS)], say: 'a {team} team is free', not: 'no {team} team is free', about: ALL },
  fatigue: { label: 'How tired the crew is', group: 'Crew', args: [cmp('below'), percent(60)], say: 'crew tiredness is {cmp} {value} percent', about: ALL },
  side: { label: 'Whose side it seems to be on', group: 'Picture', args: [pick('side', 'side', opt('hostile', 'neutral', 'friendly', 'unknown'))], say: 'it looks {side}', not: 'it does not look {side}', about: ['contact'] },
  sure: { label: 'How sure we are', group: 'Picture', args: [cmp('above'), percent(70)], say: 'we are {cmp} {value} percent sure of it', about: ['contact'] },
};

export const ACTIONS: RuleWords = {
  recall: { label: 'Call it home', group: 'Drone', args: [], say: 'call it home', about: ['drone'] },
  land: { label: 'Clear it to land', group: 'Drone', args: [], say: 'clear it to land', about: ['drone'] },
  hold: { label: 'Hold it in the stack', group: 'Drone', args: [], say: 'hold it in the stack', about: ['drone'], keep: true },
  front: { label: 'Move it to the front of the stack', group: 'Drone', args: [], say: 'move it to the front of the stack', about: ['drone'] },
  go: { label: 'Tow it to', group: 'Drone', args: [GROUP], say: 'tow it to the {group}', about: ['drone'], hint: 'A ready spot is in the bow half and has no plug, so it keeps the chargers free.' },
  spot: { label: 'Tow it to one spot', group: 'Drone', args: [from('spot', 'spot', 'spots', 'A5')], say: 'tow it to {spot}', about: ['drone'] },
  stage: { label: 'Bring it to a catapult', group: 'Drone', args: [], say: 'bring it to a catapult', about: ['drone'] },
  launch: { label: 'Launch it', group: 'Drone', args: [], say: 'launch it', about: ['drone'], keep: true, hint: 'Brings it to a catapult first when it stands somewhere else.' },
  keepDown: { label: 'Do not launch it', group: 'Drone', args: [], say: 'do not launch it', about: ['drone'], keep: true, hint: 'Stops the rules below. You can still launch it yourself.' },
  next: { label: 'Bring up another of its type', group: 'Drone', args: [], say: 'bring another one of its type to a catapult', about: ['drone'] },
  charge: { label: 'Charge it', group: 'Drone', args: [pick('rate', 'how', opt(['1', 'slowly'], ['2', 'fast'], ['0', 'no longer']))], say: 'charge it {rate}', about: ['drone'] },
  wings: { label: 'Wings', group: 'Drone', args: [pick('to', 'to', opt(['fold', 'fold'], ['spread', 'spread']))], say: '{to} its wings', about: ['drone'] },
  load: { label: 'Load it with', group: 'Drone', args: [from('loadout', 'loadout', 'loadouts', 'clean')], say: 'load {loadout}', about: ['drone'] },
  repair: { label: 'Repair it', group: 'Drone', args: [], say: 'repair it in the hangar', about: ['drone'] },
  lash: { label: 'Lash it down', group: 'Drone', args: [], say: 'lash it down', about: ['drone'] },
  bringIn: { label: 'Land them, lowest battery first', group: 'Deck', args: [num('odds', 'odds at least', 0, 100, 5, '%', 80)], say: 'clear them to land, lowest battery first, if the odds are {odds} percent or better', about: ALL, keep: true, hint: 'With less than two minutes of battery left it lands whatever the odds.' },
  sortStack: { label: 'Lowest battery lands first', group: 'Deck', args: [], say: 'let the lowest battery land first', about: ALL, keep: true },
  intoWind: { label: 'Turn into the wind', group: 'Ship', args: [pick('for', 'for', opt(['land', 'landing'], ['launch', 'launching']))], say: 'turn into the wind for {for}', about: ALL, keep: true },
  heading: { label: 'Steer a course', group: 'Ship', args: [num('degrees', 'degrees', 0, 355, 5, '°', 0)], say: 'steer {degrees} degrees', about: ALL, keep: true },
  speed: { label: 'Set the speed', group: 'Ship', args: [num('knots', 'knots', 0, 30, 1, 'kn', 12)], say: 'make {knots|knot}', about: ALL, keep: true },
  bus: { label: 'Set a power line', group: 'Ship', args: [BUS, num('notches', 'notches', 0, 8, 1, '', 4)], say: 'give {bus} {notches|notch}', about: ALL, keep: true, hint: 'Goes back to what it was when the reason is over.' },
  busFirst: { label: 'Put a power line first', group: 'Ship', args: [BUS], say: 'put {bus} first in line for power', about: ALL },
  push: { label: 'Push the reactor', group: 'Ship', args: [pick('on', 'to', opt(['on', 'start pushing'], ['off', 'stop pushing']))], say: '{on} the reactor', about: ALL, keep: true, hint: 'Goes back to what it was when the reason is over.' },
  lights: { label: 'Deck lights', group: 'Ship', args: [pick('to', 'to', opt(['landing', 'landing lights'], ['flood', 'floodlights'], ['dark', 'dark']))], say: 'switch the deck to {to}', about: ALL, keep: true, hint: 'Goes back to what it was when the reason is over.' },
  lift: { label: 'Send a lift', group: 'Ship', args: [LIFT, LEVEL], say: 'send {lift} to {level}', about: ALL },
  counterFlood: { label: 'Counter-flood', group: 'Ship', args: [], say: 'flood the high side until she is upright', about: ALL, keep: true },
  team: { label: 'Send teams there', group: 'Crew', args: [pick('task', 'to', opt(['firefight', 'fight the fire'], ['patch', 'patch the hole'], ['fix', 'repair it'], ['treat', 'treat the wounded'])), num('count', 'teams', 1, 3, 1, '', 1)], say: 'have {count|team} {task}', about: ['comp'], keep: true },
  seal: { label: 'Seal its doors', group: 'Crew', args: [], say: 'seal every door around it', about: ['comp'], keep: true },
  open: { label: 'Open its doors', group: 'Crew', args: [], say: 'open every door around it', about: ['comp'], keep: true },
  accept: { label: 'Accept it', group: 'Fleet', args: [], say: 'accept it', about: ['tasking'] },
  sortie: { label: 'Give it to the best drone', group: 'Fleet', args: [], say: 'send the best drone that is free', about: ['tasking'] },
  meet: { label: 'Send an interceptor', group: 'Fleet', args: [], say: 'send the interceptor that gets there first', about: ['contact'], hint: 'One for each contact, never against something we take for friendly or neutral.' },
  alert: { label: 'Tell me', group: 'You', args: [], say: 'tell you', about: ALL },
  pause: { label: 'Stop the clock', group: 'You', args: [], say: 'stop the clock and tell you', about: ALL },
};

export const RULES = {
  /** Steps between looks when nothing holds them up, and the seconds each rule too many costs. */
  every: 5, perExtra: 2, slowest: 10,
  most: 24, mostIfs: 4, mostThens: 3, nameLength: 40, cooldownMost: 600,
  /** How long a rule goes on trying after a moment has passed, like "has landed". */
  patience: 120,
  /** First and longest wait after a refusal, and the tries before it says so on the radio. */
  retry: 2, retryMost: 30, sayAfter: 3,
  /** The same thing done this often within the window means a loop: the rule stands down. */
  window: 120, repeats: 6, busiest: 24, rest: 60, restMost: 300,
  /** Orders handed out in one look. */
  hands: 5,
  log: 160, clashes: 60,
  /** Seconds an open question waits, and between two lines on the radio about the same quarrel. */
  ask: 30, quiet: 120,
  /** Seconds before something kept up is looked at again: normally, and for the course. */
  recheck: 2, recourse: 10,
  /** How long something kept up lasts when a moment set it off, not a state. */
  stay: 300,
  /** Two rules taking turns on one thing this often in this many seconds are fighting. */
  fight: { window: 300, acts: 4 },
  /** Questions open at once. */
  asks: 4,
  /** Below this many minutes of battery a drone is landed whatever the odds. */
  lastMinutes: 2,
  /** Wind along the strip or catapult it sails for, knots, and how far off the wind it looks for the best course. */
  wind: { land: 18, launch: 20, spread: 40, step: 4 },
  /** Battery a drone needs to be sent out. */
  fitToFly: 0.6,
};

const chip = (kind: string, args: RuleChip['args'] = {}): RuleChip => ({ kind, args });
const rule = (name: string, enabled: boolean, scope: RuleChip, when: RuleChip, ifs: RuleChip[], then: RuleChip[], cooldown = 0): RuleDef => ({ name, enabled, scope, when, ifs, then, cooldown });
const ANY = chip('drone'), SHIP = chip('ship');

/** What a new captain finds in the book. The safe ones are on. */
export const STARTER_RULES: RuleDef[] = [
  rule('Poor odds, stay down', true, ANY, chip('ready'), [chip('launchOdds', { cmp: 'below', value: 90 })], [chip('keepDown')]),
  rule('Low battery, come home', true, ANY, chip('batteryBelow', { value: 25 }), [chip('zone', { zone: 'air' })], [chip('recall')]),
  rule('Lowest battery lands first', true, SHIP, chip('stackOf', { count: 1 }), [], [chip('bringIn', { odds: 80 })]),
  rule('After landing, plug in', true, ANY, chip('landed'), [], [chip('go', { group: 'charger' }), chip('go', { group: 'aft' })]),
  rule('Charged scouts make room', false, chip('type', { type: 'scout' }), chip('batteryAbove', { value: 95 }), [chip('zone', { zone: 'plug' })], [chip('go', { group: 'ready' })]),
  rule('Second team near a magazine', true, chip('comp'), chip('fire'), [chip('nearMagazine', { rooms: 1 })], [chip('team', { task: 'firefight', count: 2 })]),
  rule('Keep her upright', true, SHIP, chip('list', { degrees: 4 }), [], [chip('counterFlood')]),
  rule('Meet hostile drones', false, chip('domain', { domain: 'air' }), chip('hostile'), [chip('range', { cmp: 'below', km: 12 })], [chip('meet')]),
  rule('Into the wind for landings', false, SHIP, chip('stackOf', { count: 1 }), [], [chip('intoWind', { for: 'land' })]),
];
