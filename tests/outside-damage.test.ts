import { describe, expect, it } from 'vitest';
import { CATS, COMPS, STRIP } from '../src/sim/data/layout.ts';
import { applyOrder, compDef, createState, SCENARIOS, step } from '../src/sim/index.ts';
import { strikeShip } from '../src/sim/systems/damage/api.ts';
import { TEAMS } from '../src/sim/data/crew.ts';
import { standAt } from '../src/sim/systems/crew/people.ts';
import { standClear } from '../src/view/outside/crowd.ts';
import { ventOf } from '../src/view/outside/damage.ts';
import { Plume, SMOKE } from '../src/view/outside/plume.ts';
import { shipNow } from '../src/view/app/frames.ts';

const fresh = () => createState(SCENARIOS['sandbox']!, 1);
const strip = (x: number, y: number): { a: number; o: number } => { const dx = STRIP.to.x - STRIP.from.x, dy = STRIP.to.y - STRIP.from.y, l = Math.hypot(dx, dy); return { a: ((x - STRIP.from.x) * dx + (y - STRIP.from.y) * dy) / l, o: (-(x - STRIP.from.x) * dy + (y - STRIP.from.y) * dx) / l }; };

describe('damage seen from outside', () => {
  it('lets smoke out at the side of the ship beside the burning room, or through an open lift well', () => {
    const s = fresh(); for (const c of COMPS) if (c.level > 0) { const v = ventOf(s, c.id); expect(v.x, c.id).toBeGreaterThanOrEqual(c.x0); expect(v.x, c.id).toBeLessThanOrEqual(c.x1); expect(Math.abs(v.y), c.id).toBeGreaterThan(14); expect(v.z).toBeLessThan(0); }
    strikeShip(s, { x: -42, y: -16, level: 2, energy: 1, kind: 'missile', because: null }); expect(ventOf(s, 'PMP')).toMatchObject({ x: -42, out: -1 }); expect(ventOf(s, 'CHG').out).toBe(1);
    s.deck.lifts.find((l) => l.id === 'L2')!.pos = 1; expect(ventOf(s, 'HG2')).toMatchObject({ x: -20, y: 17, out: 0 });
  });
  it('draws nobody waiting on the strip or in front of a catapult', () => {
    for (const t of TEAMS) for (const id of ['FD1', 'FD2', 'FD3']) {
      const p = standAt(id, t.id), [x, y] = standClear(p.x, p.y), q = strip(x, y); expect(q.a < 0 || q.a > 145 || Math.abs(q.o) > STRIP.width / 2 + 3, `${t.callsign} ${id}`).toBe(true);
      for (const c of Object.values(CATS)) expect(x > c.from.x && Math.abs(y - c.from.y) < c.width / 2 + 1, `${t.callsign} ${id}`).toBe(false); expect(compDef(id)).toBeTruthy();
    }
  });
  it('never holds more smoke than it can draw, and all of it clears', () => {
    const p = new Plume(50); for (let i = 0; i < 90; i++) p.add({ what: SMOKE, x: 0, y: 0, z: 0, vx: 0, vy: 3, vz: 0, life: 5, r0: 1, r1: 5, shade: 0.1, a: 1 }); expect(p.count).toBe(50);
    for (let i = 0; i < 51; i++) p.move(0.1, -10, 2); expect(p.count).toBe(0);
  });
  it('shows the ship lying deeper and leaning as she fills', () => {
    const s = fresh(); applyOrder(s, { type: 'crewAuto', on: false }, { by: 'player' }); strikeShip(s, { x: -42, y: -16, level: 2, energy: 2, kind: 'torpedo', because: null }); for (let i = 0; i < 3000 && !s.outcome; i++) step(s);
    const n = shipNow(s, 1, { x: 0, y: 0, heading: 0, speed: 0, yawRate: 0, roll: 0, pitch: 0, heave: 0 }); expect(s.damage.sunk).toBeGreaterThan(0.02); expect(n.heave).toBeLessThan(s.ship.heave); expect(s.ship.list).toBeLessThan(-0.01);
    // The horizon in the windows comes from the roll, so the roll has to carry the list.
    let roll = 0, list = 0; for (let i = 0; i < 1200; i++) { step(s); roll += s.ship.roll / 1200; list += s.ship.list / 1200; } expect(s.outcome).toBeNull(); expect(Math.abs(roll - list)).toBeLessThan(0.006);
  });
});
