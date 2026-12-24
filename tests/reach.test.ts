import { expect, test } from 'vitest';
import { applyOrder, createState, q, SCENARIOS, step, type Drone, type SimState } from '../src/sim/index.ts';
import { chase } from '../src/sim/systems/flight/reach.ts';
import { Hold } from '../src/view/ui/hold.ts';
import type { Crisis } from '../src/view/ui/crises.ts';

const by = { by: 'player' } as const;
/** First watch at the moment the runaway shows up on the plot, on a course that is good for launching. */
function runaway(seed: number): { s: SimState; contact: number; tasking: number } {
  const s = createState(SCENARIOS['firstWatch']!, seed); applyOrder(s, { type: 'helm', heading: 35 * (Math.PI / 180) }, by);
  for (let i = 0; i < 6000; i++) { step(s); const k = s.taskings.find((t) => t.data['key'] === 'survey'); if (k && s.contacts.some((c) => c.id === k.data['contact'])) return { s, contact: Number(k.data['contact']), tasking: k.id }; }
  throw new Error('no runaway');
}
test('the chase ends where it should', () => {
  expect(chase(1000, 0, 0, 0, 100, 0)).toBeCloseTo(10, 6); expect(chase(1000, 0, -100, 0, 100, 0)).toBeCloseTo(5, 6); expect(chase(1000, 0, 50, 0, 100, 0)).toBeCloseTo(20, 6);
  expect(chase(1000, 0, 0, 0, 100, 500)).toBeCloseTo(5, 6); expect(chase(300, 0, 0, 0, 100, 500)).toBe(0); expect(chase(1000, 0, 150, 0, 100, 0)).toBeNull();
});
test('the estimate for an interceptor comes true, from the deck and from the hangar', () => {
  for (const tail of ['N-07', 'N-09']) for (const seed of [1, 5]) {
    const { s, contact, tasking } = runaway(seed), d = s.drones.find((x) => x.tail === tail)!, start = s.time, guess = q.secondsToReach(s, d, s.contacts.find((c) => c.id === contact)!)!; expect(applyOrder(s, { type: 'sortie', drone: d.id, tasking }, by).ok).toBe(true); let shot = 0;
    for (let i = 0; i < 3000 && !shot; i++) { step(s); const p = d.place; if (p.kind === 'spot' && (p.spot === 'C1' || p.spot === 'C2') && d.phase === 'none') applyOrder(s, { type: 'launch', drone: d.id, force: true }, by); if ((d.stores['dart'] ?? 0) < 4) shot = s.time - start; }
    expect(shot, `${tail}, seed ${seed}`).toBeGreaterThan(0); expect(Math.abs(shot - guess), `${tail}, seed ${seed}: said ${guess.toFixed(0)}, was ${shot.toFixed(0)}`).toBeLessThan(20);
  }
});
test('the tip names the interceptor that gets there first, and keeps to it', () => {
  const { s, contact } = runaway(1), armed = s.drones.filter((d) => d.type === 'interceptor' && d.armed), c = s.contacts.find((x) => x.id === contact)!, first = [...armed].sort((a: Drone, b: Drone) => q.secondsToReach(s, a, c)! - q.secondsToReach(s, b, c)!)[0]!; for (let i = 0; i < 5; i++) step(s);
  expect(s.scenario.coach?.line).toBe(`Drag ${first.tail} onto the runaway drone.`); expect(s.scenario.coach?.anchor).toEqual({ kind: 'drone', id: first.id }); for (let i = 0; i < 200; i++) { step(s); expect(s.scenario.coach?.anchor).toEqual({ kind: 'drone', id: first.id }); }
});
test('emergency cards hold still while the pointer is on them', () => {
  const act = (id: string) => ({ id, label: id, orders: [] }), card = (key: string, acts: string[] = []): Crisis => ({ key, kind: 'fire', place: key, what: '', left: 60, ref: { kind: 'comp', id: 'CHG' }, acts: acts.map(act), weight: 1 }), hold = new Hold(), keys = (xs: Crisis[]): string[] => xs.map((c) => c.key);
  expect(keys(hold.apply([card('a', ['flood', 'doors']), card('b')]))).toEqual(['a', 'b']); hold.held = true;
  const now = hold.apply([card('c'), card('b'), card('a', ['doors'])]); expect(keys(now)).toEqual(['a', 'b', 'c']); expect(now[0]!.acts.map((x) => [x.id, x.off ?? ''])).toEqual([['flood', 'done'], ['doors', '']]);
  const over = hold.apply([card('c')]); expect(keys(over)).toEqual(['a', 'b', 'c']); expect(over[0]!.what).toBe('Over.'); expect(over[0]!.acts.every((x) => x.off === 'done')).toBe(true); hold.held = false; expect(keys(hold.apply([card('c')]))).toEqual(['c']);
});
