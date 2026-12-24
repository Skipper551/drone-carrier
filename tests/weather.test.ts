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
  test('one that goes over the side takes its tow order with it', () => {
    const s = start(), d = drone(s, 'S-05'); run(s, 1); Object.assign(s.env, { seaState: 6, seaStateTarget: 6 }); s.ship.heading = s.ship.orderedHeading = s.env.waveFrom + Math.PI / 2; d.hull = 0.2;
    // It waits for a spot that is taken, so the order is still open when the ship rolls it off.
    expect(applyOrder(s, { type: 'move', drone: d.id, to: 'A4' }, by).ok).toBe(true); const said = (): boolean => s.reports.some((r) => /S-05 broke loose/.test(r.text)); while (!said() && s.time < 60) { step(s); expect(checkInvariants(s)).toEqual([]); }
    expect(said()).toBe(true); expect(d.place.kind).toBe('gone'); expect(s.deck.moves.some((m) => m.drone === d.id)).toBe(false);
  });
  test('nothing slides in First watch', () => { const s = createState(SCENARIOS['firstWatch']!, 3); for (let h = 0; h < 360; h += 30) expect(deckStrain(s, { heading: h * DEG, speed: 18 * KN })).toBeLessThan(0.6); });
});

describe('Bad weather', () => {
  test('the trawler lies somewhere else every time, always inside the circle', () => {
    const spots = new Set<string>(); for (let seed = 1; seed <= 12; seed++) { const s = run(start(seed), 1), t = s.actors.find((a) => a.name === 'Sanna Vik')!, k = s.taskings[0]!.area!; spots.add(`${t.pose.x.toFixed(0)}`); expect(hypot(t.pose.x - k.x, t.pose.y - k.y)).toBeLessThan(k.r); }
    expect(spots.size).toBe(12);
  });
  test('a blip is not a find', () => {
    // Two notches of radar do not reach her in this weather. Four show something, and that is all they show.
    const T0 = run(start(2), 20), her = (x: SimState): boolean => x.contacts.some((c) => x.contactTruth[c.id]?.id === x.actors.find((a) => a.name === 'Sanna Vik')!.id); expect(her(T0)).toBe(false);
    const s = start(2); applyOrder(s, { type: 'power', bus: 'propulsion', notches: 4 }, by); applyOrder(s, { type: 'power', bus: 'sensors', notches: 4 }, by); run(s, 60); expect(s.contacts.some((c) => s.contactTruth[c.id]?.id === s.actors.find((a) => a.name === 'Sanna Vik')!.id)).toBe(true); expect(s.taskings[0]!.status).toBe('active');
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

describe('one pad for everybody', () => {
  // Found by the bots: a relay was towed from the strip to street spot 2 under the rotors of a lifter that had just come down.
  const ready = (): { s: SimState; lifter: SimState['drones'][number]; tow: SimState['drones'][number] } => {
    const s = start(), lifter = drone(s, 'L-01'), tow = drone(s, 'R-02'); run(s, 1);
    lifter.place = { kind: 'air' }; lifter.frame = 'world'; lifter.phase = 'marshal'; lifter.level = 0; lifter.pose.z = 120;
    tow.place = { kind: 'loose' }; Object.assign(tow.pose, { x: -2.4, y: -13.1, h: 6.13, px: -2.4, py: -13.1 }); const s2 = drone(s, 'S-05'); s2.place = { kind: 'spot', spot: 'H6' }; s2.level = 1; s.deck.rev++; return { s, lifter, tow };
  };
  test('no landing while a tow rolls past', () => {
    const { s, lifter, tow } = ready(); expect(q.landCheck(s, lifter.id).blocked.some((b) => b.code === 'padTraffic')).toBe(false);
    expect(applyOrder(s, { type: 'move', drone: tow.id, to: 'S2' }, by).ok).toBe(true); run(s, 20); expect(s.deck.moves.some((m) => m.drone === tow.id && m.phase !== 'waiting')).toBe(true);
    expect(q.landCheck(s, lifter.id).blocked.some((b) => b.code === 'padTraffic')).toBe(true);
  });
  test('no tow past the pad while a lifter is coming down on it', () => {
    const { s, lifter, tow } = ready(); lifter.phase = 'final'; s.deck.rev++; const p = q.previewMove(s, tow.id, 'S2');
    expect(p.blockers.some((b) => b.kind === 'drone' && b.id === lifter.id)).toBe(true);
  });
});

describe('a lifter over a pad that will not hold still', () => {
  test('goes round after a while, and a dead battery brings it down', () => {
    const s = start(), d = drone(s, 'L-01'); run(s, 1); s.drones = s.drones.filter((x) => x === d);
    const over = (battery: number): void => { d.place = { kind: 'air' }; d.frame = 'world'; d.level = 0; d.phase = 'final'; d.leg = 0; d.phaseT = 0; d.battery = battery; d.cleared = true; Object.assign(d.pose, { x: s.ship.x + 60, y: s.ship.y + 60, z: 40 }); };
    // Hard round and round, as in the game in which the bots found it.
    const spin = (until: () => boolean, most: number): number => { const t = s.time; while (!until() && s.time - t < most) { applyOrder(s, { type: 'helm', heading: s.ship.heading + 2.5, speed: 24 * KN }, by); step(s); } return s.time - t; };
    spin(() => false, 40); over(0.5); expect(spin(() => d.phase !== 'final', 80)).toBeLessThan(60);
    over(0); spin(() => d.place.kind === 'gone', 60); expect(d.place.kind === 'gone' || d.place.kind === 'spot').toBe(true);
  });
});
