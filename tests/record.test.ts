import { beforeEach, expect, test } from 'vitest';
import { records, remember } from '../src/game/record.ts';

const kept = new Map<string, string>();
beforeEach(() => { kept.clear(); (globalThis as Record<string, unknown>)['localStorage'] = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } }; });

test('the best watch stays, a win is never forgotten', () => {
  expect(remember('a', false, 300, 100)).toBeNull(); expect(remember('a', true, 200, 90)?.best).toBe(300); expect(records()['a']).toEqual({ won: true, best: 300, t: 100 });
  remember('a', false, 900, 400); expect(records()['a']).toEqual({ won: true, best: 900, t: 400 }); remember('a', false, 10, 5); expect(records()['a']!.best).toBe(900); expect(records()['b']).toBeUndefined();
});
test('a browser that refuses to store anything, or holds nonsense, breaks nothing', () => {
  kept.set('dc.watches', '{nonsense'); expect(records()).toEqual({}); (globalThis as Record<string, unknown>)['localStorage'] = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } }; expect(records()).toEqual({}); expect(remember('a', true, 1, 1)).toBeNull();
});
