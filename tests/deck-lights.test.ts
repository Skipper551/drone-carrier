import { describe, expect, it } from 'vitest';
import { DECK, STRIP } from '../src/sim/data/layout.ts';
import { deckLamps, lampsWanted } from '../src/view/outside/decklights.ts';
import { Rain } from '../src/view/outside/rain.ts';
import * as THREE from 'three';

const inside = (x: number, y: number): boolean => { let on = false; const o = DECK.outline; for (let i = 0, j = o.length - 1; i < o.length; j = i++) { const [ax, ay] = o[i]!, [bx, by] = o[j]!; if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) on = !on; } return on; };
describe('lamps on the flight deck', () => {
  it('are all set into the deck', () => { for (const l of deckLamps()) expect(inside(l.x * 0.999, l.y * 0.999), `${l.x.toFixed(1)}, ${l.y.toFixed(1)}`).toBe(true); });
  it('mark both edges of the whole strip', () => {
    const len = Math.hypot(STRIP.to.x - STRIP.from.x, STRIP.to.y - STRIP.from.y), ux = (STRIP.to.x - STRIP.from.x) / len, uy = (STRIP.to.y - STRIP.from.y) / len;
    for (const e of [-1, 1]) for (let a = 6; a < len - 6; a += 4) { const x = STRIP.from.x + ux * a - uy * e * 7, y = STRIP.from.y + uy * a + ux * e * 7; expect(Math.min(...deckLamps().map((l) => Math.hypot(l.x - x, l.y - y))), `${a} m, side ${e}`).toBeLessThan(6); }
  });
  it('are off on a clear day and on at night, in fog and in heavy rain', () => { expect(lampsWanted(1, 0, 0)).toBe(0); expect(lampsWanted(0, 0, 0)).toBe(1); expect(lampsWanted(1, 0, 0.6)).toBeGreaterThan(0.9); expect(lampsWanted(1, 0.9, 0)).toBeGreaterThan(0.5); });
});
describe('falling rain', () => {
  it('is not drawn at all when dry, and stays finite however long it rains', () => { const r = new Rain(true), eye = new THREE.Vector3(20, 9, 22), c = new THREE.Color(); r.update(0, 0.02, eye, -12, 3, c, 0); expect(r.mesh.visible).toBe(false); for (let i = 0; i < 5000; i++) r.update(1, 0.1, eye, -30, 9, c, 1); expect(r.mesh.visible).toBe(true); const o = ((r.mesh.material as THREE.ShaderMaterial).uniforms['uOff']!.value as THREE.Vector3); for (const v of [o.x, o.y, o.z]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(45); } });
});
