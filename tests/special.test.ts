import { describe, expect, test } from 'vitest';
import { applyOrder, checkInvariants, createState, SCENARIOS, step, type Drone, type SimState } from '../src/sim/index.ts';
import type { ScenarioDef } from '../src/sim/data/scenario.ts';
import { BUOY, POD, SWARM } from '../src/sim/data/missions.ts';
import { spawnActor } from '../src/sim/systems/hostiles/api.ts';

const by = { by: 'player' } as const;
/** A steady 15 knots of wind and the ship already into it at 14, so that everything can be launched. */
const sea = (group: ScenarioDef['airgroup'], seed = 1): SimState => createState({ ...SCENARIOS['sandbox']!, env: { windFrom: 230, windSpeed: 15, seaState: 0.8, waveFrom: 230, hour: 12 }, ship: { heading: 230, speed: 14 }, airgroup: group }, seed);
const until = (s: SimState, seconds: number, done: () => boolean = () => false): boolean => { const end = s.time + seconds; while (s.time < end) { step(s); expect(checkInvariants(s)).toEqual([]); if (done()) return true; } return false; };
const said = (s: SimState, t: RegExp): boolean => s.reports.some((r) => t.test(r.text));
const raid = (s: SimState, n: number): void => { for (let i = 0; i < n; i++) spawnActor(s, { kind: 'loiter', side: 'hostile', x: s.ship.x + 9000, y: s.ship.y + i * 700, heading: 4.7, speed: 55 }); };
const up = (s: SimState, d: Drone, cat: 'C1' | 'C2'): void => { until(s, 20); expect(applyOrder(s, { type: 'launch', drone: d.id, cat, force: true }, by).ok).toBe(true); expect(until(s, 60, () => d.place.kind === 'air')).toBe(true); };
/** The angled strip wants the wind from a little further round. */
const home = (s: SimState, d: Drone): boolean => { applyOrder(s, { type: 'helm', heading: 238, speed: 10 }, by); applyOrder(s, { type: 'recall', drone: d.id }, by); return until(s, 200, () => { if (d.phase === 'marshal' && !d.cleared) applyOrder(s, { type: 'land', drone: d.id, force: true }, by); return d.place.kind === 'strip'; }); };

describe('submarine hunter', () => {
  test('lays buoys apart from each other, they hear a submarine, it gets a torpedo and runs', () => {
    const s = sea([{ type: 'subhunter', num: 1, spot: 'C1', battery: 1 }]), h = s.ship.heading, a = spawnActor(s, { kind: 'submarine', side: 'hostile', x: s.ship.x + Math.sin(h) * 5800, y: s.ship.y + Math.cos(h) * 5800, heading: h + 3.14, speed: 3 })!, d = s.drones[0]!;
    expect(applyOrder(s, { type: 'mission', drone: d.id, mission: { kind: 'listen', x: a.pose.x + 400, y: a.pose.y - 400, r: 2600 } }, by).ok).toBe(true); up(s, d, 'C1');
    expect(until(s, 200, () => s.contacts.some((c) => c.domain === 'sub'))).toBe(true); expect(s.buoys.length).toBeGreaterThan(0); expect(until(s, 120, () => (d.stores['torpedo'] ?? 0) === 0)).toBe(true);
    expect(until(s, 90, () => a.orders.kind === 'evade' || a.orders.kind === 'leave' || a.dead)).toBe(true); until(s, 60);
    for (const x of s.buoys) for (const y of s.buoys) if (x !== y) expect(Math.hypot(x.x - y.x, x.y - y.y)).toBeGreaterThanOrEqual(BUOY.apart - 1); expect((d.stores['buoy'] ?? 0) + s.buoys.length).toBe(6);
  });
  test('buoys go quiet after their time', () => { const s = sea([]); s.buoys.push({ id: 900, x: 100, y: 100, until: s.time + 5, drone: 1 }); until(s, 4); expect(s.buoys.length).toBe(1); until(s, 2); expect(s.buoys.length).toBe(0); expect(said(s, /last buoy/)).toBe(true); });
  test('without one, a submarine reaches the ship', () => { const s = sea([]), h = s.ship.heading; spawnActor(s, { kind: 'submarine', side: 'hostile', x: s.ship.x + Math.sin(h) * 5000, y: s.ship.y + Math.cos(h) * 5000, heading: h + 3.14, speed: 3 }); expect(until(s, 600, () => (s.stats['hostileFired.torpedo'] ?? 0) > 0)).toBe(true); });
});

describe('swarm', () => {
  test('sends its units at a raid one by one and brings the leader home, which clears the strip quickly', () => {
    const s = sea([{ type: 'swarm', num: 1, spot: 'C2', battery: 1 }]), d = s.drones[0]!; raid(s, 4);
    applyOrder(s, { type: 'mission', drone: d.id, mission: { kind: 'patrol', x: s.ship.x + 4000, y: s.ship.y + 1000, r: 1200 } }, by); up(s, d, 'C2'); expect(d.units).toBe(SWARM.units);
    expect(until(s, 260, () => d.units === 1)).toBe(true); expect(d.stores['charge']).toBe(0); expect(until(s, 60, () => d.phase === 'return' || d.phase === 'marshal')).toBe(true); expect(s.stats['kills'] ?? 0).toBeGreaterThanOrEqual(2); expect(d.place.kind).toBe('air');
  });
  test('a full swarm keeps the strip for the time in the net, and units can be left behind to save it', () => {
    for (const leave of [0, 7]) {
      const s = sea([{ type: 'swarm', num: 1, spot: 'C2', battery: 1, loadout: 'eyes' }]), d = s.drones[0]!; applyOrder(s, { type: 'mission', drone: d.id, mission: { kind: 'patrol', x: s.ship.x + 1500, y: s.ship.y, r: 900 } }, by); up(s, d, 'C2'); until(s, 15);
      if (leave) { expect(applyOrder(s, { type: 'abandon', drone: d.id, units: 12 }, by).ok).toBe(false); const c = s.confidence; expect(applyOrder(s, { type: 'abandon', drone: d.id, units: leave }, by).ok).toBe(true); until(s, 2); expect(s.confidence).toBeLessThan(c); }
      expect(home(s, d)).toBe(true); const t = s.time; expect(until(s, 90, () => d.phase === 'none')).toBe(true); const took = s.time - t, net = (SWARM.units - leave) * SWARM.perUnit; expect(took).toBeGreaterThan(net); expect(took).toBeLessThan(net + 14);
    }
  });
  test('new units come with the next loadout', () => { const s = sea([{ type: 'swarm', num: 1, spot: 'H3', battery: 1 }]), d = s.drones[0]!; d.units = 1; d.stores = { charge: 0 }; d.armed = false; expect(applyOrder(s, { type: 'loadout', drone: d.id, loadout: 'charges' }, by).ok).toBe(true); expect(until(s, 200, () => d.units === SWARM.units)).toBe(true); expect(d.stores['charge']).toBe(SWARM.units - 1); });
  test('only a swarm in the air has anything to leave behind', () => { const s = sea([{ type: 'swarm', num: 1, spot: 'S1', battery: 1 }, { type: 'scout', num: 1, spot: 'S2', battery: 1 }]); for (const d of s.drones) expect(applyOrder(s, { type: 'abandon', drone: d.id }, by).ok).toBe(false); });
});

describe('jammer', () => {
  test('hides the ship from a raid that would have hit her, and its pods cool before it charges', () => {
    const hits = (with_: boolean): SimState => { const s = sea([{ type: 'jammer', num: 1, spot: 'C2', battery: 1 }]), d = s.drones[0]!; raid(s, 3); if (with_) { applyOrder(s, { type: 'mission', drone: d.id, mission: { kind: 'jam', x: s.ship.x + 2000, y: s.ship.y } }, by); up(s, d, 'C2'); } until(s, 270); return s; };
    expect(hits(false).stats['struck:drone'] ?? 0).toBeGreaterThan(0); const s = hits(true); expect(s.stats['struck:drone'] ?? 0).toBe(0);
  });
  test('cannot take charge while the pods are hot', () => { const s = sea([{ type: 'jammer', num: 1, spot: 'S1', battery: 0.5 }]), d = s.drones[0]!; d.stores['hot'] = s.time + POD.cool; applyOrder(s, { type: 'power', bus: 'charging', notches: 4 }, by); applyOrder(s, { type: 'charge', drone: d.id, rate: 1 }, by); until(s, POD.cool - 5); expect(d.battery).toBeCloseTo(0.5, 5); until(s, 30); expect(d.battery).toBeGreaterThan(0.5); });
});
