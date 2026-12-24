import { expect, test } from 'vitest';
import { balance, play, sane, won } from './bots-kit.ts';

balance('haste rarely wins Bad weather', 'badWeather', 'reckless', (wins) => { expect(wins).toBeLessThanOrEqual(4); });
test('doing nothing loses Bad weather', () => { const gs = play('badWeather', 'idle', [1, 2, 3]); sane(gs); expect(won(gs)).toBe(0); });
// The loss was judged first once, and this way to win could not happen.
test('one lifter for the trawler and one for the sick passenger is a way to win', () => { const gs = play('badWeather', 'practised-fourteen', [5, 6]); sane(gs); expect(gs.some((g) => g.title === 'Eight and the passenger' && g.won)).toBe(true); });
