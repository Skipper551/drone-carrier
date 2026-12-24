import { describe, expect, test } from 'vitest';
import { applyOrder, checkInvariants, createState, q, SCENARIOS, step, type Order, type SimState } from '../src/sim/index.ts';
import { LIGHTS } from '../src/sim/data/ship.ts';
import { spawnActor } from '../src/sim/systems/hostiles/api.ts';
import { player, STYLES } from '../src/bots/players.ts';
import { playGame } from '../src/bots/play.ts';

const YOU = { by: 'player' } as const;
const sea = (hour: number): SimState => { const s = createState({ ...SCENARIOS['sandbox']!, beats: [], env: { ...SCENARIOS['sandbox']!.env, hour, fog: 0, rain: 0 } }, 3); return s; };
const give = (s: SimState, o: Order): boolean => applyOrder(s, o, YOU).ok;
const run = (s: SimState, seconds: number): void => { for (let i = 0; i < seconds * 10; i++) step(s); };
const good = (s: SimState): number => { const d = s.drones.find((x) => x.type === 'scout')!; return q.landCheck(s, d.id).odds.good; };

describe('lights on the deck', () => {
  test('nobody lands well on a dark deck, and by day the lamps change nothing', () => {
    const s = sea(23), lit = good(s); expect(give(s, { type: 'lights', to: 'dark' })).toBe(true); const dark = good(s); expect(dark).toBeLessThan(lit - 0.3);
    expect(q.landCheck(s, s.drones.find((x) => x.type === 'scout')!.id).factors.some((f) => f.text === 'The strip is dark')).toBe(true); give(s, { type: 'lights', to: 'flood' }); expect(good(s)).toBeCloseTo(lit, 6);
    const day = sea(12), a = good(day); give(day, { type: 'lights', to: 'dark' }); expect(good(day)).toBe(a); expect(q.lightSeen(day)).toBe(1); expect(q.lightTow(day)).toBe(1);
  });
  test('light is seen from further away and lets the handlers work faster', () => {
    const s = sea(23), at = (to: 'dark' | 'landing' | 'flood'): [number, number] => { give(s, { type: 'lights', to }); return [q.lightSeen(s), q.lightTow(s)]; }, d = at('dark'), l = at('landing'), f = at('flood');
    expect(d[0]).toBeLessThan(l[0]); expect(l[0]).toBeLessThan(f[0]); expect(d[1]).toBeLessThan(l[1]); expect(l[1]).toBeLessThan(f[1]); expect(f).toEqual([LIGHTS.flood.seen, LIGHTS.flood.tow]);
  });
  test('a watcher at eight kilometres sees a lit ship and not a dark one', () => {
    const seen = (to: 'dark' | 'flood'): boolean => { const s = sea(23); give(s, { type: 'lights', to }); spawnActor(s, { kind: 'recon', side: 'hostile', x: s.ship.x + 8000, y: s.ship.y, heading: 0, speed: 0 }); run(s, 3); return s.enemy.by !== null; };
    expect(seen('flood')).toBe(true); expect(seen('dark')).toBe(false);
  });
  test('without power the deck is dark whatever was ordered', () => { const s = sea(23), lit = good(s); s.power.available = 0; expect(good(s)).toBeLessThan(lit - 0.3); });
  test('nonsense is refused', () => { const s = sea(23); expect(applyOrder(s, { type: 'lights', to: 'disco' } as unknown as Order, YOU).ok).toBe(false); expect(applyOrder(s, { type: 'lights', to: 'toString' } as unknown as Order, YOU).ok).toBe(false); expect(s.ship.lights).toBe('landing'); });
});

describe('night watch', () => {
  test('the suggested rule switches the lamps on for a landing and off again', () => {
    const def = SCENARIOS['nightWatch']!, s = createState(def, 2), offer = def.beats.find((b) => b.id === 'offer')!.do[0]!['def']; s.enemy.seenAt = null; expect(give(s, { type: 'ruleAdd', def: offer } as Order)).toBe(true); expect(s.ship.lights).toBe('dark');
    let on = false, landed = 0; for (let i = 0; i < 3000 && !(landed && s.ship.lights === 'dark'); i++) { step(s); const d = s.drones.find((x) => x.tail === 'S-03')!; if (d.phase === 'marshal' && !d.cleared) give(s, { type: 'land', drone: d.id }); if (d.phase === 'final') { expect(s.ship.lights).toBe('landing'); on = true; } if (on && d.place.kind !== 'air') landed++; }
    expect(on).toBe(true); expect(landed).toBeGreaterThan(0); expect(s.ship.lights).toBe('dark'); expect(checkInvariants(s)).toEqual([]);
  });
  test('doing nothing loses it', () => { const g = playGame('nightWatch', 1, 'idle'); expect(g.won).toBe(false); expect(g.why.length).toBeGreaterThan(0); expect(g.broken).toEqual([]); });
  for (const seed of [1, 3]) test(`a careful player brings them home, seed ${seed}`, () => { const g = playGame('nightWatch', seed, 'careful'); expect(g.broken).toEqual([]); expect(g.won).toBe(true); });
  test('a deck lit all night costs far more than one lit for landings', () => {
    const go = (lights: 'landings' | 'flood'): number => playGame('nightWatch', 1, 'careful', player({ ...STYLES.careful, lights })).confidence; expect(go('landings')).toBeGreaterThan(go('flood') + 15);
  });
});
