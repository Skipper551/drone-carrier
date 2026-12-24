import { describe, expect, it } from 'vitest';
import { SCORE, lineup, notesFor, whine } from '../src/view/audio/score.ts';
import { deafFor, groanEvery, loudness } from '../src/view/audio/damage.ts';
import { createState, SCENARIOS, step } from '../src/sim/index.ts';
import { strikeShip } from '../src/sim/systems/damage/api.ts';
import type { EventKind } from '../src/sim/types.ts';

describe('launch and landing sounds', () => {
  it('climbs with the charge and falls silent before the shot', () => {
    const hz = [0.2, 1, 2, 3, 3.6].map((t) => whine(t, 4)); for (let i = 1; i < hz.length; i++) { expect(hz[i]!.hz).toBeGreaterThan(hz[i - 1]!.hz); expect(hz[i]!.gain).toBeGreaterThan(0); }
    expect(whine(0, 4).gain).toBe(0); expect(whine(3.75, 4).gain).toBe(0); expect(whine(4, 4).gain).toBe(0); expect(hz[0]!.hz).toBeGreaterThanOrEqual(180); expect(hz[4]!.hz).toBeLessThanOrEqual(620);
  });
  it('brings the lineup tones together on the centreline, from either side', () => {
    expect(lineup(0)).toBe(1); expect(lineup(3)).toBeCloseTo(lineup(-3)); expect(lineup(2)).toBeLessThan(lineup(6)); expect(lineup(500)).toBeCloseTo(4 / 3);
  });
  it('keeps only the thump, the bark and the twang of a launch and landing when time runs fast', () => {
    const kinds: EventKind[] = ['catTension', 'catFire', 'catEnd', 'touch', 'wire', 'stopped', 'fold', 'couple', 'liftStop'];
    for (const speed of [2, 4]) expect(kinds.flatMap((k) => notesFor(k, speed).map((n) => n.voice))).toEqual(['thump', 'bark', 'twang']);
    expect(kinds.every((k) => notesFor(k, 1).length > 0)).toBe(true);
  });
  it('leaves silence before a crash is heard', () => { expect(SCORE.crash![0]!.after).toBeGreaterThanOrEqual(0.15); });
});

describe('sounds of damage', () => {
  it('leaves the bells to the alarm, so nothing can ring that the player cannot silence', () => { expect(Object.values(SCORE).flat().some((n) => n.voice === 'alarm' || n.voice === 'trill')).toBe(false); });
  it('muffles a blast under the deck', () => { expect(notesFor('explosion', 1, true).map((n) => n.voice)).toEqual(['below']); expect(notesFor('explosion', 1).map((n) => n.voice)).toEqual(['blast']); expect(notesFor('touch', 1, true)).toEqual(SCORE.touch); });
  it('groans only when she leans or is going over, and more the worse it gets', () => { expect(groanEvery(0.8, 0)).toBeNull(); expect(groanEvery(-6, 0)!).toBeLessThan(groanEvery(3, 0)!); expect(groanEvery(6, 0.1)!).toBeLessThan(groanEvery(6, 0)!); });
  it('takes the ears for a big blow and not for a small one', () => { expect(deafFor(0.3)).toBe(0); expect(deafFor(1)).toBeGreaterThan(1.2); expect(deafFor(9)).toBeLessThan(3); });
  it('hears fire, water and pumps only when they are there', () => {
    const s = createState(SCENARIOS['sandbox']!, 1); expect(loudness(s)).toEqual({ deckFire: 0, belowFire: 0, water: 0, pumps: 0 });
    strikeShip(s, { x: -20, y: 4, level: 0, energy: 1, kind: 'missile', because: null }); step(s); expect(loudness(s).deckFire).toBeGreaterThan(0.1); strikeShip(s, { x: -42, y: -16, level: 2, energy: 1.5, kind: 'torpedo', because: null }); for (let i = 0; i < 100; i++) step(s); expect(loudness(s).water).toBeGreaterThan(0.1); expect(loudness(s).pumps).toBeGreaterThan(0);
  });
});
