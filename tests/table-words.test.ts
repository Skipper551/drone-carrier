import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../src/game/game.ts';
import { q, SCENARIOS, type Drone, type SimState } from '../src/sim/index.ts';
import { DECK, ISLAND, STRIP } from '../src/sim/data/layout.ts';
import type { Ctx } from '../src/view/table/ctx.ts';
import { actionsFor } from '../src/view/table/actions.ts';
import { placeDrones } from '../src/view/table/draw/drones.ts';
import { Interact } from '../src/view/table/interact.ts';
import { computeLayout, levelViews, toSheet } from '../src/view/table/layout.ts';
import { chargeTimes, droneState, loadText } from '../src/view/ui/describe.ts';
import { plainReason, tallies } from '../src/view/ui/end.ts';
import { buildPatch, zoneLabels } from '../src/view/ui/polar-draw.ts';

/** What the table says in words: it must agree with the rules and never leave the player guessing. */
let game: Game, act: Interact, now = 10;
const s = (): SimState => game.state, named = (tail: string): Drone => s().drones.find((d) => d.tail === tail)!;
function frame(): void { now += 0.05; placeDrones({ game, s: s(), L: act.layout, V: act.V, now, dt: 0.05, alpha: 1, act } as unknown as Ctx, act.placed); act.tick(now); }
function send(kind: 'down' | 'move' | 'up' | 'cancel' | 'leave', x: number, y: number): void { act.pointer({ kind, x, y, button: 0, shift: false, alt: false, ctrl: false, delta: 0, touch: false }); frame(); }
beforeEach(() => { game = new Game(); game.start(SCENARIOS.firstWatch!, 1); game.paused = true; act = new Interact(game); act.layout = computeLayout(1440, 900); act.V = levelViews(act.layout, 'deck'); frame(); });
const deck = (x: number, y: number): { x: number; y: number } => toSheet(act.V[0], x, y);
function dropAt(tail: string, x: number, y: number): string {
  const p = act.placed.get(named(tail).id)![0]!, to = deck(x, y); send('move', p.x, p.y); send('down', p.x, p.y); send('move', p.x + 8, p.y + 6); send('move', to.x, to.y); send('up', to.x, to.y); return game.ui.refusal?.reason.text ?? '';
}

describe('every drop that does nothing says why', () => {
  it('the strip', () => { expect(dropAt('N-07', (STRIP.from.x + STRIP.to.x) / 2, (STRIP.from.y + STRIP.to.y) / 2)).toMatch(/strip has to stay clear/); });
  it('the bridge', () => { expect(dropAt('N-07', (ISLAND.x0 + ISLAND.x1) / 2, (ISLAND.y0 + ISLAND.y1) / 2)).toMatch(/bridge/); });
  it('over the side', () => { const c = DECK.outline.reduce((a, b) => (b[0] - b[1] > a[0] - a[1] ? b : a)); expect(dropAt('N-07', c[0] + 1.5, c[1] - 1.5)).toMatch(/over the side/); });
  it('gives no order for any of them', () => { dropAt('N-07', (STRIP.from.x + STRIP.to.x) / 2, (STRIP.from.y + STRIP.to.y) / 2); expect(s().deck.moves).toHaveLength(0); });
  it('says nothing when it is put back where it was', () => { const d = named('N-07'); expect(dropAt('N-07', d.pose.x + 1, d.pose.y + 1)).toBe(''); });
});

describe('words', () => {
  it('a drone on the strip says what it waits for', () => {
    const d = named('N-07'); d.place = { kind: 'strip' }; d.phase = 'deck' as Drone['phase']; expect(droneState(s(), d)).toMatch(/nowhere to go/); d.phase = 'rollout'; expect(droneState(s(), d)).toBe('Stopping');
  });
  it('a charging card knows who gets the power first', () => {
    game.order({ type: 'power', bus: 'charging', notches: 1 }); const a = named('N-07'), b = named('R-02'); a.battery = b.battery = 0.5; for (const d of [a, b]) game.order({ type: 'charge', drone: d.id, rate: 0 }); game.skip(1); game.order({ type: 'charge', drone: a.id, rate: 1 }); game.skip(1); game.order({ type: 'charge', drone: b.id, rate: 1 }); game.skip(1);
    expect(a.chargeRate).toBeGreaterThan(0); expect(b.chargeRate).toBe(0); expect(chargeTimes(s(), a).slow).toBeCloseTo((1 - a.battery) / a.chargeRate, 5); expect(chargeTimes(s(), b).slow).toBeNull(); expect(chargeTimes(s(), a).fast).toBeNull();
  });
  it('the times on a charging card are the times it takes', () => {
    game.order({ type: 'power', bus: 'charging', notches: 3 });
    const d = named('R-02'); d.battery = 0.6; expect(game.order({ type: 'charge', drone: d.id, rate: 1 }).ok).toBe(true); game.skip(1); const t = chargeTimes(s(), d).slow!; expect(t).toBeGreaterThan(0); expect((1 - d.battery) / d.chargeRate || t).toBeCloseTo(t, 0);
    let n = 0; while (named('R-02').battery < 1 && n < t * 3) { game.skip(1); n++; } expect(Math.abs(n - t)).toBeLessThan(3);
  });
  it('the end counts what happened', () => {
    game.skip(2); expect(s().taskings.length).toBeGreaterThan(0); s().stats.launches = 4; s().stats.landings = 3; s().stats.bolters = 1; s().taskings.forEach((t) => { t.status = 'done'; }); const rows = Object.fromEntries(tallies(s()));
    expect(rows.Launches).toBe('4'); expect(rows['Safe landings']).toBe('3'); expect(rows['Missed the wires']).toBe('1'); expect(rows['Waved off']).toBeUndefined(); expect(rows['Taskings done']).toBe(`${s().taskings.length} of ${s().taskings.length}`);
    expect(plainReason('S-01 lost (-6)')).toBe('S-01 lost. Confidence down 6'); expect(plainReason('Runaway drone. Out of time. (-45)')).toBe('Runaway drone. Out of time. Confidence down 45');
  });
  it('wave off has to be held, and a drone cleared once cannot be cleared again', () => {
    const d = named('N-07'); d.place = { kind: 'air' }; d.phase = 'marshal'; d.cleared = true; const land = actionsFor(s(), { kind: 'drone', id: d.id }).find((a) => a.id === 'land')!; expect(land.orders).toHaveLength(0); expect(land.label).toBe('Cleared to land');
    d.phase = 'final'; expect(actionsFor(s(), { kind: 'drone', id: d.id }).find((a) => a.id === 'waveOff')!.hold).toBe(true);
  });
  it('looking up clears the hover, and it stays clear until the mouse moves', () => { const p = act.placed.get(named('N-07').id)![0]!; send('move', p.x + 1, p.y); send('move', p.x, p.y); for (let i = 0; i < 20; i++) frame(); expect(game.ui.hover).not.toBeNull(); send('cancel', 0, 0); for (let i = 0; i < 40; i++) frame(); expect(game.ui.hover).toBeNull(); expect(act.tip).toBeNull(); });
  it('coming back to the table shows no card until the mouse really moves', () => {
    const p = act.placed.get(named('N-07').id)![0]!, wait = (): void => { for (let i = 0; i < 60; i++) frame(); }; send('move', p.x, p.y); wait(); expect(act.tip).not.toBeNull();
    send('cancel', 0, 0); send('leave', -1, -1); wait(); send('move', p.x, p.y); wait(); expect(act.tip).toBeNull(); send('move', p.x + 11, p.y); wait(); expect(act.tip).not.toBeNull();
  });
  it('no order is taken once the watch is over', () => { s().outcome = { won: false, title: 'x', why: [], score: 0, t: 1 }; expect(act.order({ type: 'helm', heading: 1, speed: 5 }).ok).toBe(false); expect(game.ui.refusal?.reason.text).toBe('The watch is over'); });
});

it('words on the dial sit where they are true', () => {
  vi.stubGlobal('Path2D', class { moveTo(): void {} lineTo(): void {} closePath(): void {} rect(): void {} arc(): void {} addPath(): void {} }); const e = s().env, launch = buildPatch(s(), 'launch', 'interceptor'), land = buildPatch(s(), 'land', 'scout'), labels = zoneLabels(launch, land, e.windFrom); expect(labels.length).toBeGreaterThan(0);
  const both = labels.find((l) => l.lines.length === 2 && !l.quiet); if (both) for (const p of [launch, land]) expect(p.best).not.toBeNull();
  for (const l of labels.filter((x) => x.quiet)) expect(Math.abs(Math.atan2(Math.sin(l.heading - e.windFrom), Math.cos(l.heading - e.windFrom)))).toBeGreaterThan(Math.PI / 2);
  expect(q.launchLimits('interceptor')).toBeTruthy(); vi.unstubAllGlobals();
});
it('the card counts darts that are left, and an interceptor that used some can be reloaded', () => {
  const d = named('N-09'), labels = (): string[] => actionsFor(s(), { kind: 'drone', id: d.id }).map((a) => a.label);
  expect(loadText(d)).toBe('4 air darts'); expect(labels()).not.toContain('Reload 4 air darts'); d.stores.dart = 1; expect(loadText(d)).toBe('1 air dart left'); expect(labels()).toContain('Reload 4 air darts'); d.stores.dart = 0; expect(loadText(d)).toBe('No air darts left');
});
