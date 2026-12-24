import { expect } from 'vitest';
import { balance } from './bots-kit.ts';

balance('Saturation can be won and lost with care', 'saturation', 'careful', (wins) => { expect(wins).toBeGreaterThanOrEqual(1); expect(wins).toBeLessThanOrEqual(8); });
