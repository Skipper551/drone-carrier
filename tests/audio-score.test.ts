import { describe, expect, it } from 'vitest';
import { SCORE, lineup, notesFor, whine } from '../src/view/audio/score.ts';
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
