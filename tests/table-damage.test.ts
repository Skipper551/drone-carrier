import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from '../src/game/game.ts';
import { compDef, q, SCENARIOS, type SimState } from '../src/sim/index.ts';
import { COMPS } from '../src/sim/data/layout.ts';
import { strikeShip } from '../src/sim/systems/damage/api.ts';
import { actionsFor } from '../src/view/table/actions.ts';
import type { Ctx } from '../src/view/table/ctx.ts';
import { bestTeam, doorEffect, openDoors, watch } from '../src/view/table/damage.ts';
import { placeDrones } from '../src/view/table/draw/drones.ts';
import { roomLines } from '../src/view/table/draw/comps.ts';
import { Interact } from '../src/view/table/interact.ts';
import { computeLayout, levelViews, toSheet } from '../src/view/table/layout.ts';
import { findCrises } from '../src/view/ui/crises.ts';
import { teamDoing, tipLines } from '../src/view/ui/describe.ts';

/** Fire, water and people on the table: what it says must be what the ship does. */
let game: Game, act: Interact, now = 10;
const s = (): SimState => game.state, team = (name: string) => s().teams.find((t) => t.callsign === name)!, room = (id: string) => s().comps.find((c) => c.id === id)!;
function frame(n = 1): void { for (let i = 0; i < n; i++) { now += 0.05; placeDrones({ game, s: s(), L: act.layout, V: act.V, now, dt: 0.05, alpha: 1, act } as unknown as Ctx, act.placed); act.tick(now); } }
function send(kind: 'down' | 'move' | 'up', x: number, y: number): void { act.pointer({ kind, x, y, button: 0, shift: false, alt: false, ctrl: false, delta: 0, touch: false }); frame(); }
function hit(id: string, energy = 1.2): void { const d = compDef(id); strikeShip(s(), { x: (d.x0 + d.x1) / 2 + 3, y: (d.y0 + d.y1) / 2, level: d.level, energy, kind: 'missile', because: null }); }
const middle = (id: string): { x: number; y: number } => { const d = COMPS.find((c) => c.id === id)!; return toSheet(act.V[d.level], (d.x0 + d.x1) / 2, (d.y0 + d.y1) / 2); };
beforeEach(() => { game = new Game(); game.start(SCENARIOS.sandbox!, 1); game.order({ type: 'crewAuto', on: false }); game.skip(1); act = new Interact(game); act.layout = computeLayout(1440, 900); game.ui.layer = 'comps'; act.V = levelViews(act.layout, 'comps'); frame(); });

describe('doors', () => {
  it('say who is behind them before they are sealed, and then have to be held', () => {
    for (const id of ['ENP-PMP', 'PMP-RCT']) game.order({ type: 'door', door: id, state: 'sealed' }); const seal = actionsFor(s(), { kind: 'door', id: 'PMP-MGA' }).find((a) => a.id === 'sealed')!, n = q.peopleIn(s(), 'PMP');
    expect(n).toBeGreaterThan(0); expect(seal.hold).toBe(true); expect(seal.note).toMatch(/no other way out/); expect(seal.note).toContain('Engineers 2'); expect(s().doors.find((d) => d.id === 'PMP-MGA')!.state).toBe('open');
  });
  it('need no hold when nobody is cut off', () => { const a = actionsFor(s(), { kind: 'door', id: 'QTR-MGF' }).find((x) => x.id === 'sealed')!; expect(a.hold).toBeFalsy(); expect(a.off).toBeUndefined(); });
  it('promise only what the forecast says', () => {
    hit('CHG', 1.4); game.skip(5); const w = watch(s()); expect(w.catches.size).toBeGreaterThan(0);
    for (const id of openDoors(s(), 'CHG')) { const text = doorEffect(s(), id, 'sealed'), then = q.forecast(s(), 480, { doors: { [id]: 'sealed' } }); if (text.startsWith('Keeps the fire out of')) expect(then.spreads.length).toBeLessThan(w.f.spreads.length + 1); expect(then.spreads.length <= w.f.spreads.length || text !== '').toBe(true); }
  });
  it('a click on a door opens what can be done with it', () => { const p = toSheet(act.V[2], 44, 0); send('move', p.x, p.y); send('down', p.x, p.y); send('up', p.x, p.y); expect(act.menu?.ref).toEqual({ kind: 'door', id: 'QTR-MGF' }); });
});

describe('crisis cards', () => {
  it('offer the nearest trained team, and say so once it runs', () => {
    hit('CHG'); game.skip(2); const card = findCrises(s()).find((c) => c.key === 'fireCHG')!; expect(card.what).toMatch(/Nobody is on it/); expect(card.acts[0]!.id).toBe('firefight'); expect(card.acts.length).toBeLessThanOrEqual(2);
    expect(act.orders(card.acts[0]!.orders)).toBe(true); expect(findCrises(s()).find((c) => c.key === 'fireCHG')!.what).toMatch(/on the way/);
  });
  it('put the worst first', () => { hit('CHG'); hit('FD3'); s().magazines[1]!.danger = 0.7; room('MGA').fire = 0.6; room('MGA').heat = 0.9; game.skip(1); const c = findCrises(s()); expect(c[0]!.key).toBe('magMGA'); expect(c[0]!.left).not.toBeNull(); for (let i = 1; i < c.length; i++) expect(c[i]!.weight).toBeGreaterThanOrEqual(c[i - 1]!.weight); });
  it('tell when a magazine must be flooded, and flooding it works in time', () => {
    s().magazines[1]!.danger = 0.5; room('MGA').fire = 0.5; room('MGA').heat = 0.8; game.skip(1); const c = findCrises(s()).find((x) => x.key === 'magMGA')!; expect(c.what).toMatch(/Flood it (within \d+:\d\d|now)/); expect(c.acts[0]!.id).toBe('flood'); act.orders(c.acts[0]!.orders);
    expect(findCrises(s()).find((x) => x.key === 'magMGA')!.place).toMatch(/flooding/); game.skip(30); expect(s().outcome).toBeNull(); expect(s().magazines[1]!.flooding).toBe(1);
  });
  it('let the shut in out again', () => {
    for (const id of ['ENP-PMP', 'PMP-RCT', 'PMP-MGA']) game.order({ type: 'door', door: id, state: 'sealed' }); game.skip(1); const c = findCrises(s()).find((x) => x.kind === 'people')!; expect(c.place).toContain('Engineers 2'); expect(c.left).toBeGreaterThan(0); expect(teamDoing(s(), team('Engineers 2'))).toMatch(/air for/); act.orders(c.acts[0]!.orders); game.skip(1); expect(team('Engineers 2').trapped).toBe(false);
  });
});

describe('sending a team', () => {
  const pull = (name: string, to: string): void => { frame(20); const a = act.teamAt(team(name).id)!, b = middle(to); send('move', a.x, a.y); send('down', a.x, a.y); send('move', a.x + 9, a.y + 5); send('move', b.x, b.y); };
  it('shows the way and the time, then goes', () => {
    hit('CHG'); game.skip(1); frame(); pull('Repair 2', 'CHG'); expect(act.drag?.crew?.ok).toBe(true); expect(act.drag?.crew?.rooms.length).toBeGreaterThan(0); expect(act.drag?.chip?.text).toMatch(/Fight the fire in charger room, there in \d+:\d\d/);
    const b = middle('CHG'); send('up', b.x, b.y); expect(team('Repair 2').task).toEqual({ kind: 'firefight', comp: 'CHG' });
  });
  it('names the sealed door when there is no way', () => { hit('MGF'); for (const id of ['QTR-MGF', 'MGF-STR']) game.order({ type: 'door', door: id, state: 'sealed' }); game.skip(1); frame(); pull('Repair 2', 'MGF'); expect(act.drag?.chip?.tone).toBe('no'); expect(act.drag?.chip?.text).toMatch(/sealed/); });
  it('never offers somebody shut in or already busy with damage', () => { hit('CHG'); game.skip(1); for (let i = 0; i < 12; i++) { const t = bestTeam(s(), { kind: 'firefight', comp: 'CHG' }); if (!t) break; const was = s().teams.find((x) => x.id === t.id)!; expect(was.trapped).toBe(false); expect(['firefight', 'patch', 'treat']).not.toContain(was.task.kind); expect(game.order({ type: 'team', team: t.id, task: { kind: 'firefight', comp: 'CHG' } }).ok).toBe(true); } });
});

it('a sound ship has nothing to say, a burning room says fire first', () => {
  const w = watch(s()); for (const c of s().comps) expect(roomLines(w, c)).toHaveLength(0); expect(findCrises(s())).toHaveLength(0); hit('CHG'); game.skip(1); expect(roomLines(watch(s()), room('CHG'))[0]!.t).toMatch(/^FIRE \d+%$/); expect(tipLines(s(), { kind: 'comp', id: 'CHG' })[1]).toMatch(/Fire \d+%/);
});
