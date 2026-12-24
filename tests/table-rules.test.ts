import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from '../src/game/game.ts';
import { q, SCENARIOS, type RuleDef, type SimState } from '../src/sim/index.ts';
import { ACTIONS, CONDITIONS, RULES, SCOPES, STARTER_RULES, TRIGGERS } from '../src/sim/data/rules.ts';
import { actionsFor } from '../src/view/table/actions.ts';
import { causeFlag } from '../src/view/table/ctx.ts';
import { Interact } from '../src/view/table/interact.ts';
import { aboutOf, blank, bookWith, defFrom, draftOf, gapOf, nameFor, numbered, placeOf, quick, ruleLine, saveOrders, sentence, setChip, starterLeft, starterOrders, tilesFor, tokens, wordsOf, type Draft, type Slot } from '../src/view/table/rulewords.ts';

let game: Game, act: Interact; const s = (): SimState => game.state;
beforeEach(() => { game = new Game(); game.start(SCENARIOS.sandbox!, 1); game.skip(0.1); act = new Interact(game); });
/** What a player presses: the tile with these words, for the gap that is open. */
const press = (d: Draft, slot: Slot, label: string, not = false): void => { const t = tilesFor(s(), slot, slot.part === 'scope' ? null : aboutOf(d.scope)).find((x) => x.label === label); expect(t, label).toBeTruthy(); setChip(d, slot, { ...t!.chip, args: { ...t!.chip.args }, ...(not ? { not: true } : {}) }); };

describe('writing a rule', () => {
  it('"when a scout is below 30 percent bring it home, unless a tasking needs it" takes six choices and reads like that', () => {
    const d = blank(s()); expect(sentence(d)).toBe('When who? does what?, do what?.'); expect(gapOf(d)).toEqual({ part: 'scope' });
    press(d, { part: 'scope' }, 'Scout'); expect(gapOf(d)).toEqual({ part: 'when' }); press(d, { part: 'when' }, 'has less than … percent battery'); d.when!.args['value'] = 30; press(d, { part: 'then', i: 0 }, 'call it home'); expect(gapOf(d)).toBeNull(); press(d, { part: 'if', i: 0 }, 'a tasking needs it', true);
    expect(sentence(d)).toBe('When any scout has less than 30 percent battery, call it home, unless a tasking needs it.'); const def = defFrom(s(), d)!; expect(def.name).toBe('Scout, battery under 30%: call it home'); expect(q.ruleRefusal(s(), def)).toBeNull();
    expect(act.orders(saveOrders(s(), d, def))).toBe(true); expect(s().rules.at(-1)!.ifs).toEqual([{ kind: 'tasked', not: true, args: {} }]);
  });
  it('a scout on a tasking stays out, one without comes home', () => {
    const d = blank(s()); press(d, { part: 'scope' }, 'Scout'); press(d, { part: 'when' }, 'has less than … percent battery'); d.when!.args['value'] = 30; press(d, { part: 'then', i: 0 }, 'call it home'); press(d, { part: 'if', i: 0 }, 'a tasking needs it', true); act.orders(saveOrders(s(), d, defFrom(s(), d)!));
    // Close enough and full enough that the safety return, which no rule can overrule, stays out of it.
    s().taskings.push({ id: 900, kind: 'search', title: 'Look', brief: '', status: 'active', issuedAt: 0, deadline: null, area: { x: 900, y: 0, r: 400 }, target: null, progress: 0, need: 99, reward: 0, penalty: 0, data: {} });
    const out = s().drones.filter((x) => x.type === 'scout'); expect(out.length).toBeGreaterThan(1); out.forEach((x, i) => { x.place = { kind: 'air' }; x.phase = 'station'; x.battery = 0.28; Object.assign(x.pose, { x: 900, y: 400 * i, z: 200 }); x.speed = 40; const m = q.missionForTasking(s(), x, s().taskings.at(-1)!); if ('code' in m) throw new Error(m.text); x.mission = i ? { kind: 'patrol', x: 900, y: 0, r: 300 } : m; }); game.skip(2);
    expect(out[0]!.mission).not.toBeNull(); expect(out[0]!.cause).toBeNull(); expect(out[1]!.cause).toEqual({ by: 'rule', ruleId: s().rules[0]!.id });
  });
  it('every tile gives a chip the crew understands, and no tile is only dots', () => {
    for (const scope of tilesFor(s(), { part: 'scope' }, null)) {
      const about = aboutOf(scope.chip)!; expect(q.newChip(s(), SCOPES, scope.chip.kind)).toBeTruthy();
      for (const slot of [{ part: 'when' }, { part: 'if', i: 0 }, { part: 'then', i: 0 }] as Slot[]) { const tiles = tilesFor(s(), slot, about); expect(new Set(tiles.map((t) => t.label)).size).toBe(tiles.length); for (const t of tiles) { expect(t.label.replace(/[…\s]/g, '').length, t.label).toBeGreaterThan(4); expect(wordsOf(slot.part)[t.chip.kind]!.about).toContain(about); } }
    }
    for (const w of [TRIGGERS, CONDITIONS, ACTIONS]) for (const x of Object.values(w)) for (const a of x.args) if (a.type === 'number') { const v = quick(a); expect(v.length).toBeGreaterThan(2); expect(v.length).toBeLessThan(15); for (const n of v) { expect(n).toBeGreaterThanOrEqual(a.min); expect(n).toBeLessThanOrEqual(a.max); } }
  });
  it('a new subject keeps what still fits and drops the rest', () => { const d = draftOf(s(), STARTER_RULES[1]!, null); press(d, { part: 'scope' }, 'Interceptor'); expect(d.when?.kind).toBe('batteryBelow'); expect(d.ifs).toHaveLength(1); press(d, { part: 'scope' }, 'The ship'); expect(d.when).toBeNull(); expect(d.ifs).toHaveLength(0); expect(d.then).toHaveLength(0); });
  it('pieces add up to the sentence, and every setting can be pressed', () => { for (const r of STARTER_RULES) { const t = tokens(r); expect(t.map((x) => x.s).join('')).toBe(sentence(r)); expect(t.filter((x) => x.t === 'arg').length).toBe([[SCOPES, r.scope], [TRIGGERS, r.when], ...r.ifs.map((c) => [CONDITIONS, c]), ...r.then.map((c) => [ACTIONS, c])].reduce((n, [w, c]) => n + (w as typeof ACTIONS)[(c as RuleDef['when']).kind]!.args.length, 0)); } });
  it('names are made up, fit, and are never given twice', () => { act.orders(starterOrders(s())); for (const r of STARTER_RULES) { const d = draftOf(s(), r, null), n = nameFor(s(), d); expect(n.length).toBeLessThanOrEqual(RULES.nameLength); d.name = ''; act.orders(saveOrders(s(), d, defFrom(s(), d)!)); expect(nameFor(s(), { ...d, id: null })).not.toBe(n); } });
  it('changing a rule and its place goes out as an edit and a new order', () => { act.orders(starterOrders(s())); const r = s().rules[3]!, d = draftOf(s(), r, r.id); d.ask = true; d.index = 0; act.orders(saveOrders(s(), d, defFrom(s(), d)!)); expect(s().rules[0]!.id).toBe(r.id); expect(s().rules[0]!.ask).toBe(true); expect(s().rules).toHaveLength(9); expect(bookWith(s(), d, defFrom(s(), d)!).map((x) => x.id)).toEqual(s().rules.map((x) => x.id)); });
});

describe('the book on the table', () => {
  it('the starter book loads once, and only what is missing', () => { expect(starterLeft(s())).toHaveLength(9); act.orders(starterOrders(s())); expect(s().rules.map((r) => r.enabled)).toEqual(STARTER_RULES.map((r) => r.enabled)); expect(starterOrders(s())).toHaveLength(0); });
  it('First watch starts with an empty book', () => { game.start(SCENARIOS.firstWatch!, 1); game.skip(5); expect(s().rules).toHaveLength(0); });
  it('rules are called by their place, not by their number inside', () => { act.orders(starterOrders(s())); const r = s().rules[2]!; expect(r.id).not.toBe(3); expect(causeFlag(s(), { by: 'rule', ruleId: r.id })).toBe('Rule 3'); expect(placeOf(s(), r.id)).toBe(3); expect(causeFlag(s(), { by: 'rule', ruleId: 9999 })).toBe(''); expect(numbered(s().rules, `"${r.name}" wins`)).toBe(`3. ${r.name} wins`); });
  it('taking over leaves power as it is and the rule keeps off, switching off lets it go back', () => {
    const def: RuleDef = { name: 'More for charging', enabled: true, scope: { kind: 'ship', args: {} }, when: { kind: 'stripClear', args: {} }, ifs: [], then: [{ kind: 'bus', args: { bus: 'charging', notches: 5 } }], cooldown: 0 }, bus = { kind: 'bus', id: 'charging' } as const, was = s().power.want.charging;
    game.order({ type: 'ruleAdd', def }); game.skip(3); expect(s().power.want.charging).toBe(5); expect(ruleLine(s(), bus)).toBe('Rule 1: When the ship has a clear strip, give charging 5 notches.'); expect(actionsFor(s(), bus).map((a) => a.id)).toEqual(['ruleTake', 'ruleOff', 'ruleSee']);
    expect(act.run(bus, 'ruleTake')).toBe(true); expect(actionsFor(s(), bus)).toHaveLength(0); game.skip(20); expect(s().power.want.charging).toBe(5); game.order({ type: 'power', bus: 'charging', notches: was }); game.skip(20); expect(s().power.want.charging).toBe(was);
    expect(act.run(bus, 'ruleTake')).toBe(false); expect(game.order({ type: 'ruleTake', ref: bus }).ok).toBe(false);
  });
  it('a rule speaks of the drone in its hands, not of the last one', () => {
    act.orders(starterOrders(s())); const at = (tail: string, x: number, phase: 'station' | 'return'): void => { const d = s().drones.find((y) => y.tail === tail)!; d.place = { kind: 'air' }; d.phase = phase; d.battery = 0.24; Object.assign(d.pose, { x, y: 0, z: 200 }); d.speed = 40; if (phase === 'station') d.mission = { kind: 'patrol', x, y: 0, r: 300 }; }, line = (): string => q.rulesNow(s())[1]!.line;
    at('S-03', 900, 'station'); game.skip(1.5); expect(line()).toContain('S-03'); s().drones.find((y) => y.tail === 'S-03')!.battery = 1; game.skip(1.5);
    // This one was on its way home before the rule looked, so the rule had nothing to order and nothing to log.
    at('N-12', 2500, 'return'); game.skip(1.5); expect(s().rules[1]!.holds.at(-1)?.key).toContain(String(s().drones.find((y) => y.tail === 'N-12')!.id)); expect(line()).toBe('N-12: call it home');
  });
  it('a drone taken over stays with the player until let go', () => {
    act.orders(starterOrders(s())); const d = s().drones.find((x) => x.tail === 'S-03')!, id = s().rules[0]!.id; d.cause = { by: 'rule', ruleId: id }; const ref = { kind: 'drone', id: d.id } as const; expect(actionsFor(s(), ref).some((a) => a.id === 'ruleTake')).toBe(true); act.run(ref, 'ruleTake'); game.skip(60); expect(d.manual).toBe(true); expect(ruleLine(s(), ref)).toBe(''); expect(act.run(ref, 'release')).toBe(true); expect(d.manual).toBe(false);
  });
});
