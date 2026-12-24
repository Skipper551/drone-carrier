import { describe, expect, it } from 'vitest';
import { Game } from '../src/game/game.ts';
import { SCENARIOS } from '../src/sim/index.ts';
import { STRIP } from '../src/sim/data/layout.ts';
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
});
