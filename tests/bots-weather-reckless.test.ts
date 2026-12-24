import { expect, test } from 'vitest';
import { play, sane, SLOW, won } from './bots-kit.ts';

test('haste rarely wins Bad weather', () => { const gs = play('badWeather', 'reckless'); sane(gs); expect(won(gs)).toBeLessThanOrEqual(3); }, SLOW);
test('doing nothing loses Bad weather', () => { const gs = play('badWeather', 'idle', [1, 2, 3]); sane(gs); expect(won(gs)).toBe(0); }, SLOW);
