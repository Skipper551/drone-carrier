import { beforeEach, expect, it } from 'vitest';
import { Game } from '../src/game/game.ts';
import { createState, q, SCENARIOS, step, type SimState } from '../src/sim/index.ts';
import { byTail } from '../src/sim/systems/director/vocab.ts';
import { after, contactOf, contactState, taskingNow, taskingOf } from '../src/view/table/contacts.ts';
import { Interact } from '../src/view/table/interact.ts';
import { chargeTimes, tipLines } from '../src/view/ui/describe.ts';

let game: Game; const s = (): SimState => game.state, drone = (tail: string) => byTail(s(), tail)!;
beforeEach(() => { game = new Game(); game.start(SCENARIOS.firstWatch!, 1); for (let i = 0; i < 60 && !s().taskings.some((t) => contactOf(s(), t)); i++) game.skip(1); });

it('the card, the tip and the chip tell the same story about one contact', () => {
  const t = s().taskings.find((x) => x.data['key'] === 'look')!, k = contactOf(s(), t)!; expect(taskingOf(s(), k)).toBe(t);
  expect(taskingNow(s(), t)).toContain(k.label); expect(taskingNow(s(), t)).toMatch(/Nobody sent$/); const tip = tipLines(s(), { kind: 'contact', id: k.id }).join(' | '); expect(tip).toContain(q.contactName(k).toLowerCase()); expect(tip).toContain(contactState(s(), k)); expect(tip).toContain(t.title);
  expect(game.order({ type: 'mission', drone: drone('S-03').id, mission: { kind: 'intercept', contact: k.id } }).ok).toBe(true); expect(after(s(), k).map((d) => d.tail)).toEqual(['S-03']); expect(taskingNow(s(), t)).toMatch(/S-03 to launch, there in \d:\d\d$/); expect(q.secondsToReach(s(), drone('S-03'), k)!).toBeGreaterThan(10);
  t.deadline = s().time + 30; expect(taskingNow(s(), t)).toMatch(/too late$/);
});
it('an old track says how old it is and not how sure we were', () => { const k = s().contacts[0]!; k.seenAt = s().time - 45; expect(contactState(s(), k)).toBe('last seen 0:45 ago'); });
it('dropping a drone on a tasking it cannot do says why before the drop', () => {
  const act = new Interact(game), t = s().taskings.find((x) => x.data['key'] === 'look')!; t.kind = 'rescue'; const chip = (act as unknown as { droneChip(d: unknown, t: unknown, g: unknown): { tone: string; text: string } }).droneChip(drone('S-03'), { kind: 'tasking', id: t.id }, {}); expect(chip.tone).toBe('no'); expect(chip.text).toMatch(/heavy lifter/);
});
it('charging times allow for a damaged charger room', () => { const d = drone('S-05') ?? s().drones.find((x) => x.battery < 0.9)!; d.battery = 0.3; s().power.got.charging = 5; const was = chargeTimes(s(), d).slow!; s().comps.find((c) => c.id === 'CHG')!.health = 0.5; expect(chargeTimes(s(), d).slow!).toBeGreaterThan(was * 1.5); });
it('the coach comes back to the charging lesson with a word on where it left off', () => {
  const st = createState(SCENARIOS.firstWatch!, 1), list = SCENARIOS.firstWatch!.coach!, d = byTail(st, 'S-01'); st.scenario.vars['coachStep'] = list.findIndex((c) => c.id === 'fast'); expect(list.findIndex((c) => c.id === 'again')).toBe(list.findIndex((c) => c.id === 'fast') + 1); expect(d === null || d.tail === 'S-01').toBe(true);
  for (let i = 0; i < 6000 && !st.taskings.some((t) => t.data['key'] === 'survey'); i++) { st.scenario.vars['coachStep'] = list.findIndex((c) => c.id === 'fast'); step(st); }
  const t = st.taskings.find((x) => x.data['key'] === 'survey')!; expect(t).toBeTruthy(); t.status = 'done'; for (let i = 0; i < 10; i++) step(st); expect(list[Number(st.scenario.vars['coachStep'])]!.id).toBe('again');
});
