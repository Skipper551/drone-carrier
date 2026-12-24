import * as THREE from 'three';
import { CATS, STRIP } from '../../sim/data/layout.ts';
import type { SimState, Team, TeamKind } from '../../sim/types.ts';
import { clamp, ease, lerp, lerpAngle, poseNow, type PoseNow } from '../app/frames.ts';
import { deckHand, WALK_GLSL } from '../models/people.ts';
import { surfaceMaterial } from '../models/surface.ts';

/** Vest colours, faded: yellow deck, red-brown repair, brown engineers, white medics, blue operations. */
const VEST: Record<TeamKind, THREE.Color> = { deck: new THREE.Color(0xa8862f), repair: new THREE.Color(0x8c3324), engineering: new THREE.Color(0x5e4430), medical: new THREE.Color(0xb4b8b2), operations: new THREE.Color(0x3a5570) };
const MAX = 72, HOSES = 4, SEG = 10, SL = Math.hypot(STRIP.to.x - STRIP.from.x, STRIP.to.y - STRIP.from.y), UX = (STRIP.to.x - STRIP.from.x) / SL, UY = (STRIP.to.y - STRIP.from.y) / SL;
interface Person { x: number; y: number; h: number; v: number; seen: number }
export interface Nozzle { x: number; y: number; tx: number; ty: number; fire: number }

/**
 * Where somebody waits. A team's place in the simulation is one point in a large room, and on the open
 * deck that point can lie on the strip or in front of a catapult, where nobody in their right mind stands.
 */
export function standClear(x: number, y: number): [number, number] {
  const a = (x - STRIP.from.x) * UX + (y - STRIP.from.y) * UY, o = -(x - STRIP.from.x) * UY + (y - STRIP.from.y) * UX, keep = STRIP.width / 2 + 5.5;
  if (a > -5 && a < SL + 6 && Math.abs(o) < keep) return [STRIP.from.x + UX * a - UY * keep, STRIP.from.y + UY * a + UX * keep];
  // Between the two catapults, behind the holdback: the place of the launch officer.
  if (x > CATS.C1.from.x - 14 && Math.abs(y - (CATS.C1.from.y + CATS.C2.from.y) / 2) < 14) return [CATS.C1.from.x + 7, (CATS.C1.from.y + CATS.C2.from.y) / 2]; return [x, y];
}

/** Everybody on the flight deck, and the hoses they drag. Two draw calls. */
export class Crowd {
  readonly group = new THREE.Group(); readonly nozzles: Nozzle[] = []; private mesh: THREE.InstancedMesh; private who: THREE.InstancedBufferAttribute; private act: THREE.InstancedBufferAttribute; private u = { uT: { value: 0 } }; private hose: THREE.Mesh; private line: THREE.BufferAttribute;
  private folk = new Map<number, Person>(); private tick = 0; private p: PoseNow = { x: 0, y: 0, z: 0, h: 0 }; private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private v = new THREE.Vector3(); private one = new THREE.Vector3(1, 1, 1);
  readonly material = surfaceMaterial({ wear: 0.3, scale: 0.9, uniforms: this.u, vertexHead: WALK_GLSL, normalBody: 'vec3 hn = objectNormal; handMove(position, hn); objectNormal = hn;', vertexBody: 'vec3 hd = normal; transformed = handMove(transformed, hd); if (aMat.w > 0.5 && aMat.w < 1.5) vColor.rgb = aWho.rgb;' });
  constructor() {
    const g = deckHand(); this.who = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); this.act = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2); g.setAttribute('aWho', this.who); g.setAttribute('aDo', this.act);
    this.mesh = new THREE.InstancedMesh(g, this.material, MAX); this.mesh.castShadow = true; this.mesh.frustumCulled = false; this.mesh.name = 'deck crew'; this.group.add(this.mesh);
    const h = new THREE.BufferGeometry(), idx: number[] = []; this.line = new THREE.BufferAttribute(new Float32Array(HOSES * (SEG + 1) * 6), 3); for (let k = 0; k < HOSES; k++) for (let i = 0; i < SEG; i++) { const a = (k * (SEG + 1) + i) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } h.setAttribute('position', this.line); h.setIndex(idx);
    this.hose = new THREE.Mesh(h, new THREE.MeshBasicMaterial({ color: 0x6b6147, side: THREE.DoubleSide })); this.hose.frustumCulled = false; this.hose.name = 'hoses'; this.group.add(this.hose);
  }

  /** Where person `i` of `n` belongs: behind the leader on the move, at the hose by a fire, loosely about when waiting. */
  private place(s: Readonly<SimState>, t: Team, i: number, a: number): { x: number; y: number; h: number | null; arms: number } {
    const p = poseNow(t.pose, a, this.p), k = t.task;
    if (!t.route.length && k.kind === 'firefight' && k.comp === t.comp) {
      const c = s.comps.find((x) => x.id === t.comp)!; if (c.fire > 0) {
        // Two at the nozzle, the rest carry hose. They close in as it dies.
        let dx = p.x - c.seat.x, dy = p.y - c.seat.y; const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d; const r = 6.5 + 7 * c.fire + (i < 2 ? 0 : 1.6 * (i - 0.6)), o = i < 2 ? (i - 0.5) * 0.9 : Math.sin(i * 2.3) * 0.7; if (i === 0) this.nozzles.push({ x: c.seat.x + dx * (r - 0.7), y: c.seat.y + dy * (r - 0.7), tx: c.seat.x, ty: c.seat.y, fire: c.fire });
        return { x: c.seat.x + dx * r - dy * o, y: c.seat.y + dy * r + dx * o, h: Math.atan2(-dy, -dx), arms: i < 4 ? 1 : 0.5 };
      }
    }
    if (t.route.length || Math.hypot(t.pose.x - t.pose.px, t.pose.y - t.pose.py) > 0.01) return { x: p.x - Math.floor(i / 2) * 1.2 - (i % 2) * 0.4, y: p.y + (i % 2 ? 0.55 : -0.55), h: null, arms: 0 };
    if (k.kind === 'treat' || k.kind === 'patch' || k.kind === 'fix' || k.kind === 'clear' || k.kind === 'service') return { x: p.x + Math.cos(i * 1.9) * (1.1 + (i % 3) * 0.5), y: p.y + Math.sin(i * 1.9) * (1.1 + (i % 3) * 0.5), h: i * 1.9 + Math.PI, arms: 0.45 };
    const [x, y] = standClear(p.x, p.y), w = Math.sin(s.time * 0.05 + t.id * 3 + i * 1.7) * 0.6; return { x: x + (i % 3) * 2.6 - 2.6 + w, y: y + Math.floor(i / 3) * 2.2 - 1.1 + Math.cos(i * 2.1) * 0.5, h: i * 1.3 + t.id, arms: 0 };
  }

  update(s: Readonly<SimState>, a: number, dt: number, wet: number): void {
    this.tick++; this.nozzles.length = 0; let n = 0; this.u.uT.value = (this.u.uT.value + dt) % 1000; this.material.u.uWet.value = wet;
    const near = s.drones.filter((d) => d.frame === 'ship' && d.level === 0);
    for (const t of s.teams) {
      if (!t.comp.startsWith('FD')) continue; let i = 0;
      for (const m of t.members) {
        if (m.state === 'dead' || (m.state === 'hurt' && m.care !== 'team') || n >= MAX) continue; const g = this.place(s, t, i, a), key = t.id * 16 + i; i++;
        // Step out of the way of a drone under tow.
        for (const d of near) { const dx = g.x - d.pose.x, dy = g.y - d.pose.y, r = Math.hypot(dx, dy), keep = 6.2; if (r < keep && r > 0.01) { g.x += (dx / r) * (keep - r); g.y += (dy / r) * (keep - r); } }
        let q = this.folk.get(key); if (!q || Math.hypot(q.x - g.x, q.y - g.y) > 25) { q = { x: g.x, y: g.y, h: g.h ?? 0, v: 0, seen: 0 }; this.folk.set(key, q); } q.seen = this.tick;
        if (dt > 0) { const dx = g.x - q.x, dy = g.y - q.y, far = Math.hypot(dx, dy), pace = Math.min(far, clamp(far * 1.8, 0, 4.2) * dt), k = far > 1e-4 ? pace / far : 0; q.x += dx * k; q.y += dy * k; const v = far * 1.8 > 0.35 ? Math.min(far * 1.8, 4.2) : 0; q.v += (v - q.v) * ease(dt, 0.2); if (q.v > 0.4) q.h = lerpAngle(q.h, Math.atan2(dy, dx), ease(dt, 0.15)); else if (g.h !== null) q.h = lerpAngle(q.h, g.h, ease(dt, 0.4)); }
        // The hurt sit where they fell until the medics come.
        const down = m.state === 'hurt'; this.m.compose(this.v.set(q.x, down ? -0.5 : 0, q.y), this.q.setFromEuler(this.e.set(0, -q.h, down ? 0.35 : 0)), this.one); this.mesh.setMatrixAt(n, this.m); const c = VEST[t.kind]; this.who.setXYZW(n, c.r, c.g, c.b, key * 1.7); this.act.setXY(n, clamp(q.v / 2.2, 0, 1), q.v > 1 ? 0 : g.arms); n++;
      }
    }
    for (const [k, q] of this.folk) if (q.seen !== this.tick) this.folk.delete(k);
    this.mesh.count = n; this.mesh.visible = n > 0; if (n) { this.mesh.instanceMatrix.needsUpdate = true; this.who.needsUpdate = true; this.act.needsUpdate = true; } this.hoses();
  }
  /** Canvas hose from the hydrant on the nearest deck edge, lying in a lazy curve. */
  private hoses(): void {
    const k = Math.min(HOSES, this.nozzles.length); this.hose.visible = k > 0; if (!k) return; this.hose.geometry.setDrawRange(0, k * SEG * 6);
    for (let j = 0; j < k; j++) { const z = this.nozzles[j]!, ey = z.y > 0 ? 26 : -25, back = Math.atan2(z.y - z.ty, z.x - z.tx); for (let i = 0; i <= SEG; i++) { const t = i / SEG, bx = z.x + Math.cos(back) * 9, by = z.y + Math.sin(back) * 9, u = 1 - t, x = u * u * z.x + 2 * u * t * bx + t * t * (bx + 6) + Math.sin(t * 9 + j) * 0.8 * t * u * 4, y = u * u * z.y + 2 * u * t * by + t * t * ey, lift = lerp(1.05, 0.06, clamp(t * 4, 0, 1)), o = (j * (SEG + 1) + i) * 2; this.line.setXYZ(o, x - 0.07, lift, y - 0.05); this.line.setXYZ(o + 1, x + 0.07, lift, y + 0.05); } } this.line.needsUpdate = true;
  }
}
