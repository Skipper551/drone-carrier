import { describe, expect, test } from 'vitest';
import { applyOrder, checkInvariants, createState, hashState, SCENARIOS, step, type Actor, type SimState } from '../src/sim/index.ts';
import { bearing, hypot, wrapPi } from '../src/sim/core/math.ts';
import { roll } from '../src/sim/core/rng.ts';
import { DECK } from '../src/sim/data/layout.ts';
import { ROUNDS } from '../src/sim/data/projectiles.ts';
import { actorFires, hostilesLeft, informEnemy, spawnRaid } from '../src/sim/systems/hostiles/api.ts';
import { launch, shotOdds, stepProjectiles, weakPoint, type Shot } from '../src/sim/systems/weapons/projectiles.ts';
import { order, put, run, said, sea } from './sky-kit.ts';

const clone = (s: SimState): SimState => JSON.parse(JSON.stringify(s)) as SimState;
/** Only the shots move, so a test measures the shot and nothing else. */
const fly = (s: SimState, seconds: number): void => { for (let i = 0; i < seconds * 10 && s.projectiles.length; i++) { s.tick++; s.time = s.tick / 10; stepProjectiles(s); } };

describe('guided shots', () => {
  const shot = (s: SimState, a: Actor, more: Partial<Shot> = {}): Shot => ({ round: 'dart', side: 'own', from: { x: a.pose.x, y: a.pose.y - 2500, z: 250 }, target: { kind: 'actor', id: a.id }, shooter: null, ...more });
  test('hits come as often as the data says, one roll per round', () => {
    let hit = 0; const n = 600; for (let seed = 0; seed < n; seed++) { const s = sea({ seed }), a = put(s, 'surveyDrone', 'neutral', 0, 6000); a.pose.z = a.pose.pz = 250; const h = a.hull; launch(s, shot(s, a)); fly(s, 12); expect(s.projectiles).toHaveLength(0); if (a.hull < h || a.dead) hit++; }
    expect(Math.abs(hit / n - ROUNDS.dart!.hit)).toBeLessThan(0.045);
  });
  test('no round turns faster than its limit or flies faster than its best', () => {
    for (const id of Object.keys(ROUNDS)) { const R = ROUNDS[id]!, s = sea(), a = put(s, R.kind === 'torpedo' ? 'freighter' : 'loiter', 'hostile', 1500, 2500, { heading: 1, speed: 40, orders: { kind: 'course' } }), p = launch(s, { round: id, side: 'own', from: { x: 0, y: 0, z: R.kind === 'torpedo' ? -4 : 60 }, target: { kind: 'actor', id: a.id }, heading: 0, shooter: null })!;
      for (let i = 0; i < 300 && s.projectiles.length; i++) { const vx = p.vx, vy = p.vy, vz = p.vz; stepProjectiles(s); const v = hypot(p.vx, p.vy, p.vz), dot = (vx * p.vx + vy * p.vy + vz * p.vz) / (hypot(vx, vy, vz) * v || 1); expect(Math.acos(Math.min(1, dot)), id).toBeLessThanOrEqual(R.turn * 0.1 * 1.02 + 1e-4); expect(v, id).toBeLessThanOrEqual(Math.max(R.speed, R.start) * 1.001); } }
  });
  test('the odds shown are the odds flown, at every range and angle, standing and moving', () => {
    let far = 0, zero = 0; for (const [round, kind, z, tz] of [['dart', 'surveyDrone', 250, 250], ['asm', 'freighter', 220, 4], ['torpedo', 'freighter', 0, 0]] as const) for (const range of [300, 900, 2500, 5000, 9000, 14000, 20000]) for (const off of [0, 0.6, 1.5, 3.1]) for (const speed of [0, 8]) {
      let hit = 0, odds = 0; const n = 24; for (let seed = 1; seed <= n; seed++) { const s = sea({ seed }), a = put(s, kind, 'neutral', 0, 9000, { heading: 1, speed, orders: { kind: 'course' } }); a.pose.z = a.pose.pz = tz; const v = { vx: Math.sin(1) * speed, vy: Math.cos(1) * speed }, from = { x: a.pose.x, y: a.pose.y - range, z }; odds = shotOdds(round, from, { x: a.pose.x, y: a.pose.y, z: tz, ...v }, off).odds; launch(s, { round, side: 'own', from, target: { kind: 'actor', id: a.id }, heading: off, shooter: null });
        for (let i = 0; i < 2000 && s.projectiles.length; i++) { s.tick++; s.time = s.tick / 10; Object.assign(a.pose, { px: a.pose.x, py: a.pose.y, x: a.pose.x + v.vx / 10, y: a.pose.y + v.vy / 10 }); stepProjectiles(s); } if (a.hull < 1 || a.dead) hit++; }
      const what = `${round} ${range} m, ${off} off, ${speed} m/s: shown ${odds}, flown ${hit / n}`; if (odds === 0) { zero++; expect(hit, what).toBe(0); } else { far++; expect(Math.abs(hit / n - odds), what).toBeLessThan(0.34); } }
    expect(far).toBeGreaterThan(50); expect(zero).toBeGreaterThan(30);
  });
  test('aimed at a contact it goes to where the picture says, so a bad track wastes it', () => {
    let good = 0, bad = 0; for (let seed = 1; seed < 25; seed++) for (const off of [0, 5000]) { const s = sea({ seed }), a = put(s, 'surveyDrone', 'hostile', 0, 6000, { orders: { kind: 'hold' } }); for (let i = 0; i < 40; i++) step(s); const c = s.contacts.find((x) => s.contactTruth[x.id]?.id === a.id); if (!c) continue; const h = a.hull; a.speed = 0; c.x += off; launch(s, { round: 'dart', side: 'own', from: { x: a.pose.x, y: a.pose.y - 2500, z: a.pose.z }, target: { kind: 'contact', id: c.id }, shooter: null }); fly(s, 12); if (a.hull < h || a.dead) { if (off) bad++; else good++; } }
    expect(good).toBeGreaterThan(12); expect(bad).toBeLessThan(good / 3);
  });
  test('every weak point lies on the ship', () => { for (let r = 0; r < 1; r += 0.04) { const w = weakPoint(r); expect(Math.abs(w.x)).toBeLessThan(110); expect(w.y).toBeGreaterThan(DECK.y0 - 1); expect(w.y).toBeLessThan(DECK.y1 + 1); } });
});

describe('hostile minds', () => {
  test('a missile that gets there damages the ship and says why', () => {
    let hits = 0; for (let seed = 1; seed < 9; seed++) { const s = sea({ seed, kn: 0 }), a = put(s, 'bomber', 'hostile', 0, 7000, { heading: Math.PI, speed: 100 }); actorFires(s, a, 'missile'); const before = s.ship.hull; run(s, 60); if (s.ship.hull < before) hits++; expect(s.reports.some((r) => /missile/i.test(r.text))).toBe(true); } expect(hits).toBeGreaterThan(5);
  });
  test('raids go where the ship was last seen, not where it is', () => {
    const s = sea({ kn: 0 }); s.power.want.sensors = 0; s.power.got.sensors = 0; informEnemy(s, 60, null); const was = { x: s.ship.x, y: s.ship.y }; s.enemy.seenAt = 0; s.enemy.vx = 0; s.enemy.vy = 0; s.ship.x += 9000; s.ship.px += 9000;
    const [a] = spawnRaid(s, { kind: 'loiter', count: 1, bearing: Math.PI * 1.5, range: 9000 }); a!.pose.x = a!.pose.px = was.x - 6000; a!.pose.y = a!.pose.py = was.y; for (let i = 0; i < 60; i++) step(s);
    const to = (x: number, y: number): number => Math.abs(wrapPi(bearing(a!.pose.x, a!.pose.y, x, y) - a!.pose.h)); expect(to(was.x, was.y)).toBeLessThan(0.45);
  });
  test('raiders break off when hurt, and leave', () => {
    const s = sea({ kn: 0 }), a = put(s, 'raider', 'hostile', 0, 2500, {}); run(s, 5); a.hull = 0.3; run(s, 30); expect(a.orders.kind).toBe('leave'); expect(hostilesLeft(s)).toBe(0); const far = hypot(a.pose.x - s.ship.x, a.pose.y - s.ship.y); run(s, 60); expect(hypot(a.pose.x - s.ship.x, a.pose.y - s.ship.y)).toBeGreaterThan(far);
  });
  test('a swarm comes in on a wide front', () => { const s = sea(), xs = spawnRaid(s, { kind: 'loiter', count: 8, bearing: 0, range: 12000, spread: 900 }); expect(xs).toHaveLength(8); const b = xs.map((a) => wrapPi(bearing(s.ship.x, s.ship.y, a.pose.x, a.pose.y))); expect(Math.max(...b) - Math.min(...b)).toBeGreaterThan(0.4); });
});

/** A sky with a bit of everything, drawn from a seed. */
function randomSky(seed: number, n = 14): SimState {
  const r = (k: number): number => roll(seed, 'misc', k, 0), s = sea({ seed, rain: r(1) > 0.6 ? r(2) : 0, fog: r(3) > 0.85 ? 0.5 : 0, sea: r(4) * 5, sensors: Math.floor(r(5) * 5), hour: r(6) * 24, kn: 8 + r(7) * 14, group: [
    { type: 'scout', num: 1, air: { x: 2000, y: 3000, phase: 'station' }, mission: { kind: 'scout', x: 2000, y: 3000, r: 1500 } }, { type: 'interceptor', num: 2, air: { x: -2000, y: 3000, phase: 'station' }, mission: { kind: 'patrol', x: 0, y: 2000, r: 1500 } }, { type: 'strike', num: 3, spot: 'A1' }, { type: 'scout', num: 4, spot: 'C1', spread: true }] });
  const kinds = ['raider', 'loiter', 'bomber', 'recon', 'jamDrone', 'corvette', 'trawler', 'freighter', 'airliner', 'yacht', 'surveyDrone'] as const;
  for (let i = 0; i < n; i++) { const k = kinds[Math.floor(r(10 + i) * kinds.length)]!, a = r(40 + i) * Math.PI * 2, d = 1500 + r(70 + i) * 15000; put(s, k, ['trawler', 'freighter', 'airliner', 'yacht'].includes(k) ? 'neutral' : 'hostile', Math.sin(a) * d, Math.cos(a) * d, { heading: r(100 + i) * 6, speed: 5 }); }
  return s;
}
describe('the whole sky', () => {
  test('a hundred random skies never reach an impossible state', () => {
    let fired = 0; for (let seed = 1; seed <= 100; seed++) {
      const s = randomSky(seed); for (let i = 0; i < 700; i++) { step(s); if (i % 90 === 0) { const d = s.drones.find((x) => x.type === 'interceptor'), c = s.contacts[Math.floor(roll(seed, 'misc', 200 + i, 0) * s.contacts.length)]; if (d && c) applyOrder(s, { type: 'mission', drone: d.id, mission: { kind: 'intercept', contact: c.id } }, { by: 'player' }); if (c) applyOrder(s, { type: 'identify', contact: c.id, as: 'hostile' }, { by: 'player' }); } if (i % 25 === 0) { const bad = checkInvariants(s); if (bad.length) throw new Error(`seed ${seed} t=${s.time.toFixed(1)} ${bad.join('; ')}`); } }
      fired += Object.entries(s.stats).filter(([k]) => k.startsWith('fired.')).reduce((a, [, v]) => a + v, 0); }
    expect(fired).toBeGreaterThan(100);
  }, 60000);
  test('the same seed gives the same sky, and a save picks up where it was', () => {
    const a = randomSky(7), b = randomSky(7); for (let i = 0; i < 300; i++) { step(a); step(b); } expect(hashState(a)).toBe(hashState(b)); const c = clone(a); for (let i = 0; i < 300; i++) { step(a); step(c); } expect(hashState(c)).toBe(hashState(a));
  });
  test('sixty vessels and forty shots cost less than a millisecond a step', () => {
    const s = randomSky(3, 60); const fill = (): void => { while (s.projectiles.length < 40) { const a = s.actors[s.projectiles.length % s.actors.length]!; launch(s, { round: 'asm', side: 'own', from: { x: 0, y: 0, z: 30 }, target: { kind: 'actor', id: a.id }, shooter: null }); } };
    for (let i = 0; i < 100; i++) step(s); const times: number[] = []; for (let i = 0; i < 300; i++) { fill(); const t = performance.now(); step(s); times.push(performance.now() - t); } times.sort((x, y) => x - y); expect(s.actors.length).toBeGreaterThan(40);
    // The median, because other programs on this machine make single steps slow.
    expect(times[150]!).toBeLessThan(1);
  });
});

test('First watch is lost when the runaway is ignored and won when N-09 is sent', () => {
  const play = (hunt: boolean): SimState => { const s = createState(SCENARIOS.firstWatch!, 2), n = s.drones.find((d) => d.tail === 'N-09')!; let sent = false;
    for (let i = 0; i < 9000 && !s.outcome; i++) { step(s); if (s.tick === 700) order(s, { type: 'move', drone: n.id, to: 'C2' }); const k = s.taskings.find((x) => x.data['key'] === 'survey'); if (hunt && k && !sent && s.time > 400) { order(s, { type: 'helm', heading: 1.4 }); if (n.place.kind === 'spot' && n.place.spot === 'C2') { sent = order(s, { type: 'sortie', drone: n.id, tasking: k.id }) === 'ok'; order(s, { type: 'launch', drone: n.id }); } } } return s; };
  const lost = play(false); expect(lost.outcome).toMatchObject({ won: false, title: 'The Corran Light was hit' }); expect(said(lost, /is hit, struck by a runaway survey drone/)).toBe(true);
  const s = play(true), k = s.taskings.find((x) => x.data['key'] === 'survey')!; expect(k.status).toBe('done'); expect(s.stats['kills.surveyDrone']).toBe(1);
  // Nobody was sent to look, so nobody knows who the stranger is.
  expect(s.taskings.find((x) => x.data['key'] === 'look')!.status).toBe('failed');
});
