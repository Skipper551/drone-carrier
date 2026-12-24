import { describe, expect, test } from 'vitest';
import { applyOrder, makeDrone, step } from '../src/sim/index.ts';
import { claimStrip, clearFromStrip, reserveRecovery } from '../src/sim/systems/deck/api.ts';
import { dice, fuzz, randomDeck, TOO_LONG } from './deck-fuzz.ts';
import { putOnStrip, run, spotOf } from './deck-kit.ts';

/** Long runs: `bash scripts/deck-fuzz.sh`. DECK_FUZZ is the number of decks, DECK_FUZZ_FROM the first seed. */
const LONG = Number(process.env.DECK_FUZZ ?? 0), FIRST = Number(process.env.DECK_FUZZ_FROM ?? 1000), T = LONG ? 3600_000 : 60_000;

describe('random decks and random orders', () => {
  test('nothing impossible happens, granted tows finish, waiting ones know why', { timeout: T }, () => {
    const bad: string[] = []; let moves = 0, finished = 0, slowest = 0;
    for (let i = 0; i < (LONG || 10); i++) { const r = fuzz(FIRST + i, { fill: 25 + (i % 6) * 15, pure: true, busy: 60 }); bad.push(...r.problems, ...r.stuck); moves += r.moves; finished += r.finished; slowest = Math.max(slowest, r.slowest); if (bad.length > 5) break; }
    expect(bad.join('\n')).toBe(''); expect(finished).toBeGreaterThan(moves * 0.1); expect(slowest).toBeLessThan(TOO_LONG);
  });
  test('a landed airframe always gets off the strip while there is a spot for it', { timeout: T }, () => {
    for (let i = 0; i < (LONG || 25); i++) {
      const s = randomDeck(3000 + i, 40 + (i % 5) * 14), d = dice(i), x = s.drones.find((y) => y.type !== 'lifter'); if (!x) continue;
      putOnStrip(s, x.id); claimStrip(s, 'land', x.id); const r = reserveRecovery(s, x); if ('code' in r) continue;
      clearFromStrip(s, x); void d; const t = run(s, 120, () => s.deck.strip.claim === null); expect(t, `seed ${3000 + i}, to ${x.recoverTo}`).toBeLessThan(60);
      run(s, 240, () => x.place.kind === 'spot'); expect(x.place.kind, `seed ${3000 + i} ${spotOf(x)}`).toBe('spot');
    }
  });
});

test('the deck is quick enough: 30 airframes, 6 of them waiting', () => {
  let best = Infinity, waiting = 0;
  for (let round = 0; round < 3; round++) {
    const s = randomDeck(42, 100); while (s.drones.length < 30) s.drones.push(makeDrone(s.nextId++, { type: 'relay', num: 90, air: { x: 4000, y: 0, phase: 'station' } }));
    const wait = (): number => s.deck.moves.filter((m) => m.phase === 'waiting').length, d = dice(7 + round); let t = 0, n = 0;
    for (let i = 0; i < 1500; i++) {
      for (let k = 0; k < 4 && wait() < 6; k++) { const a = s.drones[d(30)]!, b = s.drones[d(28)]!; if (a.place.kind === 'spot' && b.place.kind === 'spot' && !s.deck.moves.some((m) => m.drone === a.id) && a !== b) startQuietly(s, a.id, b.place.spot); }
      waiting = Math.max(waiting, wait()); const t0 = performance.now(); step(s); t += performance.now() - t0; n++;
    }
    best = Math.min(best, t / n);
  }
  console.log(`deck step ${best.toFixed(3)} ms with 30 airframes and ${waiting} waiting (goal 0.25)`);
  expect(waiting).toBeGreaterThanOrEqual(6); expect(best).toBeLessThan(1);
});
function startQuietly(s: ReturnType<typeof randomDeck>, drone: number, to: string): void { applyOrder(s, { type: 'move', drone, to }, { by: 'player' }); }
