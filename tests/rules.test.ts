import { describe, expect, test } from 'vitest';
import { DECK_DRILL, playRules, RULES_ONLY } from '../src/bots/rulesOnly.ts';
import { Game } from '../src/game/game.ts';
import { applyOrder, checkInvariants, createState, q, SCENARIOS, step, type Drone, type Order, type RuleChip, type RuleDef, type SimState } from '../src/sim/index.ts';
import { DEG, KN } from '../src/sim/core/math.ts';
import { spotDef } from '../src/sim/core/state.ts';
import { ACTIONS, CONDITIONS, RULES, SCOPES, STARTER_RULES, TRIGGERS, type RuleWords } from '../src/sim/data/rules.ts';
import { ACTION } from '../src/sim/systems/rules/actions.ts';
import { rulesSystem } from '../src/sim/systems/rules/index.ts';
import { SCOPE_KIND } from '../src/sim/systems/rules/subjects.ts';
import { CONDITION, TRIGGER } from '../src/sim/systems/rules/words.ts';
import { air, put, sea } from './sky-kit.ts';
import { nonsense } from './rules-fuzz.ts';

const YOU = { by: 'player' } as const;
const c = (kind: string, args: RuleChip['args'] = {}, not = false): RuleChip => ({ kind, ...(not ? { not } : {}), args });
const def = (name: string, scope: RuleChip, when: RuleChip, ifs: RuleChip[], then: RuleChip[], more: Partial<RuleDef> = {}): RuleDef => ({ name, enabled: true, scope, when, ifs, then, cooldown: 0, ...more });
const box = (): SimState => createState(SCENARIOS.sandbox!, 1);
const give = (s: SimState, o: Order): string => { const r = applyOrder(s, o, YOU); return r.ok ? 'ok' : r.reason.code; };
const add = (s: SimState, ...defs: RuleDef[]): void => { for (const d of defs) { const r = applyOrder(s, { type: 'ruleAdd', def: d }, YOU); if (!r.ok) throw new Error(`${d.name}: ${r.reason.text}`); } };
const tail = (s: SimState, t: string): Drone => s.drones.find((d) => d.tail === t)!;
/** Only the rules move on, the rest of the ship stands still, so one look can be checked by hand. */
const look = (s: SimState, times = 1): void => { for (let i = 0; i < times; i++) { s.tick = Math.max(s.tick + 5, s.ruleLoad.next); s.time = s.tick / 10; rulesSystem(s); } };
const run = (s: SimState, seconds: number): void => { for (let i = 0; i < seconds * 10; i++) { step(s); if (i % 10 === 0) expect(checkInvariants(s)).toEqual([]); } };
const now = (s: SimState, name: string): q.RuleNow => q.rulesNow(s).find((r) => r.name === name)!;
const TELL = c('alert'), SHIP = c('ship'), ANY = c('drone');

describe('the words', () => {
  const all: [string, RuleWords, Record<string, unknown>][] = [['trigger', TRIGGERS, TRIGGER], ['condition', CONDITIONS, CONDITION], ['action', ACTIONS, ACTION], ['scope', SCOPES, SCOPE_KIND]];
  test('every word in the data does something, and nothing does something without a word', () => { for (const [, words, code] of all) expect(Object.keys(words).sort()).toEqual(Object.keys(code).sort()); });
  test('every word fills itself in, is accepted and reads as a sentence', () => {
    const s = box(), scopeFor = (about: string[]): RuleChip => q.newChip(s, SCOPES, Object.keys(SCOPES).find((k) => about.includes(SCOPE_KIND[k]!))!), battery = q.newChip(s, TRIGGERS, 'every');
    const check = (d: RuleDef): void => { expect(q.ruleRefusal(s, d), d.name).toBeNull(); const t = q.ruleSentence(d); expect(t, d.name).not.toMatch(/[{}?]|undefined|NaN|—/); expect(t).toMatch(/^[A-Z].*\.$/); };
    for (const k of Object.keys(TRIGGERS)) check(def(k, scopeFor(TRIGGERS[k]!.about), q.newChip(s, TRIGGERS, k), [], [TELL]));
    const any = (about: string[]): [RuleChip, RuleChip] => { const scope = scopeFor(about); return [scope, about.includes('ship') ? battery : q.newChip(s, TRIGGERS, Object.keys(TRIGGERS).find((k) => TRIGGERS[k]!.about.includes(SCOPE_KIND[scope.kind]!))!)]; };
    for (const k of Object.keys(CONDITIONS)) for (const not of [false, true]) { const [scope, when] = any(CONDITIONS[k]!.about.includes('ship') ? ['ship'] : CONDITIONS[k]!.about); check(def(k, scope, when, [{ ...q.newChip(s, CONDITIONS, k), ...(not ? { not } : {}) }], [TELL])); }
    for (const k of Object.keys(ACTIONS)) { const [scope, when] = any(ACTIONS[k]!.about.includes('ship') ? ['ship'] : ACTIONS[k]!.about); check(def(k, scope, when, [], [q.newChip(s, ACTIONS, k)])); }
    for (const k of Object.keys(SCOPES)) { const scope = q.newChip(s, SCOPES, k); check(def(k, scope, q.newChip(s, TRIGGERS, Object.keys(TRIGGERS).find((w) => TRIGGERS[w]!.about.includes(SCOPE_KIND[k]!))!), [], [TELL])); }
  });
  test('sentences', () => {
    expect(q.ruleSentence(STARTER_RULES[1]!)).toBe('When any drone has less than 25 percent battery, and if it is in the air: call it home.');
    expect(q.ruleSentence(STARTER_RULES[3]!)).toBe('When any drone has landed: tow it to the nearest free charger. If that cannot be done, tow it to the aft park.');
    expect(q.ruleSentence(def('x', SHIP, c('every', { seconds: 60 }), [c('bus', { bus: 'charging', cmp: 'below', notches: 1 }, true)], [c('bus', { bus: 'catapults', notches: 4 })], { ask: true }))).toBe('Every 60 seconds, and if charging does not have fewer than 1 notch: ask you, then give catapults 4 notches.');
  });
});

describe('triggers, one by one', () => {
  /** Who sets the rule off when this changes. Nothing may set it off before. */
  const hits = (when: RuleChip, scope: RuleChip, change: (s: SimState) => void, s = box()): string[] => { add(s, def('t', scope, when, [], [TELL])); look(s, 2); expect(s.ruleLog, `${when.kind} too early`).toEqual([]); change(s); look(s, 4); return [...new Set(s.ruleLog.map((a) => a.on.split(/[@#]/)[0]!))].map((k) => { const [kind, id] = k.split(':'); return kind === 'drone' ? s.drones.find((d) => String(d.id) === id)!.tail : id!; }); };
  const flying = (): SimState => sea({ group: [air('scout', 0, 4000)] });
  const N = (s: SimState): Drone => tail(s, 'N-07');
  const drone: [string, RuleChip['args'], (s: SimState) => void, string[], (() => SimState)?][] = [
    ['batteryBelow', { value: 25 }, (s) => { N(s).battery = 0.2; }, ['N-07']],
    ['hullBelow', { value: 60 }, (s) => { N(s).hull = 0.5; }, ['N-07']],
    ['landed', {}, (s) => { N(s).landing = { odds: { good: 1, bolter: 0, hard: 0, crash: 0 }, wire: 3, offset: 0, factors: [], hard: false }; }, ['N-07']],
    ['launched', {}, (s) => { N(s).place = { kind: 'air' }; N(s).sorties = 1; }, ['N-07']],
    ['onStation', {}, (s) => { N(s).place = { kind: 'air' }; N(s).phase = 'station'; }, ['N-07']],
    ['stacked', {}, (s) => { N(s).place = { kind: 'air' }; N(s).phase = 'marshal'; }, ['N-07']],
    ['boltered', {}, (s) => { N(s).bolters = 1; }, ['N-07']],
    ['ready', {}, (s) => { tail(s, 'S-03').fold = 1; look(s, 2); N(s).place = { kind: 'spot', spot: 'C2' }; N(s).fold = 0; }, ['N-07'], () => { const s = box(); tail(s, 'S-03').fold = 1; return s; }],
    ['linkLost', {}, (s) => { s.drones[0]!.link = 'lost'; }, ['S-01'], flying],
    ['linkBack', {}, (s) => { s.drones[0]!.link = 'lost'; look(s); expect(s.ruleLog).toEqual([]); s.drones[0]!.link = 'good'; }, ['S-01'], flying],
    ['spareBelow', { seconds: 120 }, (s) => { s.drones[0]!.battery = 0.1; }, ['S-01'], flying],
    ['workDone', {}, (s) => { N(s).job = { kind: 'repair', progress: 0, need: 5, loadout: null }; look(s); expect(s.ruleLog).toEqual([]); N(s).job = null; }, ['N-07']],
    ['towWaits', { seconds: 30 }, (s) => { applyOrder(s, { type: 'move', drone: N(s).id, to: 'A4' }, { by: 'scenario' }); s.deck.moves[0]!.waited = 31; }, ['N-07']],
  ];
  test.each(drone)('%s', (kind, args, change, want, make) => { expect(hits(c(kind, args), ANY, change, make?.())).toEqual(want); });
  test('batteryAbove', () => { const s = box(); for (const d of s.drones) d.battery = 0.5; expect(hits(c('batteryAbove', { value: 95 }), ANY, () => { N(s).battery = 1; }, s)).toEqual(['N-07']); });
  test('empty', () => { const s = box(); for (const d of s.drones) d.stores = {}; expect(hits(c('empty'), ANY, () => { N(s).stores = { dart: 0 }; }, s)).toEqual(['N-07']); });
  const ship: [string, RuleChip['args'], (s: SimState) => void][] = [
    ['list', { degrees: 4 }, (s) => { s.ship.list = -5 * DEG; }], ['heat', { value: 70 }, (s) => { s.power.heat = 0.8; }], ['capacitorBelow', { value: 30 }, (s) => { s.power.capacitor = 0.2; }],
    ['stripFoul', {}, (s) => { s.deck.strip.foul = [{ kind: 'strip', id: 0 }]; }], ['every', { seconds: 60 }, (s) => { s.tick += 600; }], ['liftThere', { lift: 'L1', level: '1' }, (s) => { s.deck.lifts[0]!.pos = 1; s.deck.lifts[0]!.target = 1; }],
    ['stackOf', { count: 1 }, (s) => { N(s).place = { kind: 'air' }; N(s).phase = 'final'; }],
  ];
  test.each(ship)('%s', (kind, args, change) => { expect(hits(c(kind, args), SHIP, change)).toEqual(['0']); });
  test('stripClear and placeFree', () => {
    const s = box(); s.deck.strip.foul = [{ kind: 'strip', id: 0 }]; expect(hits(c('stripClear'), SHIP, () => { s.deck.strip.foul = []; }, s)).toEqual(['0']);
    const f = box(); for (const id of ['A4', 'A5', 'S1', 'S2']) f.deck.closedSpots[id] = { code: 'x', text: 'x', refs: [] }; expect(hits(c('placeFree', { group: 'deckCharger' }), SHIP, () => { delete f.deck.closedSpots['S2']; }, f)).toEqual(['0']);
  });
  test('fire, smoke and water', () => { for (const [k, args, field] of [['fire', {}, 'fire'], ['smoke', { value: 40 }, 'smoke'], ['water', { value: 20 }, 'water']] as const) expect(hits(c(k, args), c('comp'), (s) => { s.comps.find((x) => x.id === 'HG1')![field] = 0.5; })).toEqual(['HG1']); });
  test('the picture: new, near and hostile contacts', () => {
    const s = sea(); put(s, 'freighter', 'neutral', 3000, 3000); const more = (): void => { for (let i = 0; i < 50; i++) step(s); }; more(); const first = s.contacts[0]!.id; add(s, def('new', c('contact'), c('newContact'), [], [TELL]), def('near', c('contact'), c('near', { km: 3 }), [], [TELL]), def('bad', c('contact'), c('hostile'), [], [TELL])); look(s, 2); expect(s.ruleLog).toEqual([]);
    const k = s.contacts[0]!; k.x = s.ship.x + 1000; k.y = s.ship.y; k.playerId = 'hostile'; s.contacts.push({ ...k, id: 999, x: s.ship.x + 9000, playerId: null, guess: 'unknown' }); look(s, 2);
    const by = (name: string): string[] => s.ruleLog.filter((a) => a.rule === s.rules.find((r) => r.name === name)!.id).map((a) => a.on); expect(by('new')).toEqual(['contact:999']); expect(by('near')).toEqual([`contact:${first}`]); expect(by('bad')).toEqual([`contact:${first}`]);
  });
  test('taskings: offered, and with nobody on it', () => {
    const s = box(), k = { id: 900, kind: 'search', title: 'Look north', brief: '', status: 'offered' as const, issuedAt: 0, deadline: null, area: { x: 0, y: 5000, r: 500 }, target: null, progress: 0, need: 1, reward: 1, penalty: 1, data: {} };
    add(s, def('yes', c('tasking'), c('offered'), [], [c('accept')]), def('who', c('tasking'), c('unmanned'), [], [c('sortie')])); look(s); s.taskings.push(k); look(s, 4);
    expect(s.taskings[0]!.status).toBe('active'); const on = s.drones.filter((d) => d.mission); expect(on.map((d) => d.type)).toEqual(['scout']); expect(on[0]!.cause).toEqual({ by: 'rule', ruleId: s.rules[1]!.id }); look(s, 8); expect(s.drones.filter((d) => d.mission).length).toBe(1);
  });
  test('a number has slack: a battery that wavers round the limit counts once', () => { const s = box(); add(s, def('t', ANY, c('batteryBelow', { value: 25 }), [], [TELL])); look(s); for (let i = 0; i < 12; i++) { N(s).battery = i % 2 ? 0.24 : 0.26; look(s); } expect(s.rules[0]!.fired).toBe(1); N(s).battery = 0.4; look(s); N(s).battery = 0.2; look(s); expect(s.rules[0]!.fired).toBe(2); });
});

describe('conditions, one by one', () => {
  const s = box(), N = tail(s, 'N-07'), x = { kind: 'drone', key: 'x', ref: { kind: 'drone', id: N.id }, name: 'N-07', drone: N } as const, room = { kind: 'comp', key: 'x', ref: { kind: 'comp', id: 'CAT' }, name: 'x', comp: s.comps.find((y) => y.id === 'CAT')! } as const;
  const is = (kind: string, args: RuleChip['args'] = {}): boolean => !!CONDITION[kind]!(s, x, args, false);
  const cases: [string, RuleChip['args'], RuleChip['args'] | null, () => void][] = [
    ['battery', { cmp: 'above', value: 50 }, { cmp: 'below', value: 50 }, () => { N.battery = 0.8; }], ['hull', { cmp: 'below', value: 60 }, { cmp: 'above', value: 60 }, () => { N.hull = 0.4; }], ['wear', { cmp: 'above', value: 20 }, { cmp: 'below', value: 20 }, () => { N.wear = 0.3; }],
    ['shots', { cmp: 'above', count: 3 }, { cmp: 'above', count: 4 }, () => { N.stores = { dart: 4 }; }], ['zone', { zone: 'plug' }, { zone: 'air' }, () => undefined], ['zone', { zone: 'deck' }, { zone: 'hangar' }, () => undefined], ['zone', { zone: 'parked' }, { zone: 'cat' }, () => undefined],
    ['type', { type: 'interceptor' }, { type: 'scout' }, () => undefined], ['stack', { cmp: 'below', count: 1 }, { cmp: 'above', count: 0 }, () => undefined], ['wind', { cmp: 'above', knots: 5 }, { cmp: 'below', knots: 5 }, () => { s.ship.wod.speed = 10 * KN; }], ['speed', { cmp: 'above', knots: 5 }, { cmp: 'above', knots: 15 }, () => { s.ship.speed = 10 * KN; }],
    ['list', { cmp: 'above', degrees: 3 }, { cmp: 'below', degrees: 3 }, () => { s.ship.list = -4 * DEG; }], ['motion', { cmp: 'above', value: 50 }, { cmp: 'below', value: 50 }, () => { s.ship.deckMotion = 0.7; }], ['bus', { bus: 'charging', cmp: 'above', notches: 2 }, { bus: 'charging', cmp: 'above', notches: 3 }, () => { s.power.got.charging = 3; }],
    ['capacitor', { cmp: 'below', value: 50 }, { cmp: 'above', value: 50 }, () => { s.power.capacitor = 0.4; }], ['heat', { cmp: 'above', value: 50 }, { cmp: 'below', value: 50 }, () => { s.power.heat = 0.6; }], ['placeFree', { group: 'hangar', count: 2 }, { group: 'deckCharger', count: 3 }, () => undefined],
    ['fatigue', { cmp: 'below', value: 60 }, { cmp: 'above', value: 60 }, () => undefined], ['range', { cmp: 'below', km: 1 }, { cmp: 'above', km: 1 }, () => undefined], ['launchOdds', { cmp: 'below', value: 100 }, { cmp: 'above', value: 100 }, () => undefined],
  ];
  test.each(cases)('%s %o and not %o', (kind, yes, not, set) => { set(); expect(is(kind, yes)).toBe(true); if (not) expect(is(kind, not)).toBe(false); });
  test('plain ones', () => {
    N.armed = true; expect(is('armed')).toBe(true); N.armed = false; expect(is('armed')).toBe(false); N.fold = 1; expect(is('folded')).toBe(true); N.mission = { kind: 'patrol', x: 0, y: 0, r: 1 }; expect(is('mission')).toBe(true); N.mission = null; expect(is('mission')).toBe(false); N.charge = 1; expect(is('charging')).toBe(true);
    expect(is('stripClear')).toBe(true); expect(is('catFree')).toBe(true); expect(is('anyFire')).toBe(false); room.comp.fire = 0.2; expect(is('anyFire')).toBe(true); room.comp.fire = 0; expect(is('teamFree', { team: 'repair' })).toBe(true); for (const t of s.teams) t.taskSource = YOU; expect(is('teamFree', { team: 'repair' })).toBe(false); expect(is('landOdds', { cmp: 'above', value: 0 })).toBe(false);
  });
  test('close to a magazine counts the rooms between', () => { const near = (id: string, rooms: number): boolean => !!CONDITION['nearMagazine']!(s, { ...room, comp: s.comps.find((y) => y.id === id)! }, { rooms }, false); expect(near('MGF', 0)).toBe(true); expect(near('RCT', 0)).toBe(false); expect(near('RCT', 3)).toBe(true); });
  test('side and certainty of a contact', () => { const o = sea(); put(o, 'freighter', 'neutral', 2000, 0); for (let i = 0; i < 50; i++) step(o); const k = o.contacts[0]!, y = { kind: 'contact', key: 'x', ref: { kind: 'contact', id: k.id }, name: k.label, contact: k } as const; k.playerId = 'hostile'; expect(CONDITION['side']!(o, y, { side: 'hostile' }, false)).toBe(true); expect(CONDITION['side']!(o, y, { side: 'neutral' }, false)).toBe(false); expect(CONDITION['sure']!(o, y, { cmp: 'above', value: 90 }, false)).toBe(true); });
});

describe('actions, one by one', () => {
  /** Give one action a reason and one look. */
  const act = (then: RuleChip, s = box(), who = 'N-07'): SimState => { add(s, def('act', c('tail', { tail: who }), c('batteryAbove', { value: 0 }), [], [then])); look(s); return s; };
  const N = (s: SimState): Drone => tail(s, 'N-07');
  test('on the ship', () => {
    expect(act(c('bus', { bus: 'charging', notches: 1 })).power.want.charging).toBe(1); expect(act(c('busFirst', { bus: 'charging' })).power.priority[0]).toBe('charging'); expect(act(c('push', { on: 'on' })).power.push).toBe(true); expect(act(c('speed', { knots: 18 })).ship.orderedSpeed).toBeCloseTo(18 * KN); expect(act(c('heading', { degrees: 90 })).ship.orderedHeading).toBeCloseTo(90 * DEG);
    expect(act(c('lift', { lift: 'L1', level: '1' })).deck.lifts[0]!.target).toBe(1);
    const s = box(); s.ship.list = 6 * DEG; act(c('counterFlood'), s); expect(s.damage.ballast.fill).toBe('port');
    for (const what of ['land', 'launch'] as const) { const w = act(c('intoWind', { for: what })), at = q.steadyWind(w, w.ship.orderedHeading, w.ship.orderedSpeed)[what === 'land' ? 'strip' : 'cat']; expect(Math.abs(at.cross) / KN).toBeLessThan(1.5); expect(at.head / KN).toBeGreaterThan(16); }
  });
  test('on deck', () => {
    const aft = act(c('go', { group: 'aft' })), m = aft.deck.moves.find((y) => y.drone === N(aft).id)!; expect(spotDef(m.to).x).toBeLessThan(0); expect(m.source).toEqual({ by: 'rule', ruleId: aft.rules[0]!.id }); expect(N(aft).cause).toEqual(m.source);
    expect(act(c('spot', { spot: 'S2' })).deck.moves[0]!.to).toBe('S2'); expect(act(c('spot', { spot: 'H5' })).deck.moves).toEqual([]); expect(N(act(c('stage'))).plan.at(-1)).toEqual({ do: 'launch' }); const half = (charge: 0 | 1): SimState => { const s = box(); N(s).battery = 0.5; N(s).charge = charge; return s; }; expect(N(act(c('charge', { rate: '2' }), half(0))).charge).toBe(2); expect(N(act(c('charge', { rate: '0' }), half(1))).charge).toBe(0);
    expect(N(act(c('load', { loadout: 'clean' }))).plan[0]).toEqual({ do: 'load', loadout: 'clean' }); const h = box(); N(h).hull = 0.5; expect(N(act(c('repair'), h)).plan[0]).toEqual({ do: 'repair' }); expect(N(act(c('lash'))).job?.kind).toBe('lash'); for (const [to, want] of [['fold', 1], ['spread', 0]] as const) { const w = box(), S = tail(w, 'S-03'); S.foldTarget = S.fold = want ? 0 : 1; expect(tail(act(c('wings', { to }), w, 'S-03'), 'S-03').foldTarget).toBe(want); }
    const n = act(c('next')); expect(n.drones.filter((d) => d.type === 'interceptor' && d.id !== N(n).id && d.plan.at(-1)?.do === 'launch').length).toBe(1); expect(tail(act(c('launch'), box(), 'S-03'), 'S-03').phase).toBe('launch');
  });
  test('in the air', () => {
    const up = (): SimState => sea({ group: [air('scout', 0, 4000), air('scout', 300, 4000, { num: 2, battery: 0.3 })] }), S = (s: SimState): Drone => tail(s, 'S-01'); const home = act(c('recall'), up(), 'S-01'); expect(S(home).phase).toBe('return');
    const wait = (): SimState => { const s = up(); for (const d of s.drones) { d.phase = 'marshal'; d.leg = 0; s.deck.stack.push(d.id); } return s; }; expect(S(act(c('land', {}), wait(), 'S-01')).cleared).toBe(true); const h = wait(); S(h).cleared = true; expect(S(act(c('hold'), h, 'S-01')).cleared).toBe(false);
    const last = wait(), ids = [...last.deck.stack]; act(c('front'), last, 'S-02'); expect(last.deck.stack).toEqual([ids[1], ids[0]]); const sorted = act(c('sortStack'), wait(), 'S-01'); expect(sorted.deck.stack).toEqual([ids[1], ids[0]]); const b = act(c('bringIn', { odds: 0 }), wait(), 'S-01'); expect(b.deck.stack).toEqual([ids[1], ids[0]]); expect(b.drones.every((d) => d.cleared)).toBe(true);
    const down = act(c('keepDown'), box(), 'S-03'); expect(applyOrder(down, { type: 'launch', drone: tail(down, 'S-03').id, force: true }, YOU).ok).toBe(true);
  });
  test('with the crew', () => {
    const fire = (then: RuleChip): SimState => { const s = box(); s.comps.find((x) => x.id === 'CAT')!.fire = 0.4; add(s, def('crew', c('comp'), c('fire'), [], [then])); look(s, 2); return s; };
    const two = fire(c('team', { task: 'firefight', count: 2 })), sent = two.teams.filter((t) => t.task.kind === 'firefight'); expect(sent.length).toBe(2); expect(sent.every((t) => t.taskSource.by === 'rule')).toBe(true); const shut = fire(c('seal')), ds = shut.doors.filter((d) => d.id.split('-').includes('CAT')); expect(ds.length).toBeGreaterThan(0); expect(ds.every((d) => d.state === 'sealed' && d.cause?.by === 'rule')).toBe(true);
    const s = box(); s.doors.forEach((d) => { if (d.id.includes('CAT')) d.state = 'sealed'; }); s.comps.find((x) => x.id === 'CAT')!.fire = 0.4; add(s, def('crew', c('comp'), c('fire'), [], [c('open')])); look(s, 2); expect(s.doors.filter((d) => d.id.split('-').includes('CAT')).every((d) => d.state === 'open')).toBe(true);
  });
  test('alarm and stopped clock are said once, and the game stops', () => { const g = new Game(); g.start(SCENARIOS.sandbox!, 1); g.order({ type: 'ruleAdd', def: def('Stop', SHIP, c('stripClear'), [], [c('pause')]) }); g.update(0.2); g.update(0.2); expect(g.paused).toBe(true); g.paused = false; for (let i = 0; i < 20; i++) g.update(0.2); expect(g.paused).toBe(false); expect(g.state.reports.filter((r) => r.text === 'Clock stopped. Look at the ship.').length).toBe(1); });
});

describe('who has the say', () => {
  const watts = (name: string, notches: number, ifs: RuleChip[] = [], more: Partial<RuleDef> = {}): RuleDef => def(name, SHIP, c('stripClear'), ifs, [c('bus', { bus: 'charging', notches })], more);
  test('the higher rule wins, the loser knows by whom and since when, and gets its turn afterwards', () => {
    const s = box(); add(s, watts('Low', 2)); look(s); expect(s.power.want.charging).toBe(2); applyOrder(s, { type: 'ruleAdd', def: watts('High', 5, [c('capacitor', { cmp: 'above', value: 50 })]), index: 0 }, YOU); look(s); expect(s.power.want.charging).toBe(5); const at = s.time;
    expect(now(s, 'Low').mood).toBe('overridden'); expect(now(s, 'Low').tasks[0]).toMatchObject({ by: s.rules[0]!.id, since: at }); expect(now(s, 'Low').line).toContain('"High"'); expect(q.ruleDriving(s, { kind: 'bus', id: 'charging' })?.name).toBe('High'); expect(s.clashes.length).toBe(1); expect(s.clashes[0]).toMatchObject({ winner: s.rules[0]!.id, loser: s.rules[1]!.id, ref: { kind: 'bus', id: 'charging' } });
    look(s, 40); expect(s.clashes.length).toBe(1); expect(s.rules.map((r) => r.fired)).toEqual([1, 1]); s.power.capacitor = 0.1; look(s, 6); expect(s.power.want.charging).toBe(2); expect(q.ruleDriving(s, { kind: 'bus', id: 'charging' })?.name).toBe('Low');
  });
  test('the order of the list decides, and moving a rule changes who wins', () => { const s = box(); add(s, watts('A', 1), watts('B', 6)); look(s, 3); expect(s.power.want.charging).toBe(1); expect(give(s, { type: 'ruleOrder', ids: s.rules.map((r) => r.id).reverse() })).toBe('ok'); look(s, 8); expect(s.power.want.charging).toBe(6); });
  test('power goes back when the reason ends, the rule is switched off or deleted', () => {
    const s = box(), usual = s.power.want.charging; add(s, watts('X', 5, [c('capacitor', { cmp: 'above', value: 50 })])); look(s); expect(s.power.want.charging).toBe(5); s.power.capacitor = 0.1; look(s); expect(s.power.want.charging).toBe(usual); s.power.capacitor = 1; look(s, 3); expect(s.power.want.charging).toBe(5);
    give(s, { type: 'ruleSwitch', rule: s.rules[0]!.id, on: false }); expect(s.power.want.charging).toBe(usual); give(s, { type: 'ruleSwitch', rule: s.rules[0]!.id, on: true }); look(s); expect(s.power.want.charging).toBe(5); give(s, { type: 'ruleDelete', rule: s.rules[0]!.id }); expect(s.power.want.charging).toBe(usual);
  });
  test('the player is above the rules: what he changes stays, and he is told', () => { const s = box(); add(s, watts('X', 5)); look(s); give(s, { type: 'power', bus: 'charging', notches: 1 }); look(s, 40); expect(s.power.want.charging).toBe(1); expect(now(s, 'X').tasks[0]).toMatchObject({ mood: 'yours', by: 'player' }); expect(s.clashes[0]).toMatchObject({ winner: 'player' }); s.deck.strip.foul = [{ kind: 'strip', id: 0 }]; look(s); s.deck.strip.foul = []; look(s); expect(s.power.want.charging).toBe(5); });
  test('a drone under the player\'s hand is left alone, and the rule waits its turn', () => {
    const s = box(), N = tail(s, 'N-07'); N.manual = true; add(s, def('X', c('tail', { tail: 'N-07' }), c('batteryAbove', { value: 0 }), [], [c('go', { group: 'aft' })])); look(s, 30); expect(s.deck.moves).toEqual([]); expect(now(s, 'X')).toMatchObject({ mood: 'waiting', why: { code: 'manual', fix: { type: 'releaseManual', drone: N.id } } }); give(s, { type: 'releaseManual', drone: N.id }); look(s, 3); expect(s.deck.moves.length).toBe(1);
  });
  test('a drone the player sent up comes back under the rules once it is home, and no sooner', () => {
    const s = sea({ group: [air('scout', 0, 3000, { battery: 0.6 })], kn: 14 }), d = s.drones[0]!; add(s, def('Down', SHIP, c('stackOf', { count: 1 }), [], [c('bringIn', { odds: 0 })])); give(s, { type: 'recall', drone: d.id }); expect(d.manual).toBe(true);
    for (let i = 0; i < 3000 && d.phase !== 'marshal'; i++) step(s); for (let i = 0; i < 100; i++) step(s); expect(d.cleared).toBe(false); expect(now(s, 'Down')).toMatchObject({ mood: 'waiting', why: { code: 'manual', fix: { type: 'releaseManual', drone: d.id } } }); for (let i = 0; i < 150; i++) step(s); expect(d.manual).toBe(false); expect(d.cleared).toBe(true); expect(d.cause).toEqual({ by: 'rule', ruleId: s.rules[0]!.id });
  });
  test('told to hold by the player, it holds until he lets go', () => {
    const s = sea({ group: [air('scout', 0, 3000)], kn: 14 }), d = s.drones[0]!; add(s, def('Down', SHIP, c('stackOf', { count: 1 }), [], [c('bringIn', { odds: 0 })])); d.phase = 'marshal'; d.leg = 0; s.deck.stack.push(d.id); s.ruleLoad.next = 1e9; give(s, { type: 'land', drone: d.id }); give(s, { type: 'waveOff', drone: d.id }); s.ruleLoad.next = 0;
    for (let i = 0; i < 900; i++) step(s); expect(d.cleared).toBe(false); expect(d.manual).toBe(true); give(s, { type: 'releaseManual', drone: d.id }); for (let i = 0; i < 20; i++) step(s); expect(d.cleared || d.phase !== 'marshal').toBe(true);
  });
  test('just landed is not forgotten while the player still has the drone, unless he sends it somewhere', () => {
    for (const mine of [false, true]) { const s = box(), N = tail(s, 'N-07'); N.manual = true; add(s, def('X', ANY, c('landed'), [], [c('go', { group: 'aft' })])); look(s, 2); N.landing = { odds: { good: 1, bolter: 0, hard: 0, crash: 0 }, wire: 3, offset: 0, factors: [], hard: false }; look(s, 300); expect(s.rules[0]!.tasks.length).toBe(1); if (mine) { give(s, { type: 'move', drone: N.id, to: 'S2' }); look(s); } N.manual = false; look(s, 3); expect(s.deck.moves.map((m) => m.source.by)).toEqual([mine ? 'player' : 'rule']); }
  });
  test('else: the next action is tried when the first cannot be done', () => { const s = box(); for (const id of ['A4', 'A5', 'S1', 'S2', 'H1', 'H2', 'H5', 'H6']) s.deck.closedSpots[id] = { code: 'x', text: 'x', refs: [] }; const R = tail(s, 'N-04'); add(s, def('X', c('tail', { tail: 'N-04' }), c('batteryAbove', { value: 0 }), [], [c('go', { group: 'charger' }), c('go', { group: 'bow' })])); look(s); const m = s.deck.moves.find((y) => y.drone === R.id)!; expect(spotDef(m.to)).toMatchObject({ charger: false, level: 0 }); });
  test('two drones of one rule never get the same spot', () => { const s = box(); add(s, def('X', c('type', { type: 'interceptor' }), c('batteryAbove', { value: 0 }), [], [c('go', { group: 'aft' })])); look(s, 4); const to = s.deck.moves.map((m) => m.to); expect(to.length).toBeGreaterThan(2); expect(new Set(to).size).toBe(to.length); });
  test('ask first: nothing happens before the answer, no answer means no', () => {
    const make = (): SimState => { const s = box(); add(s, watts('X', 5, [], { ask: true })); look(s, 3); expect(s.power.want.charging).toBe(3); expect(s.ruleAsks.length).toBe(1); expect(now(s, 'X').mood).toBe('asking'); return s; };
    const yes = make(); expect(give(yes, { type: 'ruleAnswer', ask: yes.ruleAsks[0]!.id, yes: true })).toBe('ok'); look(yes); expect(yes.power.want.charging).toBe(5); expect(yes.ruleAsks).toEqual([]); const no = make(); give(no, { type: 'ruleAnswer', ask: no.ruleAsks[0]!.id, yes: false }); look(no, 20); expect(no.power.want.charging).toBe(3); const late = make(); look(late, 80); expect(late.power.want.charging).toBe(3); expect(late.ruleAsks).toEqual([]);
  });
});

describe('when rules go wrong', () => {
  const said = (s: SimState, re: RegExp): number => s.reports.filter((r) => re.test(r.text)).length;
  test('a refused rule says why, tries less and less often, and does not flood the radio', () => {
    const s = box(); add(s, def('No room', c('tail', { tail: 'N-07' }), c('batteryAbove', { value: 0 }), [], [c('spot', { spot: 'H5' })])); look(s, 1200); const t = s.rules[0]!.tasks[0]!; expect(t.tries).toBeGreaterThan(5); expect(t.tries).toBeLessThan(40); expect(now(s, 'No room')).toMatchObject({ mood: 'refused', why: { code: 'occupied' } }); expect(now(s, 'No room').line).toContain('S-01 is on H5'); expect(s.reports.filter((r) => r.cause?.by === 'rule' && r.cause.ruleId === s.rules[0]!.id).map((r) => r.text)).toEqual(['Nothing to be done for N-07 yet. S-01 is on H5.']);
  });
  test('two rules undoing each other: reported by name, the lower one stands down, the log stays quiet', () => {
    const s = box(), swap = (name: string, from: string, to: string): RuleDef => def(name, c('tail', { tail: 'N-07' }), c('batteryAbove', { value: 0 }), [c('zone', { zone: from })], [c('go', { group: to })]); add(s, swap('Up', 'plug', 'ready'), swap('Down', 'parked', 'deckCharger')); s.rules[1]!.ifs[0] = c('zone', { zone: 'plug' }, true); const N = tail(s, 'N-07');
    // The tow is done at once here, so the quarrel shows in a minute.
    for (let i = 0; i < 400; i++) { look(s); const m = s.deck.moves.find((y) => y.drone === N.id); const to = m?.to ?? (N.plan[0]?.do === 'goto' ? N.plan[0].to : null); if (to) { s.deck.moves = []; N.plan = []; N.place = { kind: 'spot', spot: to }; } }
    expect(said(s, /"Up" and "Down" keep undoing each other over N-07.*"Down" stands down/)).toBeGreaterThan(0); expect(s.rules[1]!.rests).toBeGreaterThan(0); expect(s.rules[0]!.fired + s.rules[1]!.fired).toBeLessThan(20); expect(s.reports.length).toBeLessThan(25);
  });
  test('a rule running in circles stands down, and longer every time', () => { const s = box(); add(s, def('Again', SHIP, c('every', { seconds: 10 }), [], [TELL])); look(s, 1200); expect(s.rules[0]!.rests).toBeGreaterThan(1); expect(s.rules[0]!.restWhy?.code ?? 'loop').toBe('loop'); expect(said(s, /did the same 6 times/)).toBeGreaterThan(0); expect(s.rules[0]!.fired).toBeLessThan(30); });
  test('no set of rules can flood orders or log', () => { const s = box(); add(s, ...Array.from({ length: 12 }, (_, i) => def(`Shout ${i}`, ANY, c('every', { seconds: 10 }).kind ? c('batteryAbove', { value: 0 }) : TELL, [], [TELL]))); look(s, 120); const n = s.ruleLog.length; expect(n).toBeLessThanOrEqual(RULES.busiest + RULES.hands); expect(said(s, /more than the ship can follow/)).toBe(1); });
  test('too many rules for the operations teams act later, and with nobody there later still', () => {
    const s = box(); add(s, ...Array.from({ length: 14 }, (_, i) => watts(i))); look(s); expect(s.ruleLoad.delay).toBe(2 * RULES.perExtra); expect(said(s, /14 rules, and we can follow 12/)).toBe(1); expect(q.ruleConflicts(s).some((k) => k.kind === 'load')).toBe(true); const at = s.tick; look(s); expect(s.tick - at).toBe(RULES.every + 40); s.ruleLoad.capacity = 0; look(s); expect(s.ruleLoad.delay).toBe(RULES.slowest);
    function watts(i: number): RuleDef { return def(`W${i}`, SHIP, c('stripFoul'), [], [c('bus', { bus: 'charging', notches: i % 6 })]); }
  });
  test('a rest between two goes at the same drone', () => { const s = box(); add(s, def('X', c('tail', { tail: 'N-07' }), c('batteryBelow', { value: 50 }), [], [TELL], { cooldown: 100 })); const N = tail(s, 'N-07'); for (let i = 0; i < 60; i++) { N.battery = i % 4 < 2 ? 0.9 : 0.2; look(s); } expect(s.rules[0]!.fired).toBe(1); });
});

describe('quarrels seen in advance', () => {
  const kinds = (...defs: RuleDef[]): string[] => { const s = box(); add(s, ...defs); return q.ruleConflicts(s).map((k) => k.kind); }, type = (t: string): RuleChip => c('type', { type: t }), low = c('batteryBelow', { value: 25 });
  test('the starter set has none, with every rule on', () => { expect(kinds(...STARTER_RULES.map((r) => ({ ...r, enabled: true })))).toEqual([]); });
  test('both want one thing', () => { expect(kinds(def('a', SHIP, c('list', { degrees: 3 }), [], [c('speed', { knots: 5 })]), def('b', SHIP, c('stackOf', { count: 1 }), [], [c('speed', { knots: 20 })]))).toEqual(['fight']); });
  test('not when they can never meet: other drones, other numbers, other places', () => {
    expect(kinds(def('a', type('scout'), low, [], [c('go', { group: 'aft' })]), def('b', type('interceptor'), low, [], [c('go', { group: 'bow' })]))).toEqual([]); expect(kinds(def('a', ANY, low, [], [c('go', { group: 'aft' })]), def('b', ANY, c('batteryAbove', { value: 90 }), [], [c('go', { group: 'bow' })]))).toEqual([]);
    expect(kinds(def('a', ANY, c('stacked'), [], [c('land')]), def('b', ANY, c('landed'), [], [c('hold')]))).toEqual([]); expect(kinds(def('a', ANY, c('stacked'), [], [c('land')]), def('b', ANY, c('stacked'), [c('battery', { cmp: 'above', value: 50 })], [c('hold')]))).toContain('never');
  });
  test('back and forth, shut in, one spot for many, nobody left', () => {
    expect(kinds(def('up', ANY, c('batteryAbove', { value: 90 }), [c('zone', { zone: 'plug' })], [c('go', { group: 'ready' })]), def('down', ANY, c('batteryAbove', { value: 50 }), [c('zone', { zone: 'plug' }, true)], [c('go', { group: 'charger' })]))).toContain('loop');
    expect(kinds(def('send', c('comp'), c('fire'), [], [c('team', { task: 'firefight', count: 1 })]), def('shut', c('comp'), c('fire'), [], [c('seal')]))).toContain('trap'); expect(kinds(def('a', ANY, low, [], [c('spot', { spot: 'A5' })]))).toEqual(['crowd']); expect(kinds(def('a', c('tail', { tail: 'X-99' }), low, [], [c('recall')]))).toEqual(['nobody']);
  });
  test('a rule can be tried without touching the ship', () => { const s = box(), before = JSON.stringify(s), t = q.ruleTry(s, def('x', c('type', { type: 'interceptor' }), c('batteryAbove', { value: 0 }), [], [c('go', { group: 'aft' })])); expect(JSON.stringify(s)).toBe(before); expect(t.length).toBe(s.drones.filter((d) => d.type === 'interceptor').length); expect(t.every((x) => x.ok || !!x.why)).toBe(true); expect(t.some((x) => x.ok && / to A\d/.test(x.text))).toBe(true); });
});

describe('the book', () => {
  test('refused rules change nothing and say why in plain words', () => {
    const s = box(); add(s, STARTER_RULES[0]!); const before = JSON.stringify(s), good = STARTER_RULES[1]!, bad: [Partial<RuleDef>, string][] = [[{ name: ' ' }, 'noName'], [{ name: 'x'.repeat(41) }, 'longName'], [{ when: c('magic') }, 'badWord'], [{ when: c('toString') }, 'badWord'], [{ when: c('batteryBelow', { value: 200 }) }, 'range'], [{ when: c('batteryBelow', {}) }, 'badNumber'], [{ when: c('batteryBelow', { value: NaN }) }, 'badNumber'], [{ when: c('fire') }, 'mismatch'], [{ then: [] }, 'noAction'], [{ then: [c('spot', { spot: 'Z9' })] }, 'badChoice'], [{ then: [c('recall'), c('recall'), c('recall'), c('recall')] }, 'manyThens'], [{ ifs: Array(5).fill(c('stripClear')) as RuleChip[] }, 'manyIfs'], [{ scope: c('type', { type: 'zeppelin' }) }, 'badChoice'], [{ cooldown: -1 }, 'range'], [{ then: [c('recall', {}, true)] }, 'noNot']];
    for (const [part, code] of bad) { const r = applyOrder(s, { type: 'ruleAdd', def: { ...good, ...part } }, YOU); expect(r.ok ? 'ok' : r.reason.code, JSON.stringify(part)).toBe(code); if (!r.ok) expect(r.reason.text).toMatch(/^[A-Z"].{8,}/); expect(give(s, { type: 'ruleEdit', rule: s.rules[0]!.id, def: { ...good, ...part } })).toBe(code); }
    expect(give(s, { type: 'ruleOrder', ids: [] })).toBe('badOrder'); expect(give(s, { type: 'ruleDelete', rule: 999 })).toBe('noRule'); expect(give(s, { type: 'ruleSwitch', rule: s.rules[0]!.id, on: true })).toBe('already'); expect(give(s, { type: 'ruleAnswer', ask: 1, yes: true })).toBe('noAsk'); expect(JSON.stringify(s)).toBe(before);
  });
  test('add at a place, edit, move, delete, and no more than the book holds', () => {
    const s = box(); add(s, STARTER_RULES[0]!, STARTER_RULES[1]!); applyOrder(s, { type: 'ruleAdd', def: STARTER_RULES[2]!, index: 1 }, YOU); expect(s.rules.map((r) => r.name)).toEqual([0, 2, 1].map((i) => STARTER_RULES[i]!.name)); const id = s.rules[1]!.id; give(s, { type: 'ruleEdit', rule: id, def: { ...STARTER_RULES[2]!, name: 'Mine' } }); expect(s.rules[1]).toMatchObject({ id, name: 'Mine' }); give(s, { type: 'ruleDelete', rule: id }); expect(s.rules.length).toBe(2);
    while (s.rules.length < RULES.most) add(s, STARTER_RULES[0]!); expect(give(s, { type: 'ruleAdd', def: STARTER_RULES[0]! })).toBe('full');
  });
  test('changes in the pause can be taken back like any order', () => { const g = new Game(); g.start(SCENARIOS.sandbox!, 1); g.update(0.2); g.paused = true; const before = JSON.stringify(g.state); g.order({ type: 'ruleAdd', def: STARTER_RULES[0]! }); expect(g.state.rules.length).toBe(1); expect(g.undo()).toBe(true); expect(JSON.stringify(g.state)).toBe(before); });
  test('switched on late, a rule does not react to what is long past', () => { const s = box(), N = tail(s, 'N-07'); N.landing = { odds: { good: 1, bolter: 0, hard: 0, crash: 0 }, wire: 3, offset: 0, factors: [], hard: false }; add(s, def('X', ANY, c('landed'), [], [c('go', { group: 'aft' })])); look(s, 5); expect(s.deck.moves).toEqual([]); });
});

describe('rules alone', () => {
  test('work a quiet deck for 20 minutes without losing anybody', () => {
    const p = playRules(SCENARIOS.sandbox!, 1, DECK_DRILL, 1200, (s) => { if (s.tick % 20 === 0) expect(checkInvariants(s)).toEqual([]); }); expect(p.lost).toEqual([]); expect(p.launches).toBeGreaterThan(8); expect(p.landings).toBeGreaterThan(6); expect(p.state.confidence).toBe(100); expect(p.state.reports.length).toBeLessThan(200);
    // The deck would tow them to a plug anyway. The rule still shows as the one that did it.
    expect(p.fired['After landing, plug in']).toBe(p.landings); expect(p.state.reports.some((r) => /^N-\d\d to /.test(r.text) && r.cause?.by === 'rule' && r.cause.ruleId === p.state.rules.find((x) => x.name === 'After landing, plug in')!.id)).toBe(true);
    for (const r of p.state.reports) expect(r.text).not.toMatch(/undefined|NaN|\{/);
  }, 60000);
  test('bring the first watch home', () => { const p = playRules(SCENARIOS.firstWatch!, 1, RULES_ONLY, 1500); expect(p.lost).toEqual([]); expect(p.state.outcome?.won).toBe(true); }, 60000);
  test('the same seed gives the same watch, also from a save in the middle', () => {
    const go = (save: boolean): string => { let s = createState(SCENARIOS.sandbox!, 5); for (const d of DECK_DRILL) applyOrder(s, { type: 'ruleAdd', def: d }, YOU); for (let i = 0; i < 4000; i++) { step(s); if (save && i % 997 === 0) s = JSON.parse(JSON.stringify(s)) as SimState; } return JSON.stringify(s); }; const a = go(false); expect(go(false)).toBe(a); expect(go(true)).toBe(a);
  }, 60000);
  test('twenty rules cost less than a tenth of a millisecond a step', () => {
    const s = createState(SCENARIOS.sandbox!, 1); add(s, ...[...DECK_DRILL, ...RULES_ONLY, ...STARTER_RULES.map((r) => ({ ...r, enabled: true }))].slice(0, 20)); expect(s.rules.length).toBe(20); let ms = 0; const steps = 6000;
    // Time this thread really worked. On a busy machine the clock on the wall also counts the time it stood waiting for its turn.
    const now = (): number => { const c = process.threadCpuUsage(); return (c.user + c.system) / 1000; };
    for (let i = 0; i < steps; i++) { s.ruleLoad.capacity = 24; s.tick++; s.time = s.tick / 10; const t = now(); rulesSystem(s); ms += now() - t; s.tick--; const next = s.ruleLoad.next; s.ruleLoad.next = 1e9; step(s); s.ruleLoad.next = next; } expect(ms).toBeGreaterThan(0); expect(ms / steps).toBeLessThan(0.1);
  }, 60000);
  test('books full of nonsense keep the ship in one piece and the radio readable', () => {
    for (const seed of [3, 28, 41, 60]) { const o = nonsense(seed, 200); expect(o.busiest, `seed ${seed}`).toBeLessThanOrEqual(RULES.busiest + RULES.hands); expect(o.reports, `seed ${seed}`).toBeLessThan(40); }
  }, 60000);
  test('a real run keeps clean, deck and all', () => { const s = box(); add(s, ...STARTER_RULES.map((r) => ({ ...r, enabled: true }))); run(s, 120); });
});
