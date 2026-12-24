import { describe, expect, test } from 'vitest';
import { applyOrder, checkInvariants, createState, q, SCENARIOS, step } from '../src/sim/index.ts';
import { DEG, KN, hypot } from '../src/sim/core/math.ts';
import { deckStrain, looseOnDeck } from '../src/sim/systems/deck/loose.ts';
import { seaMotion } from '../src/sim/systems/ship/motion.ts';
import type { SimState } from '../src/sim/types.ts';

const by = { by: 'player' } as const, start = (seed = 1): SimState => createState(SCENARIOS['badWeather']!, seed);
const run = (s: SimState, until: number): SimState => { while (s.time < until && !s.outcome) step(s); return s; };
const drone = (s: SimState, tail: string) => s.drones.find((d) => d.tail === tail)!;

describe('heavy weather', () => {
  test('the forecast is what comes', () => {
    const s = start(), ahead = q.outlook(s); expect(ahead.length).toBe(4);
    for (const o of ahead) { while (s.time < o.by + 1) { s.outcome = null; step(s); } if (o.windSpeed) expect(s.env.windSpeed / KN).toBeCloseTo(o.windSpeed, 0); if (o.windFrom) expect(s.env.windFrom / DEG).toBeCloseTo(o.windFrom, 0); if (o.seaState) expect(s.env.seaState).toBeCloseTo(o.seaState, 1); }
    expect(q.outlook(s)).toEqual([]);
  }, 20000);
  test('the old sea keeps running after the wind has gone round', () => {
    const s = start(); while (s.time < 700) { s.outcome = null; step(s); }
    expect(s.env.windFrom / DEG).toBeGreaterThan(280); expect(s.env.waveFrom / DEG).toBeLessThan(205);
    // No course has it all: into the wind she rolls, into the sea she has the wind across the deck.
    const into = seaMotion(s.env, s.env.windFrom, 12 * KN), sea = seaMotion(s.env, s.env.waveFrom, 12 * KN); expect(into.roll).toBeGreaterThan(sea.roll * 2); expect(Math.abs(q.steadyWind(s, s.env.waveFrom, 12 * KN).cat.cross) / KN).toBeGreaterThan(20);
  }, 20000);
  test('she pitches less running before the sea than into it', () => {
    const e = start().env; expect(seaMotion(e, e.waveFrom + Math.PI, 15 * KN).pitch).toBeLessThan(seaMotion(e, e.waveFrom, 15 * KN).pitch * 0.5);
  });
  test('loose airframes slide across the sea, lashed ones and those below do not', () => {
    const s = start(); Object.assign(s.env, { seaState: 5, seaStateTarget: 5, windSpeed: 35 * KN, windSpeedTarget: 35 * KN }); s.ship.heading = s.ship.orderedHeading = s.env.waveFrom + Math.PI / 2;
    expect(applyOrder(s, { type: 'lash', drone: drone(s, 'N-07').id, on: true }, by).ok).toBe(true); expect(deckStrain(s)).toBeGreaterThan(1);
    expect(deckStrain(s, { heading: s.env.waveFrom, speed: 5 * KN })).toBeLessThan(1); run(s, 130);
    expect(drone(s, 'N-07').hull).toBe(1); expect(drone(s, 'R-04').hull).toBe(1); expect(drone(s, 'S-05').hull).toBeLessThan(0.9);
    const said = s.reports.filter((r) => /working loose|slid into its chocks/.test(r.text)); expect(said[0]!.text).toContain('working loose'); expect(said.some((r) => /slid into/.test(r.text) && r.because !== null)).toBe(true); expect(looseOnDeck(s).some((d) => d.tail === 'N-07')).toBe(false);
  });
  test('nothing slides in First watch', () => { const s = createState(SCENARIOS['firstWatch']!, 3); for (let h = 0; h < 360; h += 30) expect(deckStrain(s, { heading: h * DEG, speed: 18 * KN })).toBeLessThan(0.6); });
});

describe('Bad weather', () => {
  test('the trawler lies somewhere else every time, always inside the circle', () => {
    const spots = new Set<string>(); for (let seed = 1; seed <= 12; seed++) { const s = run(start(seed), 1), t = s.actors.find((a) => a.name === 'Sanna Vik')!, k = s.taskings[0]!.area!; spots.add(`${t.pose.x.toFixed(0)}`); expect(hypot(t.pose.x - k.x, t.pose.y - k.y)).toBeLessThan(k.r); }
    expect(spots.size).toBe(12);
  });
  test('a blip is not a find', () => {
    const s = run(start(), 20); expect(s.contacts.some((c) => s.contactTruth[c.id]?.id === s.actors.find((a) => a.name === 'Sanna Vik')!.id)).toBe(true); expect(s.taskings[0]!.status).toBe('active');
  });
  test('doing nothing loses and says why, with no impossible states', () => {
    const s = start(5); while (!s.outcome && s.time < 1200) { step(s); if (s.tick % 50 === 0) expect(checkInvariants(s)).toEqual([]); }
    expect(s.outcome!.won).toBe(false); expect(s.outcome!.title).toBe('Nobody found the Sanna Vik'); expect(s.outcome!.why.length).toBeGreaterThan(0);
  });
  test('when she sinks the same contact becomes rafts, and people are lost one by one', () => {
    const s = start(2), T = (): (typeof s.actors)[number] => s.actors.find((a) => a.name.startsWith('Sanna Vik'))!; run(s, 1); const id = T().id;
    while (s.time < 900) { s.outcome = null; step(s); } const a = T(); expect(a.id).toBe(id); expect(a.kind).toBe('survivors'); expect(a.stores['people']).toBeLessThan(14); expect(a.stores['people']).toBeGreaterThan(4); expect(s.reports.some((r) => /to the cold/.test(r.text))).toBe(true);
  }, 20000);
});
