import { describe, expect, test } from 'vitest';
import { applyOrder, checkInvariants, createState, SCENARIOS, step, type SimState } from '../src/sim/index.ts';
import { ENDLESS, HAPPENINGS } from '../src/sim/data/endless.ts';
import { possible, pressure } from '../src/sim/systems/director/endless.ts';
import { playGame } from '../src/bots/play.ts';

const watch = (seed: number): SimState => createState(SCENARIOS['endless']!, seed);
/** Nobody is ever disappointed here, so the watch goes on and the calls keep coming. */
const calls = (seed: number, minutes: number): { s: SimState; list: { id: string; t: number }[] } => { const s = watch(seed); while (s.time < minutes * 60) { step(s); s.confidence = 100; s.ship.hull = 1; if (s.outcome) break; } return { s, list: s.scenario.fired.filter((x) => x.includes('@')).map((x) => ({ id: x.split('@')[0]!, t: Number(x.split('@')[1]) })) }; };
const family = (id: string): string => HAPPENINGS.find((h) => h.id === id)!.family;

describe('the endless watch', () => {
  test('the first call comes at once, no family twice in a row, nothing before its time, and the calls come faster', () => {
    const { list } = calls(3, 24); expect(list[0]!.t).toBeLessThan(10); expect(list.length).toBeGreaterThan(10);
    list.forEach((x, i) => { expect(HAPPENINGS.find((h) => h.id === x.id)!.from).toBeLessThanOrEqual(x.t / 60 / ENDLESS.perStep + 0.01); if (i) expect(family(x.id), `${list[i - 1]!.id} then ${x.id}`).not.toBe(family(list[i - 1]!.id)); });
    expect(list.filter((x) => x.t > 720).length).toBeGreaterThan(list.filter((x) => x.t <= 720).length);
  });
  test('the same seed brings the same watch, another seed another one', () => { const a = calls(5, 9).list; expect(calls(5, 9).list).toEqual(a); expect(calls(6, 9).list).not.toEqual(a); });
  test('nothing is asked for that no airframe is left to do', () => {
    const s = watch(1); for (const d of s.drones) if (d.type === 'lifter' || d.type === 'strike') d.place = { kind: 'gone', how: 'test' } as never; s.time = 3000;
    const ids = possible(s, 9, '').map((h) => h.id); expect(pressure(s)).toBeGreaterThan(9); for (const id of ['parts', 'patient', 'sinking', 'corvette']) expect(ids).not.toContain(id); expect(ids).toContain('raid');
  });
  test('two vessels out there never share a name', () => { const { s } = calls(8, 14), names = s.actors.filter((a) => !a.dead && a.side !== 'hostile').map((a) => a.name.replace(' rafts', '')); expect(new Set(names).size).toBe(names.length); });
  test('a quiet stretch comes with one wish: an airframe, a repair party or a relief crew', () => {
    for (const want of ['air:', 'repair', 'rest']) {
      const s = watch(2); while (!s.scenario.offer && s.time < 700) { step(s); s.confidence = 100; } const o = s.scenario.offer!; expect(o.options).toHaveLength(3); const quiet = s.scenario.fired.length, pick = o.options.find((x) => x.id.startsWith(want))!, had = s.drones.length;
      s.deck.cats[0]!.health = 0.2; s.teams[0]!.fatigue = 0.9; s.teams[0]!.members[0]!.state = 'hurt'; s.teams[0]!.members[0]!.left = 100; s.teams[0]!.members[0]!.hurtAt = s.time;
      expect(applyOrder(s, { type: 'choose', option: 'nonsense' }, { by: 'player' }).ok).toBe(false); expect(applyOrder(s, { type: 'choose', option: pick.id }, { by: 'player' }).ok).toBe(true); expect(s.scenario.offer).toBeNull(); expect(applyOrder(s, { type: 'choose', option: pick.id }, { by: 'player' }).ok).toBe(false);
      if (want === 'air:') { expect(s.drones.length).toBe(had + 1); expect(new Set(s.drones.map((d) => d.tail)).size).toBe(had + 1); } if (want === 'repair') expect(s.deck.cats[0]!.health).toBe(1); if (want === 'rest') { expect(s.teams[0]!.fatigue).toBe(0); expect(s.teams[0]!.members[0]!.state).toBe('fit'); }
      const end = s.time + ENDLESS.lull - 5; while (s.time < end) { step(s); s.confidence = 100; } expect(s.scenario.fired.length).toBe(quiet); expect(checkInvariants(s)).toEqual([]);
    }
  });
  test('nobody answers: the first thing on offer comes by itself', () => { const s = watch(2); while (!s.scenario.offer && s.time < 700) { step(s); s.confidence = 100; } const had = s.drones.length, end = s.time + ENDLESS.choose + 2; while (s.time < end) step(s); expect(s.scenario.offer).toBeNull(); expect(s.drones.length).toBe(had + 1); });
  test('doing nothing ends it, and time on watch counts in the score', () => { const g = playGame('endless', 1, 'idle'); expect(g.broken).toEqual([]); expect(g.won).toBe(false); expect(g.t).toBeLessThan(25 * 60); expect(g.why.length).toBeGreaterThan(0); });
});
for (const seed of [2, 4]) test(`a careful captain lasts longer, and nothing impossible happens on a long watch, seed ${seed}`, () => { const g = playGame('endless', seed, 'careful'); expect(g.broken).toEqual([]); expect(g.title).not.toBe('Never ended'); expect(g.t).toBeGreaterThan(14 * 60); });
