import { expect, test } from 'vitest';
import { play, sane, won } from './bots-kit.ts';

test('doing nothing loses Saturation', () => { const gs = play('saturation', 'idle', [1, 2, 3]); sane(gs); expect(won(gs)).toBe(0); });
const rules: ReturnType<typeof play> = [];
for (const seeds of [[1, 2], [3, 4]]) test(`good standing rules alone hold for a while, seeds ${seeds.join(' and ')}`, () => { const gs = play('saturation', 'rules', seeds); sane(gs); rules.push(...gs); for (const g of gs) expect(g.sorties['interceptor']).toBeGreaterThan(3); });
test('and they rarely win it', () => { expect(rules.length).toBe(4); expect(won(rules)).toBeLessThanOrEqual(1); });
