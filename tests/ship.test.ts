import { describe, expect, test } from 'vitest';
import { applyOrder, createState, hashState, q, SCENARIOS, step, type ScenarioDef, type SimState } from '../src/sim/index.ts';
import { DEG, KN, wrapPi } from '../src/sim/core/math.ts';
import { STRIP_ANGLE, windOver } from '../src/sim/systems/ship/api.ts';
import { setWeather } from '../src/sim/systems/ship/index.ts';

function sea(over: { kn?: number; heading?: number; windFrom?: number; windSpeed?: number; seaState?: number; propulsion?: number } = {}, seed = 1): SimState {
  const d = JSON.parse(JSON.stringify(SCENARIOS.sandbox)) as ScenarioDef;
  d.ship = { heading: over.heading ?? 0, speed: over.kn ?? 10 };
  d.env.seaState = over.seaState ?? 0; d.env.windFrom = over.windFrom ?? 0; d.env.windSpeed = over.windSpeed ?? 0; d.env.waveFrom = over.windFrom ?? 0;
  d.power = { propulsion: over.propulsion ?? 8, catapults: 0, charging: 0, sensors: 0, weapons: 0, life: 0 };
  return createState(d, seed);
}
const run = (s: SimState, seconds: number, each?: () => void): void => { for (let i = Math.round(seconds * 10); i > 0; i--) { step(s); each?.(); } };
/** Seconds until the heading stays within 2 degrees of the order. */
function turnTime(s: SimState, degrees: number): number {
  applyOrder(s, { type: 'helm', heading: degrees * DEG }, { by: 'player' }); let last = 0;
  run(s, 150, () => { if (Math.abs(wrapPi(s.ship.heading - degrees * DEG)) > 2 * DEG) last = s.time; }); return last;
}

describe('handling', () => {
  test('a quarter turn at speed takes about a minute, with a visible wait first', () => {
    const s = sea({ kn: 25 }); applyOrder(s, { type: 'helm', heading: 90 * DEG }, { by: 'player' });
    run(s, 1.5); expect(s.ship.heading / DEG).toBeLessThan(0.6);
    const t = turnTime(sea({ kn: 25 }), 90); expect(t).toBeGreaterThan(50); expect(t).toBeLessThan(68);
  });
  test('35 degrees at 10 knots takes about 23 seconds', () => { const t = turnTime(sea({ kn: 10 }), 35); expect(t).toBeGreaterThan(19); expect(t).toBeLessThan(27); });
  test('turning circle is about 500 m across the bow at 30 knots', () => {
    const s = sea({ kn: 30 }); applyOrder(s, { type: 'helm', heading: 90 * DEG }, { by: 'player' });
    let advance = 0; run(s, 80, () => { if (!advance && s.ship.heading > 87 * DEG) advance = s.ship.y; });
    expect(advance).toBeGreaterThan(400); expect(advance).toBeLessThan(600);
  });
  test('10 to 25 knots takes about 75 seconds', () => {
    const s = sea({ kn: 10 }); applyOrder(s, { type: 'helm', speed: 25 * KN }, { by: 'player' }); let t = 0;
    while (s.ship.speed < 24.5 * KN && t < 200) { step(s); t += 0.1; } expect(t).toBeGreaterThan(62); expect(t).toBeLessThan(88);
  });
  test('she turns the short way and does not swing past', () => {
    const s = sea({ kn: 18, heading: 350 }); applyOrder(s, { type: 'helm', heading: 40 * DEG }, { by: 'player' }); let past = 0;
    run(s, 90, () => { past = Math.max(past, wrapPi(s.ship.heading - 40 * DEG)); expect(wrapPi(s.ship.heading - 190 * DEG)).not.toBeCloseTo(0, 1); });
    expect(past).toBeLessThan(1.5 * DEG); expect(Math.abs(wrapPi(s.ship.heading - 40 * DEG))).toBeLessThan(0.5 * DEG);
  });
  test('a hard turn costs speed and leans her outwards', () => {
    const s = sea({ kn: 28 }); applyOrder(s, { type: 'helm', heading: 170 * DEG }, { by: 'player' }); let slow = 99, lean = 0;
    run(s, 60, () => { slow = Math.min(slow, s.ship.speed / KN); lean = Math.min(lean, s.ship.roll / DEG); });
    expect(slow).toBeLessThan(22); expect(slow).toBeGreaterThan(16);
    expect(lean).toBeLessThan(-4); expect(lean).toBeGreaterThan(-9);
  });
  test('speed is held back by propulsion power, and says so', () => {
    const s = sea({ kn: 10, propulsion: 3 }); applyOrder(s, { type: 'helm', speed: 25 * KN }, { by: 'player' }); run(s, 150);
    expect(s.ship.speed / KN).toBeCloseTo(14.5, 0); expect(s.reports.at(-1)!.text).toBe('25 knots needs 7 on propulsion. With 3 she makes 15.');
  });
  test('broken steering gear slows the turn', () => { const s = sea({ kn: 20 }); s.comps.find((c) => c.id === 'STG')!.health = 0.3; expect(turnTime(s, 35)).toBeGreaterThan(45); });
});

describe('sea', () => {
  const peak = (kn: number, off: number, seaState = 5): { pitch: number; roll: number; motion: number; low: number } => {
    const s = sea({ kn, windFrom: off, seaState }); let pitch = 0, roll = 0, motion = 0, low = 9; run(s, 20);
    run(s, 240, () => { pitch = Math.max(pitch, Math.abs(s.ship.pitch) / DEG); roll = Math.max(roll, Math.abs(s.ship.roll) / DEG); motion = Math.max(motion, s.ship.deckMotion); low = Math.min(low, s.ship.deckMotion); });
    return { pitch, roll, motion, low };
  };
  test('head seas at 15 knots pitch 2.2 degrees in sea 5, and 25 degrees off the bow about 1.5', () => {
    const a = peak(15, 0), b = peak(15, 25); expect(a.pitch).toBeGreaterThan(1.9); expect(a.pitch).toBeLessThan(2.6); expect(b.pitch).toBeGreaterThan(1.1); expect(b.pitch).toBeLessThan(1.8);
  });
  test('slower is steadier, beam seas roll', () => { expect(peak(5, 0).pitch).toBeLessThan(peak(15, 0).pitch); expect(peak(10, 90).roll).toBeGreaterThan(3 * peak(10, 0).roll); });
  test('swell comes in sets with quiet spells between', () => { const a = peak(15, 0); expect(a.low).toBeLessThan(a.motion * 0.35); });
  test('list and trim are where she rests', () => { const s = sea(); for (let i = 0; i < 900; i++) { s.ship.list = 3 * DEG; s.ship.trim = -1 * DEG; run(s, 0.1); } expect(s.ship.roll / DEG).toBeCloseTo(3, 1); expect(s.ship.pitch / DEG).toBeCloseTo(-1, 1); expect(s.ship.deckMotion).toBeLessThan(0.02);
    // Without water inside to hold her there she comes upright again.
    run(s, 90); expect(Math.abs(s.ship.roll / DEG)).toBeLessThan(0.1); });
});

describe('wind over the deck', () => {
  test('hand checked cases', () => {
    // First watch: heading north at 10, wind 14 from 060. Head 10 + 14 cos 60 = 17, cross 14 sin 60 = 12.1.
    const w = windOver(60 * DEG, 14, 0, 10); expect(w.cat.head).toBeCloseTo(17, 6); expect(w.cat.cross).toBeCloseTo(12.124, 3); expect(w.strip.cross).toBeCloseTo(14.67, 2);
    // Turned 35 degrees: cross 14 sin 25 = 5.9 on the catapults, and the strip is just inside 10.
    const t = windOver(60 * DEG, 14, 35 * DEG, 10); expect(t.cat.cross).toBeCloseTo(5.917, 3); expect(t.strip.cross).toBeCloseTo(9.44, 2); expect(t.strip.cross).toBeLessThan(10);
    // Dead ahead the strip still has crosswind, from starboard, because it points to port.
    const a = windOver(0, 12, 0, 15); expect(a.strip.cross).toBeCloseTo(27 * Math.sin(-STRIP_ANGLE), 6); expect(a.strip.cross).toBeCloseTo(4.29, 2); expect(a.from).toBeCloseTo(0, 9);
    // Downwind at the wind's own speed: nothing over the deck.
    expect(windOver(180 * DEG, 12, 0, 12).speed).toBeCloseTo(0, 6);
    // From port, 90 degrees: cross is negative.
    expect(windOver(270 * DEG, 10, 0, 0).cat.cross).toBeCloseTo(-10, 6);
  });
  test('gusts wander around the steady wind', () => {
    const s = sea({ windFrom: 60, windSpeed: 14 }); let sum = 0, n = 0, lo = 99, hi = 0;
    run(s, 600, () => { const v = s.ship.wod.cat.cross / KN; sum += v; n++; lo = Math.min(lo, v); hi = Math.max(hi, v); });
    expect(sum / n).toBeCloseTo(12.1, 0); expect(hi - lo).toBeGreaterThan(1.5); expect(hi - lo).toBeLessThan(6);
  });
});

describe('helm preview', () => {
  test('matches what the ship then does, and changes nothing', () => {
    const s = sea({ kn: 12, windFrom: 60, windSpeed: 14 }); run(s, 3); const before = hashState(s);
    const p = q.previewHelm(s, 70 * DEG, 20 * KN); expect(hashState(s)).toBe(before);
    expect(p.samples).toHaveLength(19); expect(p.notches).toBe(5);
    applyOrder(s, { type: 'helm', heading: 70 * DEG, speed: 20 * KN }, { by: 'player' });
    for (const a of p.samples.slice(1)) { while (s.time < a.t + 3 - 1e-6) step(s); expect(Math.abs(wrapPi(s.ship.heading - a.heading)) / DEG).toBeLessThan(0.01); expect(s.ship.speed).toBeCloseTo(a.speed, 3); expect(s.ship.x).toBeCloseTo(a.x, 1); }
  });
});

describe('weather', () => {
  test('a change arrives over its time and is announced once', () => {
    const s = sea({ windFrom: 60, windSpeed: 14 }); setWeather(s, { windFrom: 110, windSpeed: 22, seaState: 3 }, 60);
    expect(s.reports.at(-1)!.text).toBe('Wind veering. It will be 22 knots from 110.');
    run(s, 30); expect(s.env.windFrom / DEG).toBeCloseTo(85, 0); expect(s.env.seaState).toBeCloseTo(1.5, 1);
    run(s, 40); expect(s.env.windFrom / DEG).toBeCloseTo(110, 5); expect(s.env.windSpeed / KN).toBeCloseTo(22, 5); expect(s.reports).toHaveLength(1);
  });
  test('it goes the short way through north', () => { const s = sea({ windFrom: 350, windSpeed: 14 }); setWeather(s, { windFrom: 20 }, 10); run(s, 5); expect(Math.abs(wrapPi(s.env.windFrom - 5 * DEG)) / DEG).toBeLessThan(0.5); });
  test('a scenario timeline, run by the director, fires each entry once', () => {
    const d = JSON.parse(JSON.stringify(SCENARIOS.sandbox)) as ScenarioDef; d.weather = [{ t: 5, over: 5, windSpeed: 24 }]; SCENARIOS['weatherTest'] = { ...d, id: 'weatherTest' };
    const s = createState(SCENARIOS['weatherTest']!, 1); run(s, 12); delete SCENARIOS['weatherTest'];
    expect(s.reports.filter((r) => r.from === 'Bridge')).toHaveLength(1); expect(s.env.windSpeed / KN).toBeCloseTo(24, 5);
  });
});

test('refused helm orders change nothing', () => {
  const s = sea(), h = hashState(s); expect(applyOrder(s, { type: 'helm', heading: Number.NaN }, { by: 'player' }).ok).toBe(false); expect(applyOrder(s, { type: 'helm' }, { by: 'player' }).ok).toBe(false); expect(hashState(s)).toBe(h);
});
