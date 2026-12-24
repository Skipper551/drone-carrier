import { expect } from 'vitest';
import { balance } from './bots-kit.ts';

balance('Bad weather can be won and lost with care', 'badWeather', 'careful', (wins) => { expect(wins).toBeGreaterThanOrEqual(2); expect(wins).toBeLessThanOrEqual(9); });
