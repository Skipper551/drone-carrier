import { expect, test } from 'vitest';
import { play, sane, SLOW, won } from './bots-kit.ts';

test('haste rarely wins Bad weather', () => { const gs = play('badWeather', 'reckless'); sane(gs); expect(won(gs)).toBeLessThanOrEqual(3); }, SLOW);
test('doing nothing loses Bad weather', () => { const gs = play('badWeather', 'idle', [1, 2, 3]); sane(gs); expect(won(gs)).toBe(0); }, SLOW);
// The loss was judged first once, and this way to win could not happen.
test('one lifter for the trawler and one for the sick passenger is a way to win', () => { const gs = play('badWeather', 'practised-fourteen', [5, 6]); sane(gs); expect(gs.some((g) => g.title === 'Eight and the passenger' && g.won)).toBe(true); }, SLOW);
