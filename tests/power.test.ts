import { describe, expect, test } from 'vitest';
import { applyOrder, createState, hashState, q, SCENARIOS, step, type BusId, type SimState } from '../src/sim/index.ts';
import { rnd } from '../src/sim/core/rng.ts';
import { POWER } from '../src/sim/data/power.ts';
import { capacitorRate, spendCapacitor } from '../src/sim/systems/power/index.ts';

const player = { by: 'player' } as const;
const make = (): SimState => createState(SCENARIOS.sandbox!, 1);
const run = (s: SimState, seconds: number): void => { for (let i = Math.round(seconds * 10); i > 0; i--) step(s); };
const sum = (r: Record<BusId, number>): number => Object.values(r).reduce((a, b) => a + b, 0);
const BUSES = Object.keys(POWER.max) as BusId[];

describe('sharing power', () => {
  test('is right before the first step, for a game that starts paused', () => { const s = make(); expect(s.power.got).toEqual(s.power.want); });
  test('never hands out more than there is, whatever is asked, damaged or pushed', () => {
    const s = make();
    for (let i = 0; i < 3000; i++) {
      const b = BUSES[Math.floor(rnd(s, 'misc') * 6)]!;
      if (rnd(s, 'misc') < 0.3) applyOrder(s, { type: 'power', bus: b, notches: Math.floor(rnd(s, 'misc') * (POWER.max[b] + 1)) }, player);
      if (rnd(s, 'misc') < 0.02) applyOrder(s, { type: 'push', on: rnd(s, 'misc') < 0.7 }, player);
      if (rnd(s, 'misc') < 0.02) s.comps.find((c) => c.id === 'RCT')!.health = rnd(s, 'misc');
      step(s);
      expect(sum(s.power.got)).toBeLessThanOrEqual(s.power.available); expect(s.power.available).toBeGreaterThanOrEqual(0); expect(s.power.available).toBeLessThanOrEqual(22);
      for (const k of BUSES) { expect(s.power.got[k]).toBeGreaterThanOrEqual(0); expect(s.power.got[k]).toBeLessThanOrEqual(s.power.want[k]); }
      expect(s.power.capacitor).toBeGreaterThanOrEqual(0); expect(s.power.capacitor).toBeLessThanOrEqual(1);
    }
  });
  test('cuts the lowest priority first and says who caused it', () => {
    const s = make(); applyOrder(s, { type: 'power', bus: 'weapons', notches: 5 }, { by: 'rule', ruleId: 7 });
    // 4 + 3 + 3 + 2 + 5 + 2 = 19 of 18: charging is last on the list and loses one, at once, even while paused.
    expect(s.power.got.charging).toBe(2); expect(s.power.shed).toEqual([{ bus: 'charging', cause: { by: 'rule', ruleId: 7 } }]);
    expect(s.reports.at(-1)!.text).toBe('Not enough power. Charging cut to 2.');
    applyOrder(s, { type: 'powerPriority', priority: ['charging', 'life', 'propulsion', 'weapons', 'catapults', 'sensors'] }, player);
    expect(s.power.got.charging).toBe(3); expect(s.power.shed).toEqual([{ bus: 'sensors', cause: player }]);
  });
  test('the preview gives the same answer as the order and changes nothing', () => {
    const s = make(), h = hashState(s), p = q.powerAfter(s, { propulsion: 8, charging: 6 }); expect(hashState(s)).toBe(h);
    applyOrder(s, { type: 'power', bus: 'propulsion', notches: 8 }, player); applyOrder(s, { type: 'power', bus: 'charging', notches: 6 }, player); expect(s.power.got).toEqual(p);
  });
  test('reactor damage takes notches away and is blamed', () => {
    const s = make(); run(s, 1); s.comps.find((c) => c.id === 'RCT')!.health = 0.5; run(s, 0.1);
    expect(s.power.available).toBe(9); expect(s.power.shed[0]!.cause).toEqual({ by: 'auto', why: 'Reactor damaged' });
  });
  test('refusals name the limit and change nothing', () => {
    const s = make(), h = hashState(s);
    const r = applyOrder(s, { type: 'power', bus: 'life', notches: 4 }, player); expect(r).toMatchObject({ ok: false, reason: { code: 'busRange', limit: 3 } });
    expect(applyOrder(s, { type: 'powerPriority', priority: ['life', 'life', 'life', 'life', 'life', 'life'] }, player).ok).toBe(false);
    expect(applyOrder(s, { type: 'capReserve', level: 2 }, player).ok).toBe(false); expect(hashState(s)).toBe(h);
  });
});

describe('reactor push', () => {
  test('gives four notches, heats up in two minutes, then scrams for 45 s', () => {
    const s = make(); applyOrder(s, { type: 'push', on: true }, player); expect(s.power.available).toBe(22);
    run(s, 119); expect(s.power.scram).toBe(0); run(s, 2);
    expect(s.power.push).toBe(false); expect(s.power.available).toBe(9); expect(s.events.some((e) => e.kind === 'scram')).toBe(true);
    expect(applyOrder(s, { type: 'push', on: true }, player)).toMatchObject({ ok: false, reason: { code: 'scram' } });
    run(s, 45); expect(s.power.available).toBe(18);
    expect(applyOrder(s, { type: 'push', on: true }, player)).toMatchObject({ ok: false, reason: { code: 'hot' } });
    run(s, 240); expect(s.power.heat).toBe(0);
  });
});

describe('capacitors', () => {
  test('fill at one percent per second and notch, and never go below what is asked', () => {
    const s = make(); s.power.capacitor = 0.2; expect(capacitorRate(s)).toBeCloseTo(0.03, 9); run(s, 10); expect(s.power.capacitor).toBeCloseTo(0.5, 6);
    expect(spendCapacitor(s, 0.6)).toBe(false); expect(s.power.capacitor).toBeCloseTo(0.5, 6);
    expect(spendCapacitor(s, 0.3, 0.3)).toBe(false); expect(spendCapacitor(s, 0.2, 0.3)).toBe(true); expect(s.power.capacitor).toBeCloseTo(0.3, 6);
  });
});

test('speed table: 10 knots is cheap, the last knots are dear', () => {
  const s = make(), kn = 0.514444; expect(q.notchesForSpeed(s, 10 * kn)).toBe(2); expect(q.notchesForSpeed(s, 18 * kn)).toBe(4); expect(q.notchesForSpeed(s, 25 * kn)).toBe(7); expect(q.maxSpeedFor(s, 8) / kn).toBeCloseTo(30, 6);
});
