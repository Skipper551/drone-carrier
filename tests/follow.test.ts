import { describe, expect, it } from 'vitest';
import { applyOrder, createState, SCENARIOS, step, type Order, type SimState } from '../src/sim/index.ts';
import { DECK, ISLAND } from '../src/sim/data/layout.ts';
import { Follow, matters, MAX_TURN, whereIs, type Subject } from '../src/view/app/follow.ts';
import { shipNow, type ShipNow } from '../src/view/app/frames.ts';

const now = (): ShipNow => ({ x: 0, y: 0, heading: 0, roll: 0, pitch: 0, heave: 0, speed: 0, yawRate: 0 }), GLASS = { x: 24.1, y: 25, z: 19.75, yaw: 1, pitch: -0.2, fov: 60 }, FPS = 60;
const run = (s: SimState, sec: number): void => { for (let i = 0; i < sec * 10; i++) step(s); };
const say = (s: SimState, o: Order): void => { applyOrder(s, o, { by: 'player' }); };
/** Play on at sixty frames a second with the camera running, and look at every frame. */
function film(s: SimState, F: Follow, sec: number, each: (t: number, ship: ShipNow) => void, before?: (t: number) => void): void {
  const ship = now(); for (let i = 0; i < sec * FPS; i++) { const t = i / FPS; before?.(t); if (i % 6 === 0) step(s); shipNow(s, ((i % 6) + 1) / 6, ship); F.update(s, ship, ((i % 6) + 1) / 6, 1 / FPS); each(t, ship); }
}
const upwind = (): SimState => { const s = createState(SCENARIOS.sandbox!, 1); run(s, 30); say(s, { type: 'helm', heading: s.env.windFrom, speed: 9.2 }); run(s, 60); return s; };

describe('the camera that follows the action', () => {
  it('goes from a launch to a landing without a cut, a jerk or a fast turn, and never through the island', () => {
    const s = upwind(), F = new Follow(); say(s, { type: 'mission', drone: 5, mission: { kind: 'patrol', x: s.ship.x + 2500, y: s.ship.y + 1500, r: 600 } }); say(s, { type: 'launch', drone: 5 }); F.start(GLASS, null, s);
    let px = F.pos.x, py = F.pos.y, pz = F.pos.z, yaw = F.yaw, v = 0, turn = 0, jolt = 0, inside = 0, called = false; const seen = new Set<string>(), d = s.drones.find((x) => x.id === 5)!;
    film(s, F, 230, () => {
      const P = F.pos, sp = Math.hypot(P.x - px, P.y - py, P.z - pz) * FPS, w = Math.abs(F.yaw - yaw) * FPS; jolt = Math.max(jolt, Math.abs(sp - v) * FPS); v = sp; turn = Math.max(turn, w); px = P.x; py = P.y; pz = P.z; yaw = F.yaw; seen.add(d.phase === 'none' ? '' : F.subject!.kind + (F.subject!.id === 5 ? d.phase : ''));
      if (P.x > ISLAND.x0 && P.x < ISLAND.x1 && P.z > ISLAND.y0 + 0.4 && P.y > DECK.height && Math.hypot(P.x - GLASS.x, P.y - GLASS.y, P.z - GLASS.z) > 2.5) inside++;
    }, (t) => { if (t > 90 && d.phase === 'station') say(s, { type: 'recall', drone: 5 }); if (d.phase === 'marshal' && !called) { called = true; } if (d.phase === 'marshal' && Math.round(t * FPS) % 60 === 0) say(s, { type: 'land', drone: 5, force: true }); });
    expect(turn).toBeLessThan(MAX_TURN * 1.05); expect(jolt).toBeLessThan(75); expect(inside).toBe(0);
    for (const k of ['flightlaunch', 'flightfinal', 'flightrollout', 'ship']) expect([...seen]).toContain(k);
  });
  it('keeps a drone on final and in the wires inside the picture', () => {
    const s = upwind(), F = new Follow(), d = s.drones.find((x) => x.id === 5)!; say(s, { type: 'mission', drone: 5, mission: { kind: 'patrol', x: s.ship.x + 2500, y: s.ship.y + 1500, r: 600 } }); say(s, { type: 'launch', drone: 5 }); run(s, 90); say(s, { type: 'recall', drone: 5 });
    for (let i = 0; i < 3000 && d.phase !== 'final'; i++) { if (d.phase === 'marshal' && i % 10 === 0) say(s, { type: 'land', drone: 5, force: true }); step(s); } expect(d.phase).toBe('final');
    F.start(GLASS, { kind: 'drone', id: 5 }, s); let worst = 0, frames = 0;
    film(s, F, 34, (t, ship) => { if (t < 6 || (d.phase !== 'final' && d.phase !== 'rollout')) return; const at = whereIs(d, ship, 1), P = F.pos, yaw = Math.atan2(at[0] - P.x, -(at[2] - P.z)), half = Math.atan(Math.tan((F.fov * Math.PI) / 360) * 1.6); worst = Math.max(worst, Math.abs(((yaw - F.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI) / half); frames++; });
    expect(frames).toBeGreaterThan(600); expect(worst).toBeLessThan(0.85);
  });
  it('puts a landing before a launch, a launch before a tow, and always has the ship to fall back on', () => {
    const s = createState(SCENARIOS.sandbox!, 1); expect(matters(s)[0]!.subject).toEqual({ kind: 'ship', id: 0 }); const [a, b, c] = s.drones.filter((d) => d.level === 0); c!.place = { kind: 'tow', move: 1 }; expect(matters(s)[0]!.subject).toEqual({ kind: 'tow', id: c!.id });
    a!.phase = 'launch'; expect(matters(s)[0]!.subject.id).toBe(a!.id); b!.phase = 'final'; expect(matters(s).slice(0, 3).map((m) => m.subject.id)).toEqual([b!.id, a!.id, c!.id]); expect(matters(s).at(-1)!.subject.kind).toBe('ship');
  });
  it('moves on when asked again, and comes round to the first', () => {
    const s = createState(SCENARIOS.sandbox!, 1), F = new Follow(), [a, b] = s.drones.filter((d) => d.level === 0); a!.phase = 'final'; b!.phase = 'launch'; F.start(GLASS, null, s); const ids: Subject['id'][] = [F.subject!.id]; for (let i = 0; i < 3; i++) { F.next(s); ids.push(F.subject!.id); } expect(ids).toEqual([a!.id, b!.id, 0, a!.id]);
  });
  it('does not know where a drone without a link is', () => {
    const s = createState(SCENARIOS.sandbox!, 1), F = new Follow(), d = s.drones[0]!; d.frame = 'world'; d.place = { kind: 'air' }; d.phase = 'station'; d.link = 'lost'; F.start(GLASS, { kind: 'drone', id: d.id }, s); const ship = shipNow(s, 1, now()); F.update(s, ship, 1, 0.1); const y = F.yaw; expect(F.label).toContain('no link');
    const G = new Follow(); d.pose.x += 4000; d.pose.px += 4000; G.start(GLASS, { kind: 'drone', id: d.id }, s); G.update(s, ship, 1, 0.1); expect(G.yaw).toBeCloseTo(y, 9);
  });
});
