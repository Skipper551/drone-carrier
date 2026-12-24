import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from '../src/game/game.ts';
import { findDrone, q, SCENARIOS, type Drone, type SimState } from '../src/sim/index.ts';
import { BUSY, dress } from '../src/view/table/demo.ts';
import type { Ctx } from '../src/view/table/ctx.ts';
import { placeDrones } from '../src/view/table/draw/drones.ts';
import { Interact } from '../src/view/table/interact.ts';
import { computeLayout, levelViews, toSheet } from '../src/view/table/layout.ts';
import { SPOTS, LIFTS } from '../src/sim/data/layout.ts';
import { margin, windAt } from '../src/view/ui/craft.ts';
import { bestForBoth } from '../src/view/ui/polar-draw.ts';
import { findCrises } from '../src/view/ui/crises.ts';

/** The hand on the table, without a browser: real game, real layout, pointer events in sheet pixels. */
let game: Game, act: Interact, now = 10;
const s = (): SimState => game.state, named = (tail: string): Drone => s().drones.find((d) => d.tail === tail)!;
function frame(dt = 0.05): void { now += dt; const c = { game, s: s(), L: act.layout, V: act.V, now, dt, alpha: 1, act } as unknown as Ctx; placeDrones(c, act.placed); act.tick(now); }
function send(kind: 'down' | 'move' | 'up', x: number, y: number, button = 0): void { act.pointer({ kind, x, y, button, shift: false, alt: false, ctrl: false, delta: 0, touch: false }); frame(); }
const at = (id: string): { x: number; y: number } => { const sp = SPOTS.find((x) => x.id === id)!; return toSheet(act.V[sp.kind === 'lift' ? 0 : sp.level], sp.x, sp.y); };
const on = (tail: string): { x: number; y: number } => { const p = act.placed.get(named(tail).id)![0]!; return { x: p.x, y: p.y }; };
function drag(from: { x: number; y: number }, to: { x: number; y: number }, drop = true): void { send('move', from.x, from.y); send('down', from.x, from.y); send('move', from.x + 8, from.y + 6); send('move', to.x, to.y); if (drop) send('up', to.x, to.y); }

function start(busy: boolean): void { game = new Game(); game.start(busy ? BUSY : SCENARIOS.firstWatch!, 1); if (busy) dress(game); game.paused = true; act = new Interact(game); act.layout = computeLayout(1440, 900); act.V = levelViews(act.layout, 'deck'); frame(); }

describe('dragging airframes', () => {
  beforeEach(() => { start(false); });

  it('takes a drone from the hangar to a catapult', () => {
    drag(on('N-09'), at('C2'), false);
    expect(act.drag?.preview?.ok).toBe(true); expect(act.drag?.preview?.via).not.toBeNull(); expect(act.drag?.chip?.text).toMatch(/\d:\d\d/); expect(s().deck.moves).toHaveLength(0);
    const c2 = at('C2'); send('up', c2.x, c2.y); expect(s().deck.moves.map((m) => [m.drone, m.to])).toEqual([[named('N-09').id, 'C2']]);
  });
  it('gives no order when dropped on nothing, or cancelled', () => {
    drag(on('N-07'), { x: 1435, y: 640 }); expect(s().deck.moves).toHaveLength(0);
    drag(on('N-07'), at('C2'), false); expect(act.cancelDrag()).toBe(true); const c2 = at('C2'); send('up', c2.x, c2.y); expect(s().deck.moves).toHaveLength(0);
  });
  it('names who is in the way before the drop', () => { const n07 = named('N-07'); drag(on('N-09'), at('S1'), false); expect(act.drag?.chip?.text).toContain('N-07'); expect(act.drag?.chip?.refs.some((r) => r.kind === 'drone' && r.id === n07.id)).toBe(true); });
  it('can be undone while paused', () => { drag(on('N-07'), at('C2')); expect(s().deck.moves).toHaveLength(1); game.undo(); expect(s().deck.moves).toHaveLength(0); });
  it('a click selects and does not move anything', () => { const p = on('N-07'); send('move', p.x, p.y); send('down', p.x, p.y); send('up', p.x + 1, p.y); expect(game.ui.selection).toEqual([{ kind: 'drone', id: named('N-07').id }]); expect(s().deck.moves).toHaveLength(0); });
});

describe('refusals', () => {
  beforeEach(() => { start(true); });
  it('a heavy lifter is told which lift takes it', () => {
    const small = (Object.keys(LIFTS) as (keyof typeof LIFTS)[]).find((l) => !LIFTS[l].big)!, g = LIFTS[small], v = act.V[1], p = toSheet(v, g.x, g.y); drag(on('L-01'), p, false);
    expect(act.drag?.chip?.tone).toBe('no'); expect(act.drag?.chip?.text).toMatch(/too small for L-01\. Use lift/); send('up', p.x, p.y); expect(s().deck.moves.filter((m) => m.drone === named('L-01').id)).toHaveLength(0); expect(game.ui.refusal?.reason.text).toMatch(/too small/);
  });
  it('sorts what is being lost by time left', () => { const c = findCrises(s()); expect(c.length).toBeGreaterThan(1); for (let i = 1; i < c.length; i++) expect(c[i]!.weight).toBeGreaterThanOrEqual(c[i - 1]!.weight); });
});

describe('the wind dial agrees with the rules', () => {
  beforeEach(() => { start(false); });
  it('inside the patch means inside every limit, all the way round', () => {
    const L = q.launchLimits('scout');
    for (let i = 0; i < 72; i++) for (const speed of [2, 6, 10, 15]) { const h = (i / 72) * Math.PI * 2, w = windAt(s(), h, speed), m = margin(s(), 'launch', 'scout', w, h, speed); if (m > 0) { expect(w.cat.head).toBeGreaterThan(L.head); expect(Math.abs(w.cat.cross)).toBeLessThan(L.cross); } }
  });
  it('the suggested course really allows both jobs', () => {
    const b = bestForBoth(s(), 'interceptor', 'scout'); expect(b).not.toBeNull(); const w = windAt(s(), b!.heading, b!.speed); expect(margin(s(), 'launch', 'interceptor', w, b!.heading, b!.speed)).toBeGreaterThan(0); expect(margin(s(), 'land', 'scout', w, b!.heading, b!.speed)).toBeGreaterThan(0);
  });
});
void findDrone;
