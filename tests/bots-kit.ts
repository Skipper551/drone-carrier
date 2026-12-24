import { expect, test } from 'vitest';
import { playGame, type GameResult } from '../src/bots/play.ts';

/**
 * The balance in small. Ten seeds each, always the same ones, so these numbers only move when the game
 * does. The bands are wide: they catch a scenario that has become free or hopeless, not a shift of a few
 * percent. One file per slow bot, so that they run side by side. For real numbers run `npx tsx scripts/bots.ts 200`.
 */
export const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
export const play = (scenario: string, bot: string, seeds = SEEDS): GameResult[] => seeds.map((seed) => playGame(scenario, seed, bot));
export const won = (gs: GameResult[]): number => gs.filter((g) => g.won).length;
export const sane = (gs: GameResult[]): void => { for (const g of gs) { expect(g.broken, `${g.scenario} ${g.bot} seed ${g.seed}`).toEqual([]); expect(g.title).not.toBe('Never ended'); if (!g.won) expect(g.why.length, 'a loss is explained').toBeGreaterThan(0); } };
/** All ten seeds, played over several short tests so that each stays inside the time limit, then judged together. */
export function balance(title: string, scenario: string, bot: string, judge: (wins: number) => void): void {
  const all: GameResult[] = [];
  for (const some of [SEEDS.slice(0, 4), SEEDS.slice(4, 7), SEEDS.slice(7)]) test(`${scenario}, ${bot}, seeds ${some[0]} to ${some.at(-1)}`, () => { const gs = play(scenario, bot, some); sane(gs); all.push(...gs); });
  test(title, () => { expect(all.length).toBe(SEEDS.length); judge(won(all)); });
}
