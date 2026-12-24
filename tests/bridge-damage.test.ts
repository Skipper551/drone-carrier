import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { along, Crew, RUN_LENGTH, WATCH } from '../src/view/bridge/crew.ts';
import { Loose } from '../src/view/bridge/loose.ts';
import { EYE, ROOM, STEP_EYE, WINDOW_EYE } from '../src/view/bridge/plan.ts';

describe('the bridge in trouble', () => {
  it('keeps the messenger on the walkway, off the platform and out of the consoles', () => {
    for (let d = 0; d <= RUN_LENGTH; d += 0.1) { const p = along(d); expect(Math.hypot(Math.max(0, Math.abs(p.x) - ROOM.platform.x), Math.max(0, ROOM.platform.z0 - p.z)), `platform at ${d}`).toBeGreaterThan(0.24); WATCH.forEach((w, i) => { if (i < WATCH.length - 1) expect(Math.hypot(p.x - w.x, p.z - w.z), `figure ${i} at ${d}`).toBeGreaterThan(0.45); }); expect(p.z).toBeGreaterThan(-1.7); expect(Math.hypot(p.x - EYE.x, p.z - EYE.z)).toBeGreaterThan(1.5); for (const w of Object.values(WINDOW_EYE)) expect(Math.hypot(p.x - w.x, p.z - w.z)).toBeGreaterThan(0.45); }
  });
  it('sends him to the plot when something burns, back when it is over, and never through the player', () => {
    const c = new Crew(); for (let i = 0; i < 80; i++) c.update(i / 10, 0.1, true, EYE); expect(c.errand).toBe(1); for (let i = 0; i < 300; i++) c.update(8 + i / 10, 0.1, false, EYE); expect(c.errand).toBe(0);
    let near = 9; for (let i = 0; i < 100; i++) { c.update(40 + i / 10, 0.1, true, STEP_EYE); const p = along(c.errand * RUN_LENGTH); near = Math.min(near, Math.hypot(p.x - STEP_EYE.x, p.z - STEP_EYE.z)); } expect(near).toBeGreaterThan(0.6); expect(c.errand).toBeLessThan(1); for (let i = 0; i < 40; i++) c.update(50 + i / 10, 0.1, true, EYE); expect(c.errand).toBe(1);
  });
  it('leaves things where they are in ordinary seas, slides them when she leans, and loses the mug at ten degrees to port', () => {
    const l = new Loose(new THREE.MeshBasicMaterial()), at = (i: number): THREE.Vector3 => l.group.children[i]!.position.clone(), start = [0, 1, 2, 3].map(at);
    for (let i = 0; i < 1200; i++) l.update(Math.sin(i / 20) * 0.03, Math.sin(i / 14) * 0.008, 1 / 60, 0); for (const i of [0, 2, 3]) expect(at(i).distanceTo(start[i]!), String(i)).toBeLessThan(0.001);
    for (let i = 0; i < 300; i++) l.update(0.12, 0, 1 / 60, 0); expect(at(2).z).toBeGreaterThan(start[2]!.z + 0.5); expect(at(2).z).toBeLessThanOrEqual(-1.55); expect(at(0).y).toBeCloseTo(start[0]!.y, 5);
    for (let i = 0; i < 120; i++) l.update(-0.175, 0, 1 / 60, 0); expect(at(0).y).toBeLessThan(0.1); expect(at(2).z).toBeLessThan(-2.6);
  });
});
