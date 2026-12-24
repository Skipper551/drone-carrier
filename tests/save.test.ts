import { beforeEach, expect, test } from 'vitest';
import { Game } from '../src/game/game.ts';
import { Autosave, savedWatch, saveWatch } from '../src/game/save.ts';
import { checkInvariants, SCENARIOS, step } from '../src/sim/index.ts';

const kept = new Map<string, string>();
beforeEach(() => { kept.clear(); (globalThis as Record<string, unknown>)['localStorage'] = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } }; });
const playing = (id = 'saturation'): Game => { const g = new Game(); g.start(SCENARIOS[id]!, 7); g.skip(150); return g; };

test('a watch that was saved goes on exactly as it would have', () => {
  const g = playing(); expect(savedWatch()).toBeNull(); expect(saveWatch(g)).toBe(true); const s = savedWatch()!, b = new Game(); expect(s.scenario).toBe('saturation'); b.resume(SCENARIOS[s.scenario]!, s.state);
  for (let i = 0; i < 1500; i++) { step(g.state); step(b.state); } expect(checkInvariants(b.state)).toEqual([]); expect(JSON.stringify(b.state)).toBe(JSON.stringify(g.state));
});
test('a finished watch, the practice deck and saves of another version are not offered', () => {
  const g = playing(); saveWatch(g); kept.set('dc.save', kept.get('dc.save')!.replace(/"build":"[^"]*"/, '"build":"older"')); expect(savedWatch()).toBeNull();
  saveWatch(g); expect(savedWatch()).not.toBeNull(); g.state.outcome = { won: false, title: 'x', why: [], score: 0, t: 1 }; saveWatch(g); expect(savedWatch()).toBeNull();
  expect(saveWatch(playing('sandbox'))).toBe(false); kept.set('dc.save', '{broken'); expect(savedWatch()).toBeNull();
});
test('it saves by itself every fifteen seconds, not while paused', () => {
  const g = playing(), a = new Autosave(g); a.tick(100); expect(kept.size).toBe(0); a.tick(110); expect(kept.size).toBe(0); g.paused = true; a.tick(120); expect(kept.size).toBe(0); g.paused = false; a.tick(120); expect(kept.size).toBe(1); console.log(`a save is ${(kept.get('dc.save')!.length / 1024).toFixed(0)} KB`);
});
