import { describe, expect, test } from 'vitest';
import { applyOrder, checkInvariants, compDef, createState, DT, hashState, q, SCENARIOS, step, type CompState, type Order, type SimState } from '../src/sim/index.ts';
import type { StrikeKind } from '../src/sim/data/damage.ts';
import { DOORS } from '../src/sim/data/layout.ts';
import { roll } from '../src/sim/core/rng.ts';
import { doorBetween } from '../src/sim/systems/crew/route.ts';
import { strikeShip } from '../src/sim/systems/damage/api.ts';

const DEG = Math.PI / 180;
export const fresh = (seed = 1): SimState => createState(SCENARIOS['sandbox']!, seed);
const room = (s: SimState, id: string): CompState => s.comps.find((c) => c.id === id)!;
const give = (s: SimState, o: Order): void => { const r = applyOrder(s, o, { by: 'player' }); if (!r.ok) throw new Error(r.reason.text); };
const hit = (s: SimState, comp: string, kind: StrikeKind = 'missile', energy = 1): number => { const d = compDef(comp); return strikeShip(s, { x: (d.x0 + d.x1) / 2 + 3, y: (d.y0 + d.y1) / 2, level: d.level, energy, kind, because: null }); };
const team = (s: SimState, callsign: string) => s.teams.find((t) => t.callsign === callsign)!;
/** Steps with the checks on, and watches every doorway: nobody may pass a sealed door. */
function run(s: SimState, seconds: number, each?: (s: SimState) => void): void {
  for (let i = 0; i < Math.round(seconds / DT) && !s.outcome; i++) {
    each?.(s); const at = s.teams.map((t) => t.comp), sealed = s.doors.filter((d) => d.state === 'sealed').map((d) => d.id); step(s);
    s.teams.forEach((t, k) => { if (t.comp !== at[k]) { const d = doorBetween(at[k]!, t.comp); expect(d, `${t.callsign} jumped from ${at[k]} to ${t.comp}`).not.toBeNull(); expect(sealed, `${t.callsign} walked through ${d!.id}`).not.toContain(d!.id); } });
    if (i % 5 === 0) { const bad = checkInvariants(s); if (bad.length) throw new Error(`t=${s.time.toFixed(1)} ${bad.join('; ')}`); }
  }
}
const people = (s: SimState): number => { const h = q.headcount(s); return h.fit + h.hurt + h.dead; };

test('peace stays peaceful: nothing burns, nobody is hurt, nothing is said', () => {
  const s = fresh(), rng = JSON.stringify(s.rng.crew) + JSON.stringify(s.rng.damage); run(s, 600);
  expect(q.troubles(s)).toEqual([]); expect(q.headcount(s)).toEqual({ fit: 60, hurt: 0, dead: 0 }); expect(JSON.stringify(s.rng.crew) + JSON.stringify(s.rng.damage)).toBe(rng); expect(q.crewRates(s)).toEqual({ deck: 1, tow: 1, repair: 1, reactor: 1, pumps: 1, sensors: 1 });
  expect(s.reports.filter((r) => ['Damage control', 'Engineering', 'Helm'].includes(r.from))).toEqual([]);
});

describe('random hits on 100 seeds', () => {
  const KINDS: StrikeKind[] = ['missile', 'drone', 'bomb', 'torpedo', 'seeker', 'shell', 'crash', 'cookoff'];
  const play = (seed: number, seconds: number): SimState => {
    const s = fresh(seed); let n = 0; const r = (): number => roll(seed, 'misc', 77, ++n);
    run(s, seconds, (x) => {
      if (x.tick % 200 === 50 && x.tick < 900) strikeShip(x, { x: -112 + 224 * r(), y: -28 + 56 * r(), level: Math.floor(r() * 3) as 0, energy: 0.2 + 1.6 * r(), kind: KINDS[Math.floor(r() * KINDS.length)]!, because: null });
      // Somebody slams doors and shouts orders at random, and must not be able to break anything.
      if (x.tick % 70 === 0) { const d = DOORS[Math.floor(r() * DOORS.length)]!, st = (['open', 'shut', 'sealed'] as const)[Math.floor(r() * 3)]!; applyOrder(x, { type: 'door', door: d.id, state: st }, { by: 'player' }); }
      if (x.tick % 110 === 0) { const comp = x.comps[Math.floor(r() * x.comps.length)]!.id, kind = (['firefight', 'patch', 'fix', 'treat', 'man', 'rest', 'abandon', 'standby'] as const)[Math.floor(r() * 8)]!; applyOrder(x, { type: 'team', team: 1 + Math.floor(r() * 12), task: { kind, comp } as never }, { by: 'player' }); }
    }); return s;
  };
  for (let g = 0; g < 4; g++) test(`seeds ${g * 25 + 1} to ${g * 25 + 25}`, () => { for (let i = 1; i <= 25; i++) { const s = play(g * 25 + i, 120); expect(people(s)).toBe(60); expect(checkInvariants(s)).toEqual([]); } }, 60000);
  test('the same seed gives the same ship', () => { for (const seed of [3, 9]) expect(hashState(play(seed, 90))).toBe(hashState(play(seed, 90))); });
});

describe('what a hit does', () => {
  test('fire, a hole, smoke, broken machinery, wounded, and a report that others can point at', () => {
    const s = fresh(); give(s, { type: 'crewAuto', on: false }); const id = hit(s, 'PMP'), c = room(s, 'PMP');
    expect(c.fire).toBeGreaterThan(0.2); expect(c.breach).toBeGreaterThan(0.005); expect(c.health).toBeCloseTo(0.72); expect(c.because).toBe(id); expect(s.reports.find((r) => r.id === id)!.text).toMatch(/pump room\. Fire and a hole/); expect(q.headcount(s).fit).toBeLessThan(60); expect(s.ship.hull).toBeLessThan(1);
  });
  test('above the waterline no water comes in', () => { const s = fresh(); hit(s, 'HG1'); expect(room(s, 'HG1').breach).toBe(0); });
  test('a bomb on deck reaches the hangar, breaks what is near and leaves loose metal', () => {
    const s = fresh(); strikeShip(s, { x: 42, y: 17, level: 0, energy: 1.5, kind: 'bomb', because: null }); expect(room(s, 'FD3').fire).toBeGreaterThan(0.1); expect(room(s, 'HG3').fire).toBeGreaterThan(0.1); expect(s.deck.lifts[0]!.health).toBeLessThan(0.3); expect(s.deck.lifts[1]!.health).toBe(1); expect(s.deck.hazards.some((h) => h.kind === 'debris')).toBe(true);
  });
  test('an airframe next to it is wrecked, one at the other end is not', () => { const s = fresh(), a = s.drones.find((d) => d.tail === 'N-07')!, far = s.drones.find((d) => d.tail === 'R-02')!; strikeShip(s, { x: a.pose.x, y: a.pose.y, level: 0, energy: 1, kind: 'missile', because: null }); expect(a.place.kind).toBe('wreck'); expect(far.hull).toBe(1); });
  test('a hit outside every room lands in the nearest one', () => { const s = fresh(); strikeShip(s, { x: -200, y: 80, level: 2, energy: 1, kind: 'torpedo', because: null }); expect(room(s, 'STG').breach).toBeGreaterThan(0); });
});

describe('scenarios', () => {
  test('ignored fire: the charger room is lost, it spreads, the magazine warns and then ends the ship', () => {
    const s = fresh(); give(s, { type: 'crewAuto', on: false }); hit(s, 'CHG'); run(s, 170); expect(room(s, 'CHG').health).toBe(0);
    run(s, 130); expect(s.comps.filter((c) => c.fire > 0).length).toBeGreaterThan(2); const w = q.magazineWarning(s, 'magAft')!; expect(w.seconds).toBeGreaterThan(60); const at = s.time + w.seconds!;
    run(s, 420); expect(s.outcome?.won).toBe(false); expect(s.outcome!.title).toBe('The aft magazine blew up'); expect(Math.abs(s.outcome!.t - 6 - at)).toBeLessThan(25);
    // Seen coming for minutes, and explained from the first hit on.
    const first = s.reports.find((r) => /magazine goes up in about/.test(r.text))!; expect(s.outcome!.t - first.t).toBeGreaterThan(150); expect(s.outcome!.why[0]).toMatch(/Missile hit, charger room/); expect(s.outcome!.why.length).toBeGreaterThan(2);
  });
  test('left alone the crew holds one hit but pays for it, two teams sent at once win it', () => {
    const auto = fresh(); hit(auto, 'CHG'); run(auto, 360); expect(auto.outcome).toBeNull(); expect(auto.comps.every((c) => c.fire === 0)).toBe(true); expect(room(auto, 'LIF').health).toBe(1);
    const good = fresh(); hit(good, 'CHG'); for (const n of ['Repair 2', 'Repair 3']) give(good, { type: 'team', team: team(good, n).id, task: { kind: 'firefight', comp: 'CHG' } }); let out = 0; run(good, 360, (s) => { if (!out && room(s, 'CHG').fire === 0) out = s.time; });
    expect(out).toBeGreaterThan(45); expect(out).toBeLessThan(150); expect(room(good, 'CHG').worst).toBeGreaterThan(room(auto, 'CHG').worst + 0.2); expect(room(good, 'CHG').health).toBeGreaterThan(0.7); expect(q.headcount(good).dead).toBeLessThanOrEqual(1);
  });
  test('sealed in time: the fire chokes, nothing spreads, and nobody was behind the doors', () => {
    const s = fresh(); give(s, { type: 'crewAuto', on: false }); hit(s, 'CHG'); for (const d of DOORS) if (d.a === 'CHG' || d.b === 'CHG') { expect(q.sealCheck(s, d.id)).toBeNull(); give(s, { type: 'door', door: d.id, state: 'sealed' }); }
    run(s, 240); expect(room(s, 'CHG').fire).toBe(0); expect(room(s, 'CHG').air).toBeLessThan(0.4); expect(s.comps.filter((c) => c.worst < 1).map((c) => c.id)).toEqual(['CHG']); expect(q.headcount(s).dead).toBe(0);
  });
  test('capsized: three rooms open to port, no pumps, and sealed doors that keep all the water on that side', () => {
    const s = fresh(); give(s, { type: 'crewAuto', on: false }); give(s, { type: 'power', bus: 'life', notches: 0 }); for (const c of ['ENP', 'PMP', 'MGA']) { room(s, c).breach = 0.02; for (const d of s.doors) if (d.id.split('-').includes(c) && d.state !== 'sealed') give(s, { type: 'door', door: d.id, state: 'sealed' }); }
    let warned = 0; run(s, 600, (x) => { if (!warned && q.forecast(x).capsize !== null) warned = x.time; }); expect(s.outcome?.title).toBe('Capsized'); expect(s.ship.list).toBeLessThan(-20 * DEG); expect(s.outcome!.t - warned).toBeGreaterThan(60); expect(s.reports.some((r) => /The lifts have stopped/.test(r.text))).toBe(true);
  });
});

test('six fires and four floods cost less than 0.3 ms a step', () => {
  const s = fresh(); for (const c of ['CHG', 'LIF', 'QTR', 'HG1', 'WKS', 'STR']) hit(s, c, 'missile', 0.8); for (const c of ['ENP', 'STG', 'SCK', 'CHG']) room(s, c).breach = 0.008; run(s, 5);
  const calm = fresh(); run(calm, 5); const time = (x: SimState): number => { let best = Infinity; for (let k = 0; k < 6; k++) { const t = performance.now(); for (let i = 0; i < 100; i++) step(x); best = Math.min(best, (performance.now() - t) / 100); } return best; };
  const extra = time(s) - time(calm); expect(s.comps.filter((c) => c.fire > 0).length).toBeGreaterThan(3); expect(extra).toBeLessThan(0.3);
});
