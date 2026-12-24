import { expect, test } from 'vitest';
import { play, sane, SEEDS, SLOW, won } from './bots-kit.ts';

test('Bad weather can be won and lost with care', () => { const gs = play('badWeather', 'careful'); sane(gs); expect(won(gs)).toBeGreaterThanOrEqual(1); expect(won(gs)).toBeLessThan(SEEDS.length); }, SLOW);
