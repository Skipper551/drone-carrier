import { BULKHEADS, ISLAND, LIFTS } from '../src/sim/data/layout.ts';
import { spotDef } from '../src/sim/core/state.ts';
import { expect, test } from 'vitest';
import { checkInvariants, type SimState } from '../src/sim/index.ts';
import { deck, moveFor, must, on, run } from './deck-kit.ts';

const breaks = (change: (s: SimState) => void, what: RegExp, ...spots: string[]): void => {
  const s = deck(...(spots.length ? spots : ['A4', 'A5', 'H4', 'H5'])); run(s, 1); change(s); const bad = checkInvariants(s); expect(bad.join('\n')).toMatch(what);
};
test('a sane deck is clean', () => { const s = deck('A1', 'A2', 'C1', 'H5', ['HV1', 'lifter'], ['C2', 'scout', { spread: true }]); expect(checkInvariants(s)).toEqual([]); run(s, 5); });
test('overlapping airframes', () => breaks((s) => { on(s, 'A5').pose.x = spotDef('A4').x + 4.6; }, /overlaps/));
test('two on one spot, and one nowhere near its spot', () => { breaks((s) => { on(s, 'A5').place = { kind: 'spot', spot: 'A4' }; }, /are both on A4/); breaks((s) => { on(s, 'A5').pose.y -= 5; }, /stands 5\.0 m off/); });
test('a spot that does not exist', () => breaks((s) => { on(s, 'A5').place = { kind: 'spot', spot: 'Z9' }; }, /does not exist/));
test('over the side, in the island, in a shaft', () => {
  breaks((s) => { const d = on(s, 'A5'); d.place = { kind: 'loose' }; d.pose.y = 27; }, /hangs outside the deck/); breaks((s) => { const d = on(s, 'A5'); d.place = { kind: 'loose' }; d.pose.x = (ISLAND.x0 + ISLAND.x1) / 2; }, /in the island/);
  breaks((s) => { const d = on(s, 'A5'); d.place = { kind: 'loose' }; Object.assign(d.pose, { x: LIFTS.L2.x, y: LIFTS.L2.y }); s.deck.lifts[1]!.pos = 0.5; }, /open shaft of Lift 2/);
});
test('standing in a shut bulkhead', () => breaks((s) => { const d = on(s, 'H4'); d.place = { kind: 'loose' }; d.pose.x = BULKHEADS[0]!.x; s.doors.find((x) => x.id === 'HG1-HG2')!.state = 'sealed'; }, /shut aft hangar door/));
test('move and place disagreeing', () => { breaks((s) => { on(s, 'A5').place = { kind: 'tow', move: 999 }; }, /not its own/); breaks((s) => { must(s, { type: 'move', drone: on(s, 'A5').id, to: 'A1' }); moveFor(s, on(s, 'A5'))!.phase = 'towing'; }, /being towed but its place/); });
test('claims by nobody', () => { breaks((s) => { s.deck.lifts[0]!.claim = 77; }, /not running/); breaks((s) => { s.deck.strip.claim = { by: 'tow', id: 77 }; }, /strip is claimed/); });
test('power out of thin air', () => { breaks((s) => { s.power.got.charging = -1; }, /charging bus gets -1/); breaks((s) => { s.power.got.charging = 40; }, /Buses get/); });
test('numbers that do not survive a save', () => {
  breaks((s) => { s.ship.speed = NaN; }, /state\.ship\.speed is NaN/); breaks((s) => { s.env.gust = Infinity; }, /gust is Infinity/); breaks((s) => { (s.stats as Record<string, unknown>).x = undefined; }, /undefined/);
});
