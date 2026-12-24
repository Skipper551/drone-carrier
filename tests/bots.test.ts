import { describe, expect, test } from 'vitest';
import { lookAt } from '../src/bots/picture.ts';
import { playGame, type GameResult } from '../src/bots/play.ts';
import { createState, SCENARIOS, step } from '../src/sim/index.ts';
import { play, sane, SEEDS, SLOW, won } from './bots-kit.ts';

test('bots see the picture and not the truth', () => {
  const s = createState(SCENARIOS['badWeather']!, 3); for (let i = 0; i < 100; i++) step(s); const before = JSON.stringify(s), v = lookAt(s, null);
  expect(s.actors.length).toBeGreaterThan(0); expect(v.actors).toEqual([]); expect(v.contactTruth).toEqual({}); expect(v.scenario.vars).toEqual({}); expect(v.taskings.every((k) => k.target === null)).toBe(true); expect(v.contacts.length).toBe(s.contacts.length); expect(JSON.stringify(s)).toBe(before);
});
test('the same game twice', () => { expect(playGame('firstWatch', 4, 'careful')).toEqual(playGame('firstWatch', 4, 'careful')); });

describe('First watch', () => {
  test('doing nothing loses', () => { const gs = play('firstWatch', 'idle', [1, 2, 3]); sane(gs); expect(won(gs)).toBe(0); });
  test('care wins, haste costs airframes', () => { const c = play('firstWatch', 'careful', SEEDS.slice(0, 5)), r = play('firstWatch', 'reckless', SEEDS.slice(0, 5)); sane(c); sane(r); expect(won(c)).toBeGreaterThanOrEqual(4); const lost = (gs: GameResult[]): number => gs.reduce((a, g) => a + g.lost, 0); expect(lost(r)).toBeGreaterThan(lost(c)); }, SLOW);
});
