import { describe, expect, test } from 'vitest';
import { applyOrder, checkInvariants, createState, getDrone, hashState, makeDrone, q, SCENARIOS, step, type Drone, type DroneTypeId, type Order, type ScenarioDef, type SimState } from '../src/sim/index.ts';
import type { AirgroupEntry } from '../src/sim/data/scenario.ts';
import { DEG, KN, hypot, shipToWorld, wrapPi } from '../src/sim/core/math.ts';
import { AIR, FLIGHT } from '../src/sim/data/flight.ts';
import { CATS } from '../src/sim/data/layout.ts';
import { spotDef } from '../src/sim/core/state.ts';
import { roll } from '../src/sim/core/rng.ts';
import { setPlace } from '../src/sim/systems/deck/api.ts';
import { capacitorRate } from '../src/sim/systems/power/api.ts';
import { secondsToTouch } from '../src/sim/systems/flight/eta.ts';
import { closure, fromStrip, toStrip } from '../src/sim/systems/flight/geometry.ts';

const player = { by: 'player' } as const;
interface World { windFrom?: number; wind?: number; sea?: number; heading?: number; kn?: number; group?: AirgroupEntry[]; seed?: number; catapults?: number; wires?: number }
/** By default: heading where both the catapults and the strip are happy. */
function world(w: World = {}): SimState {
  const d = JSON.parse(JSON.stringify(SCENARIOS.sandbox)) as ScenarioDef; d.airgroup = w.group ?? [];
  d.env = { ...d.env, windFrom: w.windFrom ?? 60, windSpeed: w.wind ?? 14, seaState: w.sea ?? 0.5 }; d.ship = { heading: w.heading ?? 45, speed: w.kn ?? 10 };
  d.power = { propulsion: 5, catapults: w.catapults ?? 3, charging: 0, sensors: 2, weapons: 0, life: 2 }; const s = createState(d, w.seed ?? 1); s.deck.strip.health = w.wires ?? 1; return s;
}
const only = (s: SimState): Drone => s.drones[0]!;
const run = (s: SimState, seconds: number, each?: () => boolean | void): void => { for (let i = Math.round(seconds * 10); i > 0; i--) { step(s); if (each?.()) return; } };
const order = (s: SimState, o: Order): void => { const r = applyOrder(s, o, player); expect(r, JSON.stringify(r)).toEqual({ ok: true }); };
const refused = (s: SimState, o: Order): string => { const h = hashState(s), r = applyOrder(s, o, player); expect(r.ok).toBe(false); expect(hashState(s)).toBe(h); return r.ok ? '' : r.reason.code; };
const said = (s: SimState, text: RegExp): boolean => s.reports.some((r) => text.test(r.text));
const count = (s: SimState, kind: string): number => s.events.filter((e) => e.kind === kind).length;
/** World position whatever frame it is in. */
function where(s: SimState, d: Drone, prev = false): { x: number; y: number; z: number } {
  const p = d.pose; if (d.frame === 'world') return prev ? { x: p.px, y: p.py, z: p.pz } : { x: p.x, y: p.y, z: p.z };
  const S = s.ship, w = prev ? shipToWorld(p.px, p.py, S.px, S.py, S.pheading) : shipToWorld(p.x, p.y, S.x, S.y, S.heading); return { ...w, z: (prev ? p.pz : p.z) + 16 };
}
/** A drone already lined up, some seconds from the wires, strip its own. */
function onFinal(s: SimState, type: DroneTypeId, seconds: number, extra: Partial<AirgroupEntry> = {}): Drone {
  const d = makeDrone(s.nextId++, { type, num: 1, air: { x: 0, y: 0, phase: 'return' }, ...extra }); s.drones.push(d);
  const c = closure(s, d), a = c * seconds, p = fromStrip(s, a, 0), v = 0.1;
  d.phase = 'final'; d.cleared = true; d.sorties = 1; d.hours = 0.1; d.speed = c; s.deck.strip.claim = { by: 'land', id: d.id };
  const u = s.ship.heading - 10.2 * DEG; Object.assign(d.pose, { x: p.x, y: p.y, z: 16 + a * AIR.final.slope, h: u }); Object.assign(d.pose, { px: p.x - Math.sin(u) * c * v, py: p.y - Math.cos(u) * c * v, pz: d.pose.z, ph: u }); return d;
}

describe('launch', () => {
  const scout: AirgroupEntry[] = [{ type: 'scout', num: 3, spot: 'C1', spread: true }];
  test('tension four seconds, a stroke that really accelerates, then a dip and a climb', () => {
    const s = world({ group: scout }), d = only(s), cap = s.power.capacitor; run(s, 1); order(s, { type: 'launch', drone: d.id });
    run(s, 3.9); expect(d.leg).toBe(0); expect(d.pose.x).toBe(spotDef('C1').x); run(s, 0.1); expect(count(s, 'catFire')).toBe(1);
    const xs: number[] = []; run(s, 5, () => { if (d.frame === 'world') return true; xs.push(d.pose.x); return undefined; });
    expect(Math.abs(xs.length - FLIGHT.scout.stroke * 10)).toBeLessThanOrEqual(2); expect(xs[xs.length - 1]!).toBeGreaterThan(CATS.C1.to.x - 6);
    for (let i = 2; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!).toBeGreaterThan(xs[i - 1]! - xs[i - 2]! - 1e-9);
    expect(s.power.capacitor).toBeLessThan(cap); expect(s.power.capacitor).toBeGreaterThan(cap - 0.3); expect(d.place.kind).toBe('air');
    let low = 99; run(s, 6, () => { low = Math.min(low, d.pose.z); }); expect(low).toBeLessThan(14); expect(low).toBeGreaterThan(8); expect(d.pose.z).toBeGreaterThan(30);
    expect(s.events.map((e) => e.kind).filter((k) => ['catTension', 'catFire', 'catEnd', 'airborne'].includes(k))).toEqual(['catTension', 'catFire', 'catEnd', 'airborne']);
  });
  test('the previous pose never jumps, on the way off or on the way back', () => {
    const s = world({ group: scout, kn: 18 }), d = only(s); order(s, { type: 'helm', heading: 60 * DEG }); order(s, { type: 'launch', drone: d.id });
    let last = where(s, d), flips = 0, frame = d.frame, v = 0;
    const check = (): void => {
      const was = where(s, d, true), now = where(s, d), moved = hypot(now.x - was.x, now.y - was.y, now.z - was.z);
      expect(hypot(was.x - last.x, was.y - last.y, was.z - last.z)).toBeLessThan(1e-6);
      expect(moved * 10).toBeLessThan(110); if (d.phase !== 'rollout' && d.place.kind === 'air') expect(Math.abs(moved * 10 - v)).toBeLessThan(6);
      v = moved * 10; last = now; if (d.frame !== frame) { flips++; frame = d.frame; }
    };
    run(s, 40, check); order(s, { type: 'recall', drone: d.id }); order(s, { type: 'land', drone: d.id }); run(s, 200, () => { check(); return d.phase === 'none'; });
    expect(flips).toBe(2); expect(d.place.kind).toBe('strip');
  });
  test('shown odds follow the wind: 12 percent at the start of First watch, 1 percent once turned', () => {
    const s = world({ group: scout, heading: 0 }), d = only(s), now = q.launchCheck(s, d.id, 'C1');
    expect(1 - now.odds.good).toBeCloseTo(0.129, 2); expect(now.factors[0]!.text).toBe('Crosswind 12 knots, limit 8');
    const then = q.launchCheck(s, d.id, 'C1', { heading: 35 * DEG, speed: 10 * KN }); expect(then.odds.good).toBeGreaterThan(0.99); expect(then.factors).toHaveLength(0);
  });
  test('missing headwind costs charge and adds risk, one percent of each per knot', () => {
    const s = world({ group: [{ type: 'interceptor', num: 7, spot: 'C1' }], wind: 0, kn: 12 }), d = only(s), c = q.launchCheck(s, d.id, 'C1');
    expect(1 - c.odds.good).toBeCloseTo(0.005 + 0.08, 6); expect(c.factors[0]!.text).toBe('Headwind 12 knots, needs 20'); expect(q.launchCost(s, d)).toBeCloseTo(0.28 + 0.08, 6);
  });
  test('waits for the capacitors, and is refused when nothing charges them', () => {
    const s = world({ group: scout, catapults: 1 }), d = only(s); s.power.capacitor = 0.05; order(s, { type: 'launch', drone: d.id });
    const wait = (q.launchCost(s, d) - 0.05) / capacitorRate(s); expect(wait).toBeGreaterThan(5); run(s, 40, () => count(s, 'catFire') > 0);
    // The bank fills, then empties into the catapult during the last second of tension.
    expect(s.time).toBeGreaterThan(wait + 0.7); expect(s.time).toBeLessThan(wait + 1.3);
    const t = world({ group: scout, catapults: 0 }); t.power.capacitor = 0.05; expect(refused(t, { type: 'launch', drone: only(t).id })).toBe('noPower');
  });
  test('names what stands in the way', () => {
    const s = world({ group: [...scout, { type: 'interceptor', num: 7, spot: 'P1' }] }), r = applyOrder(s, { type: 'launch', drone: only(s).id }, player);
    expect(r).toMatchObject({ ok: false, reason: { code: 'lane', text: 'N-07 is in the way of catapult 1', refs: [{ kind: 'drone', id: s.drones[1]!.id }] } });
    // An interceptor is narrow enough for the same catapult.
    const t = world({ group: [{ type: 'interceptor', num: 1, spot: 'C1' }, { type: 'interceptor', num: 7, spot: 'P1' }] }); order(t, { type: 'launch', drone: only(t).id });
  });
  test('a lifter on the pad blocks catapult 1 for wide wings only', () => {
    const lifter: AirgroupEntry = { type: 'lifter', num: 1, spot: 'PAD' }, a = world({ group: [...scout, lifter] }), b = world({ group: [{ type: 'relay', num: 1, spot: 'C1' }, lifter] });
    expect(q.launchCheck(a, only(a).id, 'C1').blocked[0]!.text).toBe('L-01 is in the way of catapult 1'); expect(q.launchCheck(b, only(b).id, 'C1').blocked).toEqual([]);
  });
  test('can be stopped under tension but not on the stroke', () => {
    const s = world({ group: scout }), d = only(s); order(s, { type: 'launch', drone: d.id }); run(s, 2); order(s, { type: 'abortLaunch', drone: d.id }); run(s, 6);
    expect(d.phase).toBe('none'); expect(d.place).toEqual({ kind: 'spot', spot: 'C1' }); expect(s.deck.cats[0]!.phase).toBe('idle');
    order(s, { type: 'launch', drone: d.id }); run(s, 4.5); expect(refused(s, { type: 'abortLaunch', drone: d.id })).toBe('tooLate');
  });
  test('from anywhere else it only plans the trip', () => {
    const s = world({ group: [{ type: 'interceptor', num: 4, spot: 'H8' }, { type: 'scout', num: 1, spot: 'C1', spread: true }] }), d = only(s); order(s, { type: 'launch', drone: d.id });
    expect(d.plan).toEqual([{ do: 'goto', to: 'C2', via: null }, { do: 'launch' }]); expect(d.phase).toBe('none');
  });
  test('a hopeless launch needs to be forced', () => {
    const s = world({ group: scout, wind: 32, heading: 340 }), d = only(s), r = applyOrder(s, { type: 'launch', drone: d.id }, player);
    expect(r).toMatchObject({ ok: false, reason: { code: 'risky', fix: { type: 'launch', drone: d.id, force: true } } }); order(s, { type: 'launch', drone: d.id, force: true });
  });
});

describe('landing odds are honest', () => {
  const cases: [string, World, DroneTypeId, Partial<AirgroupEntry>][] = [
    ['good wind', {}, 'scout', {}],
    ['crosswind', { heading: 0 }, 'scout', {}],
    ['worn wires', { wires: 0.5 }, 'scout', {}],
    ['rough sea, damaged', { sea: 6, kn: 18, heading: 60 }, 'interceptor', { hull: 0.4 }],
  ];
  test.each(cases)('%s: 1500 landings match what was shown', (_n, w, type, extra) => {
    const seen = { good: 0, bolter: 0, hard: 0, crash: 0 }, told = { good: 0, bolter: 0, hard: 0, crash: 0 }, N = 1500;
    for (let i = 0; i < N; i++) {
      const s = world({ ...w, seed: i + 1 }); for (let k = 0; k < 3; k++) step(s); const d = onFinal(s, type, 1.6, extra);
      let shown = q.landCheck(s, d.id).odds; run(s, 3, () => { if (d.phase !== 'final') return true; shown = q.landCheck(s, d.id).odds; return undefined; });
      const used = d.landing?.odds ?? shown; expect(Math.abs(used.good - shown.good)).toBeLessThan(0.06);
      for (const k of ['good', 'bolter', 'hard', 'crash'] as const) told[k] += used[k] / N;
      seen[d.place.kind === 'wreck' ? 'crash' : d.phase === 'bolter' ? 'bolter' : d.landing!.hard ? 'hard' : 'good']++;
    }
    // Three standard deviations of the count is the most luck may explain.
    for (const k of ['good', 'bolter', 'hard', 'crash'] as const) expect(Math.abs(seen[k] / N - told[k]), `${k} seen ${seen[k] / N}, told ${told[k]}`).toBeLessThan(3 * Math.sqrt((told[k] * (1 - told[k])) / N) + 0.002);
  });
  test('launches match too', () => {
    let lost = 0, told = 0; const N = 800;
    for (let i = 0; i < N; i++) {
      const s = world({ seed: i + 1, heading: 330, wind: 16, group: [{ type: 'scout', num: 3, spot: 'C1', spread: true }] }), d = only(s); order(s, { type: 'launch', drone: d.id, force: true }); let o = 0;
      run(s, 9, () => { if (d.place.kind === 'air') return true; o = q.launchCheck(s, d.id, 'C1').odds.crash; return undefined; }); told += o / N; if (d.leg === 3) lost++;
    }
    expect(told).toBeGreaterThan(0.1); expect(Math.abs(lost / N - told)).toBeLessThan(3 * Math.sqrt((told * (1 - told)) / N) + 0.002);
  });
  test('half broken gear is worse than sound gear, and says so', () => {
    const s = world({ group: [{ type: 'scout', num: 3, spot: 'C1', spread: true }] }), d = only(s), cat = s.deck.cats[0]!, home = onFinal(s, 'relay', 10);
    const good = q.launchCheck(s, d.id, 'C1').odds.good, land = q.landCheck(s, home.id).odds; cat.health = 0.5; s.deck.strip.health = 0.5;
    const c = q.launchCheck(s, d.id, 'C1'), w = q.landCheck(s, home.id); expect(good - c.odds.good).toBeGreaterThan(0.1); expect(c.factors.map((f) => f.text)).toContain('Catapult 1 damaged, at 50 percent');
    expect(w.odds.bolter - land.bolter).toBeGreaterThan(0.15); expect(w.factors.map((f) => f.text)).toContain('Wires damaged, at 50 percent');
    expect(q.launchCheck(s, d.id, 'C2').factors.some((f) => f.code === 'worn')).toBe(false);
  });
  test('odds always add up to one and trouble never helps', () => {
    for (let k = 0; k < 400; k++) {
      const s = world({ heading: k * 7, wind: k % 45, kn: k % 30, sea: k % 8 }), d = onFinal(s, 'relay', 10), o = q.landCheck(s, d.id).odds;
      expect(o.good + o.bolter + o.hard + o.crash).toBeCloseTo(1, 9); for (const v of Object.values(o)) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
      s.ship.list = 4 * DEG; expect(q.landCheck(s, d.id).odds.good).toBeLessThanOrEqual(o.good + 1e-9);
    }
  });
});

describe('recovery', () => {
  const back = (type: DroneTypeId, battery = 0.8): AirgroupEntry => ({ type, num: 1, air: { x: -2500, y: 1500, phase: 'return' }, battery });
  test('the whole way home: stack, clearance, ball, wire, stop', () => {
    const s = world({ group: [back('interceptor')] }), d = only(s); run(s, 60, () => d.phase === 'marshal'); expect(s.deck.stack).toEqual([d.id]);
    run(s, 40); const p = shipToWorld(AIR.marshal.x, AIR.marshal.y, s.ship.x, s.ship.y, s.ship.heading); expect(Math.abs(hypot(d.pose.x - p.x, d.pose.y - p.y) - AIR.marshal.r)).toBeLessThan(60);
    const eta = q.secondsToTouch(s, d); order(s, { type: 'land', drone: d.id }); const t0 = s.time; let ball = 0;
    run(s, 120, () => { if (!ball && d.phase === 'final') ball = s.time; return d.phase === 'none'; });
    expect(ball - t0).toBeGreaterThan(12); expect(ball - t0).toBeLessThan(45); expect(s.time - ball).toBeGreaterThan(24); expect(s.time - ball).toBeLessThan(33); expect(Math.abs(s.time - t0 - eta)).toBeLessThan(14);
    expect(d.place.kind).toBe('strip'); expect(d.frame).toBe('ship'); expect(d.landing!.wire).toBeGreaterThanOrEqual(1); expect(d.landing!.wire).toBeLessThanOrEqual(4);
    expect(said(s, /aboard, (one|two|three|four) wire/)).toBe(true); expect(s.events.map((e) => e.kind).filter((k) => ['ball', 'touch', 'wire', 'stopped'].includes(k))).toEqual(['ball', 'touch', 'wire', 'stopped']);
  });
  test('follows a ship that turns a little, waves off when she turns a lot', () => {
    for (const [turn, lands] of [[6, true], [40, false]] as const) {
      const s = world({ kn: 14, heading: 50 }), d = onFinal(s, 'relay', 20); order(s, { type: 'helm', heading: (50 + turn) * DEG }); run(s, 26);
      expect(d.place.kind !== 'air', `turn ${turn}: ${d.phase}`).toBe(lands); if (!lands) { expect(said(s, /waved off\. The ship turned under it/)).toBe(true); expect(s.deck.strip.claim).toBeNull(); expect(s.deck.stack[0]).toBe(d.id); }
    }
  });
  test('a fouled, closed or stolen strip waves it off and says why', () => {
    const trouble: [(s: SimState) => void, RegExp][] = [
      [(s) => { const o = makeDrone(s.nextId++, { type: 'relay', num: 2, spot: 'A1' }); s.drones.push(o); o.pose.x = -40; o.pose.y = -5; }, /R-02 is on the strip/],
      [(s) => { s.deck.strip.closed = { code: 'closed', text: 'Loose wire on the strip', refs: [] }; }, /Loose wire/],
      [(s) => { s.deck.strip.claim = { by: 'tow', id: 99 }; }, /given away/],
    ];
    for (const [spoil, text] of trouble) {
      const s = world(), d = onFinal(s, 'scout', 15); run(s, 3); spoil(s); run(s, 0.2);
      expect(d.phase).toBe('waveOff'); expect(said(s, text)).toBe(true); expect(d.cause).toMatchObject({ by: 'auto' }); expect(s.deck.stack[0]).toBe(d.id); run(s, 60); expect(d.phase).toBe('marshal');
    }
  });
  test('wave-off by order until six seconds out', () => {
    const s = world(), d = onFinal(s, 'scout', 12); run(s, 1); const early = JSON.parse(JSON.stringify(s)) as SimState; order(early, { type: 'waveOff', drone: d.id }); expect(only(early).phase).toBe('waveOff');
    run(s, 6); expect(refused(s, { type: 'waveOff', drone: d.id })).toBe('tooLate');
  });
  test('a bolter runs off the angled end, comes back to the front of the stack, and can try again', () => {
    for (let seed = 1; seed < 400; seed++) {
      const s = world({ seed, heading: 0 }); for (let k = 0; k < 3; k++) step(s); const d = onFinal(s, 'scout', 3); run(s, 4); if (d.phase !== 'bolter') continue;
      expect(count(s, 'bolter')).toBe(1); expect(d.pose.z).toBeCloseTo(16, 0); run(s, 45); expect(d.phase).toBe('marshal'); expect(s.deck.stack[0]).toBe(d.id); expect(s.deck.strip.claim).toBeNull();
      order(s, { type: 'land', drone: d.id }); run(s, 100, () => d.place.kind !== 'air'); expect(d.place.kind).toBe('strip'); return;
    }
    throw new Error('no bolter in 400 seeds');
  });
  test('a crash leaves a wreck that fouls the strip', () => {
    for (let seed = 1; seed < 400; seed++) {
      const s = world({ seed, heading: 0 }); for (let k = 0; k < 3; k++) step(s); const d = onFinal(s, 'scout', 3); run(s, 9); if (d.place.kind !== 'wreck') continue;
      expect(q.stripFoul(s).map((r) => r.id)).toContain(d.id); expect(d.speed).toBe(0); expect(s.deck.strip.claim).toBeNull(); expect(s.reports.some((r) => /crashed on the strip\. Crosswind/.test(r.text))).toBe(true);
      const o = makeDrone(s.nextId++, { type: 'scout', num: 2, air: { x: -2000, y: 0, phase: 'return' } }); s.drones.push(o); expect(refused(s, { type: 'land', drone: o.id })).toBe('stripFoul'); return;
    }
    throw new Error('no crash in 400 seeds');
  });
  test('several cleared at once come in one by one with room between them', () => {
    const s = world({ group: [0, 1, 2].map((i) => ({ type: 'interceptor' as const, num: i + 1, air: { x: -2500 - i * 300, y: 1200, phase: 'return' as const } })) });
    for (const d of s.drones) order(s, { type: 'land', drone: d.id }); const down: number[] = [];
    run(s, 260, () => { for (const d of s.drones) if (d.phase === 'none' && d.place.kind === 'strip') { down.push(s.time); const c = s.deck.strip.claim; if (c?.id === d.id) s.deck.strip.claim = null; setPlace(s, d, { kind: 'gone', how: 'cleared by the test', at: s.time }); } return down.length === 3; });
    expect(down).toHaveLength(3); expect(down[1]! - down[0]!).toBeGreaterThan(28); expect(down[2]! - down[1]!).toBeGreaterThan(28); expect(down[2]! - down[0]!).toBeLessThan(130);
  });
  test('two or three cleared together all get down and parked with nobody helping and nobody waved off', () => {
    for (const types of [['scout', 'scout'], ['scout', 'interceptor'], ['interceptor', 'interceptor', 'relay']] as const) for (const seed of [1, 2]) {
      const s = world({ seed, group: types.map((type, i) => ({ type, num: i + 1, air: { x: -2600 - i * 200, y: 1500, phase: 'return' as const }, battery: 0.7 })) });
      for (const d of s.drones) order(s, { type: 'land', drone: d.id }); run(s, 330, () => s.drones.every((d) => d.place.kind === 'spot'));
      const told = `${types.join(', ')} seed ${seed}: ${s.reports.slice(-5).map((r) => r.text).join(' ')}`;
      expect(s.drones.map((d) => d.place.kind), told).toEqual(types.map(() => 'spot')); expect(s.stats['waveOffs'] ?? 0, told).toBe(0);
    }
  });
  test('any mix cleared within a minute gets down, one behind the other, and a wave-off is rare', () => {
    let waved = 0, all = 0;
    for (let seed = 1; seed <= 14; seed++) {
      let k = 0; const R = (): number => roll(seed, 'flight', 7, k++), types = ['scout', 'interceptor', 'relay', 'strike', 'jammer'] as const;
      const s = world({ seed, heading: 35 + R() * 25, group: Array.from({ length: 2 + Math.floor(R() * 3) }, (_, i) => ({ type: types[Math.floor(R() * 5)]!, num: i + 1, air: { x: (R() - 0.6) * 8000, y: (R() - 0.5) * 8000, phase: 'return' as const }, battery: 0.95 })) });
      const at = s.drones.map(() => 30 + R() * 60), mine = [...s.drones]; all += mine.length;
      run(s, 480, () => { mine.forEach((d, i) => { if (s.time >= at[i]! && !d.cleared && (d.phase === 'return' || d.phase === 'marshal')) order(s, { type: 'land', drone: d.id }); }); return mine.every((d) => d.place.kind !== 'air' && d.place.kind !== 'strip' && d.phase === 'none' && d.place.kind !== 'tow'); });
      for (const d of mine) expect(['spot', 'wreck', 'gone'], `seed ${seed}, ${d.tail}`).toContain(d.place.kind); waved += s.stats['waveOffs'] ?? 0;
    }
    expect(waved, `${waved} of ${all}`).toBeLessThanOrEqual(all / 20);
  });
  test('nobody is promised a clean landing by a drone that cannot get there', () => {
    const s = world({ group: [{ ...back('scout'), battery: 0.5 }] }), d = only(s); run(s, 20); expect(q.landCheck(s, d.id).odds.good).toBeGreaterThan(0.9);
    d.battery = 0.004; expect(q.marginSeconds(s, d)).toBeLessThan(0); const c = q.landCheck(s, d.id); expect(c.odds.good).toBeLessThan(0.1); expect(c.factors[0]!.text).toMatch(/battery is flat \d+ seconds before the wires/);
    // It is still the best thing to try, so the order goes through.
    order(s, { type: 'land', drone: d.id });
  });
  test('a tow that waits for a lander goes as soon as that lander no longer needs the strip', () => {
    const s = world({ group: [{ type: 'relay', num: 1, spot: 'A5' }, { ...back('interceptor'), num: 2 }] }), [relay, lander] = s.drones as [Drone, Drone];
    run(s, 60); order(s, { type: 'land', drone: lander.id }); run(s, 60, () => q.nextFinalIn(s) < 12); expect(q.nextFinalIn(s)).toBeLessThan(12);
    order(s, { type: 'move', drone: relay.id, to: 'C1' }); run(s, 1); const m = s.deck.moves.find((x) => x.drone === relay.id)!; expect(m.phase).toBe('waiting');
    // Nothing on the deck changes when it is called off, so nothing on the deck can be what wakes the tow.
    lander.cleared = false; lander.phase = 'marshal'; lander.leg = 0; expect(q.nextFinalIn(s)).toBe(Infinity); run(s, 1); expect(s.deck.moves.find((x) => x.drone === relay.id)!.phase).not.toBe('waiting');
  });
  test('a drone that runs dry in the stack is said to have waited as long as it did, cleared or not', () => {
    const s = world({ group: [{ ...back('scout'), battery: 0.5 }] }), d = only(s); run(s, 60, () => d.phase === 'marshal'); const since = s.time;
    run(s, 100); order(s, { type: 'land', drone: d.id }); run(s, 3); d.battery = 0; run(s, 40, () => d.place.kind === 'gone'); const text = s.reports.map((r) => r.text).find((t) => /had been in the stack for/.test(t)) ?? '';
    const [, min, sec] = /stack for (\d+):(\d\d)/.exec(text) ?? []; expect(Math.abs(Number(min) * 60 + Number(sec) - (s.time - since)), text).toBeLessThan(6);
  });
  test('stack order can be changed, and nextFinalIn counts down to the next lander', () => {
    const s = world({ group: [back('relay'), { ...back('scout'), num: 2 }, { ...back('interceptor'), num: 3 }] }); run(s, 60); expect(s.deck.stack).toHaveLength(3); expect(q.nextFinalIn(s)).toBe(Infinity);
    const third = s.deck.stack[2]!; order(s, { type: 'stack', drone: third, index: 0 }); expect(s.deck.stack[0]).toBe(third); order(s, { type: 'land', drone: third });
    run(s, 1); const a = q.nextFinalIn(s); expect(a).toBeGreaterThan(10); expect(a).toBeLessThan(60); const t0 = s.time; run(s, 60, () => q.nextFinalIn(s) === 0); expect(s.drones.find((x) => x.id === third)!.phase).toBe('final'); expect(Math.abs(s.time - t0 - a)).toBeLessThan(10);
  });
});

test('the ship turns away under a drone on final: waved off or caught, but never left hanging over the edge', () => {
  let caught = 0, off = 0, round = 0;
  for (const type of ['scout', 'relay', 'interceptor'] as const) for (const at of [2, 3, 4, 5, 6, 7]) for (const turn of [-90, -40, 40, 90]) for (const seed of [1, 2]) {
    const s = world({ seed, group: [{ type, num: 1, battery: 0.6, air: { x: -1500, y: -2500, phase: 'return' } }] }), d = only(s); order(s, { type: 'land', drone: d.id }); let turned = false;
    run(s, 300, () => {
      if (!turned && d.phase === 'final' && secondsToTouch(s, d) <= at) { turned = true; order(s, { type: 'helm', heading: s.ship.heading + turn * DEG }); }
      if (d.place.kind === 'strip') { expect(checkInvariants(s), `${type}, turn of ${turn} at ${at} s`).toEqual([]); off = Math.max(off, Math.abs(d.landing?.offset ?? 0)); }
      return d.phase === 'waveOff' || d.phase === 'bolter' || d.place.kind === 'wreck' || (d.place.kind === 'strip' && d.phase === 'none');
    });
    if (d.phase === 'waveOff') round++; else if (d.landing && d.landing.wire > 0) caught++;
  }
  // The test means something only if some were really far off the line.
  expect(off).toBeGreaterThan(4); expect(caught).toBeGreaterThan(20); expect(round).toBeGreaterThan(10);
});

describe('heavy lifter', () => {
  test('goes up from the pad and comes down on it, ten seconds of hover each way', () => {
    const s = world({ group: [{ type: 'lifter', num: 1, spot: 'PAD' }, { type: 'interceptor', num: 7, spot: 'S1' }] }), d = only(s), n = s.drones[1]!; const cap = s.power.capacitor;
    expect(q.launchCheck(s, d.id, 'PAD').factors[0]!.text).toMatch(/N-07 on S1 is not lashed/); order(s, { type: 'launch', drone: d.id }); run(s, 3.2); expect(d.phase).toBe('hover'); expect(s.deck.hazards[0]).toMatchObject({ kind: 'downwash', r: 18 }); expect(n.hull).toBeLessThan(1);
    const up = s.time; run(s, 20, () => d.phase !== 'hover'); expect(s.time - up).toBeGreaterThan(9); expect(s.time - up).toBeLessThan(11); expect(s.power.capacitor).toBeGreaterThanOrEqual(cap);
    run(s, 20); order(s, { type: 'recall', drone: d.id }); order(s, { type: 'land', drone: d.id }); order(s, { type: 'helm', heading: 100 * DEG }); let hover = 0; run(s, 200, () => { if (!hover && d.phase === 'hover') hover = s.time; return d.phase === 'none'; });
    expect(d.place).toEqual({ kind: 'spot', spot: 'PAD' }); expect(d.pose.x).toBeCloseTo(spotDef('PAD').x, 6); expect(d.pose.z).toBe(0); expect(s.time - hover).toBeGreaterThan(9); expect(s.time - hover).toBeLessThan(13);
  });
  test('the pad must be free', () => {
    const s = world({ group: [{ type: 'lifter', num: 1, air: { x: 500, y: 500, phase: 'return' } }, { type: 'lifter', num: 2, spot: 'PAD' }] }); expect(refused(s, { type: 'land', drone: only(s).id })).toBe('padTaken');
  });
});

describe('missions and battery', () => {
  const air = (type: DroneTypeId, battery = 1): AirgroupEntry => ({ type, num: 1, air: { x: 500, y: 500, phase: 'station' }, battery });
  test('a scout covers its search circle', () => {
    const s = world({ group: [air('scout')] }), d = only(s), m = { kind: 'scout' as const, x: 3000, y: 4000, r: 1500 }; order(s, { type: 'mission', drone: d.id, mission: m }); run(s, 90, () => d.phase === 'station'); expect(d.phase).toBe('station'); expect(s.time).toBeLessThan(65);
    const seen = new Set<string>(); let far = 0; run(s, 150, () => { seen.add(`${Math.round((d.pose.x - m.x) / 1000)},${Math.round((d.pose.y - m.y) / 1000)}`); far = Math.max(far, hypot(d.pose.x - m.x, d.pose.y - m.y)); });
    expect(seen.size).toBeGreaterThanOrEqual(6); expect(far).toBeLessThan(m.r + 700);
  });
  test('a relay holds its point', () => {
    const s = world({ group: [air('relay')] }), d = only(s); order(s, { type: 'mission', drone: d.id, mission: { kind: 'relay', x: 0, y: 5000 } }); run(s, 120); let far = 0; run(s, 60, () => { far = Math.max(far, hypot(d.pose.x, d.pose.y - 5000)); }); expect(far).toBeLessThan(900);
  });
  test('only jobs it can do, inside the area', () => {
    const s = world({ group: [air('scout')] }), id = only(s).id; expect(refused(s, { type: 'mission', drone: id, mission: { kind: 'relay', x: 0, y: 0 } })).toBe('cannot'); expect(refused(s, { type: 'mission', drone: id, mission: { kind: 'scout', x: 40000, y: 0, r: 500 } })).toBe('tooFar'); expect(refused(s, { type: 'mission', drone: id, mission: { kind: 'intercept', contact: 77 } })).toBe('noContact');
  });
  test('endurance is what the table says', () => {
    const s = world({ group: [air('interceptor')] }), d = only(s); d.phase = 'transit'; d.mission = { kind: 'patrol', x: 0, y: 24000, r: 500 }; run(s, 60); expect(d.battery).toBeCloseTo(1 - 60 / FLIGHT.interceptor.endurance, 2); expect(q.minutesLeft(s, d)).toBeCloseTo((270 - 60) / 60, 1);
  });
  test('turns for home by itself with just enough left, then ditches if nobody clears it, and the reports explain it', () => {
    const s = world({ group: [air('interceptor')] }), d = only(s); order(s, { type: 'mission', drone: d.id, mission: { kind: 'patrol', x: 0, y: 6000, r: 600 } }); run(s, 400, () => d.phase === 'return');
    expect(d.cause).toMatchObject({ by: 'auto' }); expect(q.marginSeconds(s, d)).toBeGreaterThan(20); expect(q.marginSeconds(s, d)).toBeLessThan(32); expect(said(s, /seconds to spare/)).toBe(true);
    run(s, 300, () => d.place.kind === 'gone'); expect(d.place).toMatchObject({ kind: 'gone', how: 'Ditched, battery flat' }); expect(count(s, 'ditch')).toBe(1); expect(s.deck.stack).toEqual([]);
    const last = s.reports.find((r) => /in the sea, battery flat\. It had been in the stack/.test(r.text))!, before = s.reports.find((r) => r.id === last.because)!; expect(before.text).toMatch(/must land now/);
  });
  test('cleared in time, that margin is enough to land', () => {
    const s = world({ group: [air('interceptor')] }), d = only(s); order(s, { type: 'mission', drone: d.id, mission: { kind: 'patrol', x: 0, y: 6000, r: 600 } }); run(s, 400, () => d.phase === 'return'); order(s, { type: 'land', drone: d.id }); run(s, 200, () => d.phase === 'none'); expect(d.place.kind).toBe('strip'); expect(d.battery).toBeGreaterThan(0);
  });
});

test('First watch can be flown: S-03 goes after the turn, S-01 arrives by the script and is landed', () => {
  const s = createState(SCENARIOS.firstWatch!, 1), out = s.drones.find((d) => d.tail === 'S-03')!, late = (): Drone | undefined => s.drones.find((d) => d.tail === 'S-01');
  expect(q.launchCheck(s, out.id, 'C1').odds.good).toBeLessThan(0.95); order(s, { type: 'helm', heading: 35 * DEG }); run(s, 40, () => q.launchCheck(s, out.id, 'C1').odds.good > 0.95); expect(q.launchCheck(s, out.id, 'C1').odds.good).toBeGreaterThan(0.95);
  order(s, { type: 'launch', drone: out.id });
  // Nobody sends it by itself: the player drags it onto the stranger, and it goes there and recognises it.
  run(s, 20); expect(out.mission?.kind ?? null).not.toBe('intercept'); const stranger = s.contacts.find((c) => c.y > 0 && c.x > 0)!; order(s, { type: 'mission', drone: out.id, mission: { kind: 'intercept', contact: stranger.id } }); run(s, 120, () => out.phase === 'station'); expect(out.phase).toBe('station'); expect(stranger).toMatchObject({ looks: 'trawler', guess: 'neutral' });
  run(s, 170, () => !!late()); const d = late()!; expect(d.phase).toBe('return'); run(s, 1);
  // The strip points 9 degrees to port. The course that was good for the catapult leaves 10 knots across the wires, so the coach asks for a second turn.
  expect(q.landCheck(s, d.id).odds.good).toBeLessThan(0.93); order(s, { type: 'helm', heading: 50 * DEG }); run(s, 25, () => q.landCheck(s, d.id).odds.good > 0.95); expect(q.landCheck(s, d.id).odds.good).toBeGreaterThan(0.93);
  order(s, { type: 'land', drone: d.id }); run(s, 150, () => d.place.kind !== 'air'); run(s, 6); expect(d.place.kind).not.toBe('wreck'); expect(d.landing!.wire).toBeGreaterThan(0); expect(d.battery).toBeGreaterThan(0.12);
});
test('coming home it asks for the strip once, unless it is already cleared', () => {
  for (const cleared of [false, true]) {
    const s = world({ group: [{ type: 'scout', num: 1, air: { x: 0, y: 7000, phase: 'station' } }] }), d = only(s); order(s, { type: 'recall', drone: d.id }); if (cleared) order(s, { type: 'land', drone: d.id });
    run(s, 110); expect(s.reports.filter((r) => /asking to land/.test(r.text))).toHaveLength(cleared ? 0 : 1);
  }
});

describe('data link', () => {
  const at = (type: DroneTypeId, y: number, num = 1): AirgroupEntry => ({ type, num, air: { x: 0, y, phase: 'station' }, mission: { kind: type === 'relay' ? 'relay' : 'patrol', x: 0, y, r: 300 } as never });
  test('good, weak at the edge, lost beyond', () => { for (const [y, link] of [[6000, 'good'], [9000, 'weak'], [12000, 'lost']] as const) { const s = world({ group: [at('scout', y)], kn: 0 }); step(s); expect(only(s).link).toBe(link); } });
  test('a relay carries it, and losing the relay loses everything beyond', () => {
    const s = world({ group: [at('scout', 14000), at('relay', 7000, 2)], kn: 0 }), d = only(s), r = s.drones[1]!; run(s, 3); expect(d.link).toBe('good'); expect(d.linkVia).toBe(r.id);
    setPlace(s, r, { kind: 'gone', how: 'test', at: 0 }); run(s, 0.1); expect(d.link).toBe('lost'); expect(said(s, /Lost contact with S-01, R-02 no longer carries it/)).toBe(true);
    const known = { ...d.lastKnown }; run(s, 10); expect(d.lastKnown).toEqual(known); expect(d.phase).toBe('station');
  });
  test('orders wait until contact returns', () => {
    const s = world({ group: [at('scout', 12000)], kn: 0 }), d = only(s); run(s, 1); order(s, { type: 'recall', drone: d.id }); expect(d.pendingMission).toBe('recall'); expect(d.phase).toBe('station'); expect(refused(s, { type: 'land', drone: d.id })).toBe('noLink');
    const r = makeDrone(s.nextId++, at('relay', 6000, 2)); s.drones.push(r); run(s, 1); expect(d.link).not.toBe('lost'); expect(d.phase).toBe('return'); expect(d.pendingMission).toBeNull();
  });
  test('out of contact it still comes home when it runs low', () => { const s = world({ group: [{ ...at('interceptor', 13000), battery: 0.75 }], kn: 0 }), d = only(s); run(s, 60, () => d.phase === 'return'); expect(d.phase).toBe('return'); expect(d.link).toBe('lost'); run(s, 60); expect(d.link).toBe('good'); });
});

describe('same world, same answer', () => {
  // A spread scout does not fit past a lifter on the pad, an interceptor does.
  const group: AirgroupEntry[] = [{ type: 'interceptor', num: 3, spot: 'C1' }, { type: 'relay', num: 1, air: { x: -2500, y: 1500, phase: 'return' } }, { type: 'lifter', num: 1, spot: 'PAD' }];
  const script = (s: SimState): void => { order(s, { type: 'launch', drone: s.drones[0]!.id }); order(s, { type: 'land', drone: s.drones[1]!.id }); order(s, { type: 'helm', heading: 40 * DEG }); };
  test('same seed, same hash, also through a save in the middle of a final', () => {
    const a = world({ group, seed: 5 }), b = world({ group, seed: 5 }); script(a); script(b); run(a, 90, () => a.drones[1]!.phase === 'final' && a.drones[1]!.phaseT > 8); const c = JSON.parse(JSON.stringify(a)) as SimState; expect(c.drones[1]!.phase).toBe('final');
    while (b.tick < a.tick) step(b); expect(hashState(b)).toBe(hashState(a)); run(a, 100); run(b, 100); run(c, 100); expect(hashState(b)).toBe(hashState(a)); expect(hashState(c)).toBe(hashState(a)); expect(a.drones[1]!.place.kind).not.toBe('air');
  });
  test('asking changes nothing', () => {
    const s = world({ group }); script(s); run(s, 45); const h = hashState(s);
    for (const d of s.drones) { q.landCheck(s, d.id); q.landCheck(s, d.id, { heading: 1, speed: 9 }); for (const c of ['C1', 'C2', 'PAD'] as const) q.launchCheck(s, d.id, c, { heading: 2, speed: 5 }); q.minutesLeft(s, d); q.marginSeconds(s, d); q.secondsToTouch(s, d); q.launchCost(s, d); }
    q.nextFinalIn(s); expect(hashState(s)).toBe(h);
  });
  test('refusals change nothing', () => {
    const s = world({ group }), [a, b, c] = s.drones.map((d) => d.id) as [number, number, number]; run(s, 1);
    for (const o of [{ type: 'land', drone: a }, { type: 'waveOff', drone: a }, { type: 'recall', drone: b }, { type: 'recall', drone: c }, { type: 'stack', drone: a, index: 0 }, { type: 'abortLaunch', drone: a }, { type: 'launch', drone: b }, { type: 'launch', drone: a, cat: 'PAD' }, { type: 'recoverTo', drone: b, to: 'PAD' }, { type: 'recoverTo', drone: b, to: 'nowhere' }, { type: 'launch', drone: 9999 }] as Order[]) refused(s, o);
  });
  test('state stays plain JSON with finite numbers', () => {
    const s = world({ group }); script(s); const walk = (v: unknown, at: string): void => { if (typeof v === 'number') expect(Number.isFinite(v), at).toBe(true); else if (v === undefined) throw new Error(`undefined at ${at}`); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${at}.${k}`); };
    for (let i = 0; i < 12; i++) { run(s, 10); walk(s, 's'); }
  });
});

test('the approach line: strip coordinates go there and back', () => {
  const s = world({ heading: 123 }); s.ship.x = 700; s.ship.y = -300; const p = fromStrip(s, 456, -78), a = toStrip(s, p.x, p.y); expect(a.a).toBeCloseTo(456, 6); expect(a.l).toBeCloseTo(-78, 6);
  // Port is left: a point to starboard of the centre line has positive l.
  const q1 = shipToWorld(0, 200, s.ship.x, s.ship.y, s.ship.heading); expect(toStrip(s, q1.x, q1.y).l).toBeGreaterThan(0); expect(Math.abs(wrapPi(0))).toBe(0);
});
