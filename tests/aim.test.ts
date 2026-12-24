import { describe, expect, it } from 'vitest';
import { Game } from '../src/game/game.ts';
import { SCENARIOS } from '../src/sim/index.ts';
import { DECK, STRIP } from '../src/sim/data/layout.ts';
import { shipToWorld } from '../src/sim/core/math.ts';
import { clockText } from '../src/view/bridge/stations.ts';
import { ROOM, STEP_EYE } from '../src/view/bridge/plan.ts';
import { aimNow } from '../src/view/app/aim.ts';
import { CameraRig } from '../src/view/app/rig.ts';
import { shipNow } from '../src/view/app/frames.ts';

const DEG = Math.PI / 180;
describe('where the player looks from the bridge', () => {
  it('stays on a trapped drone until the tow robot has it, then drifts back', () => {
    const g = new Game(); g.start(SCENARIOS.sandbox, 4); const s = g.state, ship = shipNow(s, 1, { x: 0, y: 0, heading: 0, roll: 0, pitch: 0, heave: 0, speed: 0, yawRate: 0 }), d = s.drones[0]!, rest = aimNow(g, ship, 1); expect(rest.idle).toBe(true);
    const l = Math.hypot(STRIP.to.x - STRIP.from.x, STRIP.to.y - STRIP.from.y), k = STRIP.stop / l; d.pose.x = d.pose.px = STRIP.from.x + (STRIP.to.x - STRIP.from.x) * k; d.pose.y = d.pose.py = STRIP.from.y + (STRIP.to.y - STRIP.from.y) * k; d.place = { kind: 'strip' };
    d.phase = 'rollout'; const rolling = aimNow(g, ship, 1); d.phase = 'none'; const stopped = aimNow(g, ship, 1); expect(stopped.idle).toBeUndefined(); expect(stopped.yaw).toBeCloseTo(rolling.yaw); expect(stopped.yaw).toBeLessThan(-15 * DEG);
    const rig = new CameraRig(); rig.go('bridge', true); for (let i = 0; i < 120; i++) { rig.aim(stopped, 1 / 60); rig.update(1 / 60, 1440, 900); } expect(rig.look.yaw).toBeCloseTo(stopped.yaw, 2);
    d.place = { kind: 'tow', move: 1 }; const after = aimNow(g, ship, 1); expect(after.idle).toBe(true);
    const step = (sec: number): void => { for (let i = 0; i < sec * 60; i++) { rig.aim(after, 1 / 60); rig.update(1 / 60, 1440, 900); } }; step(1); expect(rig.look.yaw).toBeCloseTo(stopped.yaw, 2); step(8); expect(rig.look.yaw).toBeCloseTo(rest.yaw, 2);
  });

  it('watches an approach through the aft pane, with drone and stern both in the picture', () => {
    const g = new Game(); g.start(SCENARIOS.sandbox, 4); const s = g.state, ship = shipNow(s, 1, { x: 0, y: 0, heading: 0, roll: 0, pitch: 0, heave: 0, speed: 0, yawRate: 0 }), d = s.drones[0]!; d.place = { kind: 'air' }; d.phase = 'final'; d.frame = 'world';
    const l = Math.hypot(STRIP.to.x - STRIP.from.x, STRIP.to.y - STRIP.from.y), ux = (STRIP.to.x - STRIP.from.x) / l, uy = (STRIP.to.y - STRIP.from.y) / l;
    for (const out of [1000, 420, 130]) {
      const a = STRIP.touchdown - out, x = STRIP.from.x + ux * a, y = STRIP.from.y + uy * a, w = shipToWorld(x, y, ship.x, ship.y, ship.heading); d.pose.x = d.pose.px = w.x; d.pose.y = d.pose.py = w.y; d.pose.z = d.pose.pz = DECK.height + out * 0.055;
      const aim = aimNow(g, ship, 1, STEP_EYE); expect(aim.step).toBe(true);
      const half = Math.atan(Math.tan((56 * aim.zoom! * DEG) / 2) * 1.6), seen = (px: number, py: number): number => Math.abs(Math.atan2(px - ROOM.at.x - STEP_EYE.x, -(py - ROOM.at.z - STEP_EYE.z)) - aim.yaw);
      expect(seen(x, y)).toBeLessThan(half * 0.75); expect(seen(STRIP.from.x, STRIP.from.y)).toBeLessThan(half * 0.9);
      // Through glass, not wall: the line of sight must cross the aft pane.
      const k = (ROOM.glass[0]![0] - STEP_EYE.x) / (x - ROOM.at.x - STEP_EYE.x), z = STEP_EYE.z + (y - ROOM.at.z - STEP_EYE.z) * k; expect(z).toBeLessThan(ROOM.glass[0]![1]); expect(z).toBeGreaterThan(ROOM.glass[1]![1]);
    }
  });
  it('keeps ship time in step with the game', () => {
    const g = new Game(); g.start(SCENARIOS.sandbox, 4); const sec = (t: string): number => t.split(':').reduce((n, v) => n * 60 + Number(v), 0), a = sec(clockText(g.state.env.hour)), t = g.state.time; g.skip(90); expect(sec(clockText(g.state.env.hour)) - a).toBeCloseTo(g.state.time - t, -0.5);
  });
});
