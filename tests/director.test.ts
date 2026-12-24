import { describe, expect, test } from 'vitest';
import { applyOrder, createState, q, SCENARIOS, step } from '../src/sim/index.ts';
import { DEG } from '../src/sim/core/math.ts';
import { STRIP } from '../src/sim/data/layout.ts';
import { setPlace, stripPoint } from '../src/sim/systems/deck/api.ts';
import { DIRECTOR } from '../src/sim/data/director.ts';
import { ACTS, CONDS } from '../src/sim/systems/director/vocab.ts';
import type { Act, Cond } from '../src/sim/data/scenario.ts';

const walkConds = (cs: Cond[]): Cond[] => cs.flatMap((c) => [c, ...(c['cond'] ? walkConds([c['cond'] as Cond]) : []), ...(c['conds'] ? walkConds(c['conds'] as Cond[]) : [])]);

describe('scenarios', () => {
  test('use only words the director knows, and plain data', () => {
    for (const def of Object.values(SCENARIOS)) {
      expect(JSON.parse(JSON.stringify(def))).toEqual(def);
      const conds = walkConds([...def.beats.flatMap((b) => b.when), ...def.win.when, ...def.lose.flatMap((l) => l.when), ...(def.coach ?? []).flatMap((c) => [...c.done, ...(c.when ?? [])])]);
      for (const c of conds) expect(Object.keys(CONDS), `${def.id}: ${c.is}`).toContain(c.is);
      for (const a of def.beats.flatMap((b) => b.do) as Act[]) expect(Object.keys(ACTS), `${def.id}: ${a.do}`).toContain(a.do);
    }
  });
  test('coach lines are at most twelve words', () => {
    for (const def of Object.values(SCENARIOS)) for (const c of def.coach ?? []) expect(c.line.split(/\s+/).length, c.line).toBeLessThanOrEqual(12);
  });
});

describe('director', () => {
  test('first watch offers its first tasking at once, and doing nothing loses confidence', () => {
    const s = createState(SCENARIOS['firstWatch']!, 1);
    for (let i = 0; i < 10; i++) step(s);
    expect(s.taskings.map((k) => k.data['key'])).toContain('look');
    for (let i = 0; i < 6000 && !s.outcome; i++) step(s);
    expect(s.confidence).toBeLessThan(80);
  });
  test('a tasking can be declined once, for a price', () => {
    const s = createState(SCENARIOS['firstWatch']!, 1); for (let i = 0; i < 10; i++) step(s);
    const id = s.taskings[0]!.id, before = s.confidence;
    expect(applyOrder(s, { type: 'tasking', tasking: id, accept: false }, { by: 'player' }).ok).toBe(true);
    expect(s.confidence).toBeLessThan(before);
    expect(applyOrder(s, { type: 'tasking', tasking: id, accept: false }, { by: 'player' }).ok).toBe(false);
  });
});

describe('coach', () => {
  /** First watch up to the moment S-01 is close and asks for the strip, with the wind already down it. */
  const waiting = (block: boolean) => {
    const s = createState(SCENARIOS['firstWatch']!, 1); applyOrder(s, { type: 'helm', heading: 35 * DEG }, { by: 'player' }); while (!s.drones.some((d) => d.tail === 'S-01')) step(s);
    s.scenario.vars['coachStep'] = SCENARIOS['firstWatch']!.coach!.findIndex((c) => c.id === 'land');
    if (block) { const d = s.drones.find((x) => x.tail === 'N-07')!, p = stripPoint(STRIP.stop); setPlace(s, d, { kind: 'loose' }); Object.assign(d.pose, { x: p.x, y: p.y, px: p.x, py: p.y }); s.deck.rev++; }
    for (let i = 0; i < 5; i++) step(s); return s;
  };
  test('says click LAND when the strip is free', () => { expect(waiting(false).scenario.coach?.line).toMatch(/Click LAND/); });
  test('does not say click LAND while somebody stands on the strip', () => { const s = waiting(true); expect(q.landCheck(s, s.drones.find((d) => d.tail === 'S-01')!.id).blocked.length).toBeGreaterThan(0); expect(s.scenario.coach?.line ?? '').not.toMatch(/Click LAND/); });
  test('all the way through First watch it never asks for something that is already happening', () => {
    const s = createState(SCENARIOS['firstWatch']!, 1), by = { by: 'player' } as const, d = (tail: string) => s.drones.find((x) => x.tail === tail), heard: string[] = []; let asked = '', late = 0, slow = 0, best = 0;
    const answer: Record<string, () => void> = {
      turn: () => { applyOrder(s, { type: 'helm', heading: 35 * DEG }, by); }, launch: () => { applyOrder(s, { type: 'launch', drone: d('S-03')!.id }, by); }, look: () => { applyOrder(s, { type: 'note', what: 'lookUp' }, by); },
      send: () => { const c = s.scenario.coach!.to; expect(c?.kind).toBe('contact'); expect(applyOrder(s, { type: 'mission', drone: d('S-03')!.id, mission: { kind: 'intercept', contact: Number(c!.id) } }, by).ok).toBe(true); },
      second: () => { applyOrder(s, { type: 'move', drone: d('N-09')!.id, to: 'C2' }, by); }, land: () => { applyOrder(s, { type: 'land', drone: d('S-01')!.id }, by); }, fast: () => { slow = d('S-01')!.chargeRate; applyOrder(s, { type: 'charge', drone: d('S-01')!.id, rate: 2 }, by); }, power: () => { applyOrder(s, { type: 'power', bus: 'charging', notches: 2 }, by); },
    };
    for (let i = 0; i < 3600; i++) {
      step(s); best = Math.max(best, d('S-01')?.chargeRate ?? 0); const c = s.scenario.coach; if (!c) { asked = ''; continue; }
      // The director looks a few times a second, so one look of delay is fine and no more.
      const stale = (c.id === 'launch' && d('S-03')!.phase !== 'none') || ((c.id === 'plug' || c.id === 'fast' || c.id === 'power') && d('S-01')!.place.kind !== 'spot') || (c.id === 'land' && d('S-01')!.cleared);
      late = stale ? late + 1 : 0; expect(late, `"${c.line}" at ${s.time.toFixed(1)} s`).toBeLessThanOrEqual(Math.ceil(DIRECTOR.every * 10));
      if (c.id !== asked) { asked = c.id; heard.push(c.id); answer[c.id]?.(); }
    }
    expect(heard.slice(0, 5)).toEqual(['turn', 'launch', 'look', 'send', 'second']); expect(heard).toContain('land'); expect(heard[heard.length - 1]).toBe('power'); expect(heard).toContain('fast');
    // What it told the player to do has to make a difference they can see.
    expect(slow).toBeGreaterThan(0); expect(best).toBeGreaterThan(slow * 1.8);
  });
  test('the watch does not end under a drone that is still rolling out', () => {
    const s = createState(SCENARIOS['firstWatch']!, 1), d = s.drones.find((x) => x.tail === 'S-03')!;
    const home = CONDS.allAboard.test(s, {} as never); expect(home).toBe(true);
    d.place = { kind: 'strip' }; d.phase = 'rollout'; expect(CONDS.allAboard.test(s, {} as never)).toBe(false); d.phase = 'none'; expect(CONDS.allAboard.test(s, {} as never)).toBe(true);
  });
});
