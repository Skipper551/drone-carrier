import { describe, expect, test } from 'vitest';
import { applyOrder, createState, hashState, SCENARIOS, step, type SimState } from '../src/sim/index.ts';
import { dice, randomDeck, randomOrder } from './deck-fuzz.ts';
import { deck, moveFor, must, on, run } from './deck-kit.ts';

const copy = (s: SimState): SimState => JSON.parse(JSON.stringify(s)) as SimState;
/** The same busy spell on two copies, one of them saved and loaded at the start. */
function together(a: SimState, b: SimState, steps: number, seed: number): void {
  const da = dice(seed), db = dice(seed);
  for (let i = 0; i < steps; i++) {
    if (i % 15 === 0) { const x = applyOrder(a, randomOrder(a, da), { by: 'player' }), y = applyOrder(b, randomOrder(b, db), { by: 'player' }); expect(y).toEqual(x); }
    step(a); step(b); if (i % 50 === 0) expect(hashState(b), `step ${i}`).toBe(hashState(a));
  }
  expect(hashState(b)).toBe(hashState(a));
}
describe('same seed and orders, same world', () => {
  test('every built-in scenario runs the same twice', () => { for (const id of Object.keys(SCENARIOS)) { const a = createState(SCENARIOS[id]!, 9), b = createState(SCENARIOS[id]!, 9); for (let i = 0; i < 400; i++) { step(a); step(b); } expect(hashState(a)).toBe(hashState(b)); } });
  test('a busy deck runs the same twice', () => { for (const seed of [5, 6]) together(randomDeck(seed, 80), randomDeck(seed, 80), 500, seed); });
  test('saving and loading at random moments changes nothing', () => { for (const seed of [11, 12, 13]) { const s = randomDeck(seed, 70), d = dice(seed); for (let i = 0; i < 250 + seed * 7; i++) { if (i % 11 === 0) applyOrder(s, randomOrder(s, d), { by: 'player' }); step(s); } together(s, copy(s), 300, seed + 1); } });
});
describe('save and load in the middle of', () => {
  const at = (what: string, until: (s: SimState) => boolean): void => test(what, () => {
    const s = deck('H8', 'A5', ['C1', 'scout', { spread: true }], 'S1'), d = on(s, 'H8'); must(s, { type: 'move', drone: d.id, to: 'C2' }); must(s, { type: 'move', drone: on(s, 'A5').id, to: 'P1' }); must(s, { type: 'move', drone: on(s, 'C1').id, to: 'H3' });
    run(s, 120, () => until(s)); expect(until(s)).toBe(true); together(s, copy(s), 600, 3);
  });
  at('a tow', (s) => moveFor(s, s.drones[0]!)?.phase === 'towing');
  at('a lift ride', (s) => { const p = s.deck.lifts[0]!.pos; return moveFor(s, s.drones[0]!)?.phase === 'liftRide' && p > 0.3 && p < 0.7; });
  at('coupling and folding', (s) => { const d = s.drones[2]!; return d.fold > 0.2 && d.fold < 0.8; });
});
