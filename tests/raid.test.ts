import { describe, expect, test } from 'vitest';
import { applyOrder, createState, q, SCENARIOS, step } from '../src/sim/index.ts';
import { STARTER_RULES } from '../src/sim/data/rules.ts';
import type { SimState } from '../src/sim/index.ts';
import { findCrises } from '../src/view/ui/crises.ts';

const until = (s: SimState, seconds: number, stop: () => boolean = () => false): void => { const end = s.time + seconds; while (s.time < end && !stop()) step(s); };
const watch = (seed = 1): SimState => createState(SCENARIOS['saturation']!, seed);

describe('a raid', () => {
  test('shows up as one card for each direction, with the fighter that gets there first, and the card goes quiet once somebody is sent', () => {
    const s = watch(); until(s, 200, () => q.inbound(s).length >= 2); const card = findCrises(s).find((c) => c.key.startsWith('raid'))!;
    expect(card.place).toMatch(/^\d hostile drones from the north-east$/); expect(card.what).toBe('Nobody is after them.'); const send = card.acts[0]!; expect(send.label).toMatch(/^Send N-/);
    for (const o of send.orders) expect(applyOrder(s, o, { by: 'player' }).ok).toBe(true);
    const tail = send.label.slice(5), after = findCrises(s).find((c) => c.key.startsWith('raid'))!; expect(after.what.startsWith(`${tail} is on it.`)).toBe(true); expect(after.acts[0]?.label).not.toBe(send.label);
  });
  test('a runaway drone with a call of its own is not shown a second time as a raid', () => {
    const s = createState(SCENARIOS['firstWatch']!, 1); until(s, 600, () => s.taskings.some((k) => k.kind === 'intercept' && k.status === 'active' && !!k.data['contact'])); until(s, 20); expect(q.inbound(s).length + s.taskings.length).toBeGreaterThan(1); expect(findCrises(s).filter((c) => c.key.startsWith('raid'))).toEqual([]);
  });
  test('something marked friendly or neutral by hand is no raid', () => {
    const s = watch(); until(s, 200, () => q.inbound(s).length > 0); const c = q.inbound(s)[0]!.c; c.playerId = 'neutral'; expect(q.inbound(s).some((x) => x.c.id === c.id)).toBe(false);
  });
  test('every hit costs the fleet some confidence, once, and the end counts them together', () => {
    const s = watch(2); until(s, 330); const hits = Object.keys(s.stats).filter((k) => k.startsWith('struck:')).reduce((n, k) => n + s.stats[k]!, 0); expect(hits).toBeGreaterThan(0);
    const cost = s.confidenceLog.filter((x) => x.text.startsWith('the ship was hit')).reduce((n, x) => n + x.delta, 0); expect(cost).toBe(-5 * hits); until(s, 900, () => !!s.outcome); expect(s.outcome!.won).toBe(false); expect(s.outcome!.why.join(' ')).toMatch(/The ship was hit \d+ times/);
  });
  test('catapult 1 is beyond repair for this watch', () => { const s = watch(3); until(s, 400); expect(s.deck.cats.find((c) => c.id === 'C1')!.health).toBe(0); });
  test('the rule that meets hostile drones sends one fighter to each and leaves the airliner alone', () => {
    const s = watch(), r = STARTER_RULES.find((x) => x.name === 'Meet hostile drones')!; expect(applyOrder(s, { type: 'ruleAdd', def: { ...r, enabled: true } }, { by: 'player' }).ok).toBe(true); let most = 0;
    until(s, 240, () => { const on = s.drones.filter((d) => d.mission?.kind === 'intercept').map((d) => (d.mission as { contact: number }).contact); most = Math.max(most, on.length); expect(new Set(on).size).toBe(on.length); for (const id of on) { const c = q.contactById(s, id); if (c) expect(c.playerId ?? c.guess).toBe('hostile'); } return false; });
    expect(most).toBeGreaterThan(0); expect(s.stats['droneShots'] ?? 0).toBeGreaterThan(0);
  });
});
