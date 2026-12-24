import { describe, expect, test } from 'vitest';
import { applyOrder, createState, SCENARIOS, step } from '../src/sim/index.ts';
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
