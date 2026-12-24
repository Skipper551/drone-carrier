import * as THREE from 'three';
import { clamp } from '../app/frames.ts';
import { Mesher } from '../models/mesher.ts';
import { ROOM, TABLE } from './plan.ts';
import { mug, PAINT } from './room.ts';

const G = 9.81, RIM = TABLE.y + 0.0125, FAR = -(TABLE.d / 2 + TABLE.rim / 2), ears = new Set<(strength: number, x: number) => void>();
/** Called when something falls or slides into a wall. `x` in room axes. */
export function onClatter(f: (strength: number, x: number) => void): void { ears.add(f); }
const clatter = (k: number, x: number): void => { for (const f of ears) f(k, x); };

/** Something that is not bolted down. It holds on by friction until she leans or pitches too far. */
interface Thing { mesh: THREE.Mesh; grip: number; drag: number; x: number; z: number; vx: number; vz: number; box: [number, number, number, number]; rolls: boolean }
const push = (v: number, a: number, grip: number, drag: number, dt: number): number => { if (v === 0 && Math.abs(a) <= grip) return 0; const dir = Math.sign(v || a), next = v + (a - dir * Math.min(grip, Math.abs(v) / dt + Math.max(0, Math.abs(a)))) * dt; return v !== 0 && Math.sign(next) !== Math.sign(v) && Math.abs(a) <= grip ? 0 : next * (1 - Math.min(1, drag * dt)); };

/** The mug, a pencil, a clipboard and a helmet on the pit floor, and two battery lanterns on their hooks. */
export class Loose {
  readonly group = new THREE.Group(); private things: Thing[] = []; private lamps: THREE.Mesh[] = []; private fall: { t: number; vy: number; y: number } | null = null; private down = false; private sx = 0; private sz = 0; private vx = 0; private vz = 0;
  constructor(material: THREE.Material) {
    const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, grip: number, box: Thing['box'], drag = 0.3, rolls = false): Thing => { const mesh = new THREE.Mesh(g, material); mesh.position.set(x, y, z); this.group.add(mesh); const t = { mesh, grip: grip * G, drag, x, z, vx: 0, vz: 0, box, rolls }; this.things.push(t); return t; };
    add(mug(), 0.86, RIM, FAR, 0.05, [0.26, 1.11, FAR, FAR]).mesh.name = 'mug';
    { const m = new Mesher(); m.paint({ color: 0xb08a32, rough: 0.6 }).bar([0, 0.004, -0.075], [0, 0.004, 0.06], 0.004, 6).paint({ color: 0x2a2320, rough: 0.8 }).bar([0, 0.004, -0.075], [0, 0.004, -0.09], 0.004, 6, 0.001); m.paint({ color: 0x8a3a30, rough: 0.9 }).bar([0, 0.004, 0.06], [0, 0.004, 0.07], 0.0042, 6); add(m.build(), -0.35, RIM, FAR + 0.005, 0.012, [-0.95, 0.2, FAR, FAR], 0.5, true); }
    const y = ROOM.pit + 0.013; { const m = new Mesher(); m.paint({ color: 0x5b4630, rough: 0.9 }).at(0, 0.006, 0, () => m.box(0.24, 0.01, 0.32, 0.003)); m.paint(PAINT.white).at(0, 0.013, 0.01, () => m.box(0.21, 0.004, 0.28)); m.paint(PAINT.rail).at(0, 0.02, -0.14, () => m.box(0.1, 0.015, 0.03, 0.004)); add(m.build(), 0.7, y, -2.5, 0.075, [-1.85, 1.85, -2.72, -1.55]).mesh.rotation.y = 0.5; }
    { const m = new Mesher(); m.paint({ color: 0xa8862f, rough: 0.5 }).at(0, 0.02, 0, () => m.ball(0.125, 14, 7, 0.95, 1.2)); m.paint({ color: 0xa8862f, rough: 0.5 }).at(0, 0.018, -0.02, () => m.cyl(0.165, 0.16, 0.012, 16)); add(m.build(), -4.62, ROOM.pit + 0.013, -1.75, 0.09, [-5.0, -3.75, -2.0, -1.45]); }
    for (const x of [-2.15, 2.15]) {
      const m = new Mesher(); m.paint(PAINT.cable).bar([0, 0, 0], [0, -0.13, 0], 0.005, 5); m.paint(PAINT.black).at(0, -0.15, 0, () => m.cyl(0.045, 0.03, 0.04, 12)); m.at(0, -0.29, 0, () => m.cyl(0.03, 0.045, 0.03, 12)); m.paint({ color: 0xe8f0ea, rough: 0.3, glow: 1, tag: 3 }).at(0, -0.22, 0, () => m.cyl(0.034, 0.034, 0.1, 12)); m.paint(PAINT.black); for (let i = 0; i < 4; i++) { const a = i * 1.57; m.bar([Math.cos(a) * 0.043, -0.165, Math.sin(a) * 0.043], [Math.cos(a) * 0.043, -0.28, Math.sin(a) * 0.043], 0.004, 4); }
      const l = new THREE.Mesh(m.build(), material); l.position.set(x, ROOM.ceiling - 0.155, -1.05); l.name = 'lantern'; this.lamps.push(l); this.group.add(l);
    }
  }
  /** `roll` > 0 starboard down, `pitch` > 0 bow up, `jolt` = a blow this frame. */
  update(roll: number, pitch: number, dt: number, jolt: number): void {
    const ax = -Math.sin(pitch) * G, az = Math.sin(roll) * G, h = Math.min(dt, 0.05); if (jolt > 0.3) for (const t of this.things) { t.vx += (Math.random() - 0.5) * jolt * 0.35; if (t.box[2] !== t.box[3]) t.vz += (Math.random() - 0.5) * jolt * 0.35; }
    this.things.forEach((t, i) => {
      if (i === 0 && this.mugFalls(t, roll, dt)) return; t.vx = push(t.vx, ax, t.grip, t.drag, h); t.vz = push(t.vz, az, t.grip, t.drag, h); t.x += t.vx * dt; t.z += t.vz * dt; const [x0, x1, z0, z1] = t.box, bump = Math.max(t.x < x0 || t.x > x1 ? Math.abs(t.vx) : 0, z1 > z0 && (t.z < z0 || t.z > z1) ? Math.abs(t.vz) : 0);
      if (t.x < x0 || t.x > x1) t.vx *= -0.2; if (t.z < z0 || t.z > z1) t.vz *= z1 > z0 ? -0.2 : 0; if (Math.abs(t.vx) < 0.01 && Math.abs(ax) <= t.grip) t.vx = 0; if (Math.abs(t.vz) < 0.01 && Math.abs(az) <= t.grip) t.vz = 0; t.x = clamp(t.x, x0, x1); t.z = clamp(t.z, z0, z1); if (bump > 0.12) clatter(Math.min(1, bump * 1.4), t.x);
      t.mesh.position.x = t.x; t.mesh.position.z = t.z; if (t.rolls) t.mesh.rotation.z -= (t.vx * dt) / 0.004;
    });
    // Lanterns hang towards the real down and swing a little on the way.
    const w = 5.4; this.vx += ((ax / G - this.sx) * w * w - this.vx * 0.9) * h + (jolt > 0.3 ? (Math.random() - 0.5) * jolt : 0); this.vz += ((az / G - this.sz) * w * w - this.vz * 0.9) * h + (jolt > 0.3 ? (Math.random() - 0.5) * jolt : 0); this.sx = clamp(this.sx + this.vx * h, -0.9, 0.9); this.sz = clamp(this.sz + this.vz * h, -0.9, 0.9); for (const l of this.lamps) l.rotation.set(-this.sz, 0, this.sx);
  }
  /** Past nine degrees to port the mug goes over the edge, and there it stays. */
  private mugFalls(t: Thing, roll: number, dt: number): boolean {
    if (this.down) return true; if (!this.fall) { if (roll > -0.155) return false; this.fall = { t: 0, vy: 0, y: RIM }; } const f = this.fall; f.t += dt; f.vy -= G * dt; f.y += f.vy * dt; t.z = Math.max(-1.18, t.z - 0.5 * dt); const floor = 0.038; if (f.y <= floor) { f.y = floor; this.down = true; clatter(1, t.x); } t.mesh.position.set(t.x, f.y, t.z); t.mesh.rotation.x = this.down ? -Math.PI / 2 : -Math.min(1.5, f.t * 5); return true;
  }
}
