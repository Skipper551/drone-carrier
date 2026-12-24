import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { ActorKind } from '../src/sim/types.ts';
import { airframeGeometry, DRONE_TYPES } from '../src/view/models/airframes.ts';
import { HULL, LAMPS, vesselGeometry } from '../src/view/models/vessels.ts';

describe('what can be seen from the window', () => {
  it('gives every rotor blade the axle it turns about, inside the airframe it belongs to', () => {
    let rotors = 0; for (const t of DRONE_TYPES) {
      const g = airframeGeometry(t), p = g.getAttribute('position'), m = g.getAttribute('aMat'), u = g.getAttribute('uv'); for (let i = 0; i < p.count; i++) { const tag = m.getW(i); if (tag !== 7 && tag !== 8) continue; rotors++;
        const off = tag === 7 ? Math.hypot(p.getY(i) - u.getX(i), p.getZ(i) - u.getY(i)) : Math.hypot(p.getX(i) - u.getX(i), p.getZ(i) - u.getY(i)); expect(off).toBeLessThan(3.4); if (tag === 7) expect(u.getX(i) - off).toBeGreaterThan(0.2); }
    } expect(rotors).toBeGreaterThan(200);
  });
  it('hangs the lamps of other ships on the ship and not in the air beside her', () => {
    for (const [kind, L] of Object.entries(LAMPS)) { const g = vesselGeometry(kind as ActorKind); g.computeBoundingBox(); const b = g.boundingBox!.clone().expandByVector(new THREE.Vector3(1, 1.2, 1)), v = new THREE.Vector3(); for (const [x, y] of L.mast) expect(b.containsPoint(v.set(x, y, 0))).toBe(true); expect(b.containsPoint(v.set(...L.side))).toBe(true); expect(b.containsPoint(v.set(L.stern[0], L.stern[1], 0))).toBe(true); const H = HULL[kind as ActorKind]!; expect(b.max.x).toBeGreaterThan(H[0]); expect(b.max.x).toBeLessThan(H[0] + 4); }
  });
});
