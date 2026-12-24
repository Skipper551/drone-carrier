import * as THREE from 'three';
import { Mesher, type Paint } from '../models/mesher.ts';
import { surfaceMaterial, type SurfaceMaterial } from '../models/surface.ts';
import { ROOM } from './plan.ts';

type V3 = [number, number, number];
interface Who { x: number; z: number; turn: number; sit: boolean; skin: number; vest: number; hair: number; bare?: boolean }
/** The watch: one at each station, the officer of the watch at the port glass, the damage control officer
 * beside the plot, a messenger by the lockers. Nobody may stand where the player goes: see WINDOW_EYE. */
export const WATCH: Who[] = [
  { x: 3.42, z: -1.98, turn: 0.62, sit: true, skin: 0x8a5f45, vest: 0x39474f, hair: 0x15100d }, { x: -3.42, z: -1.98, turn: -0.62, sit: true, skin: 0xb98d72, vest: 0x5c4a2a, hair: 0x3a2a1c },
  { x: 4.5, z: 0.62, turn: -1.05, sit: true, skin: 0x5a3d2c, vest: 0x39474f, hair: 0x0f0c0b }, { x: -4.5, z: 0.62, turn: 1.05, sit: true, skin: 0xb08066, vest: 0x4a3833, hair: 0x6a5a48 },
  { x: -1.15, z: -2.35, turn: 0.15, sit: false, skin: 0xa87a5e, vest: 0x39474f, hair: 0x241a14 }, { x: -4.98, z: 2.42, turn: -0.9, sit: false, skin: 0xc09a80, vest: 0x7a3428, hair: 0x2b2019 },
  { x: 4.35, z: 2.2, turn: 0.55, sit: false, skin: 0x9c6b4e, vest: 0x39474f, hair: 0x120e0c, bare: true },
];
const OFFICER = 5, RUNNER = 6;
/** The messenger's way from the lockers round the front of the platform to the damage control plot, along the walkway. */
export const RUN: [number, number][] = [[4.35, 2.2], [3.8, 2.0], [3.8, -1.1], [3.3, -1.5], [-3.25, -1.5], [-3.75, -1.1], [-3.75, 1.0], [-4.95, 1.16]];
const RUN_AT: number[] = [0]; for (let i = 1; i < RUN.length; i++) RUN_AT.push(RUN_AT[i - 1]! + Math.hypot(RUN[i]![0] - RUN[i - 1]![0], RUN[i]![1] - RUN[i - 1]![1])); export const RUN_LENGTH = RUN_AT[RUN_AT.length - 1]!;
/** Place on that way, metres from the lockers, and the direction of travel. */
export function along(d: number): { x: number; z: number; dx: number; dz: number } { let i = 1; while (i < RUN.length - 1 && RUN_AT[i]! < d) i++; const a = RUN[i - 1]!, b = RUN[i]!, l = RUN_AT[i]! - RUN_AT[i - 1]!, t = Math.min(1, Math.max(0, (d - RUN_AT[i - 1]!) / l)); return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, dx: (b[0] - a[0]) / l, dz: (b[1] - a[1]) / l }; }
const SUIT: Paint = { color: 0x333d44, rough: 0.92 }, BOOTS: Paint = { color: 0x121414, rough: 0.7 }, SET: Paint = { color: 0x16191a, rough: 0.5 };

/** One figure facing -z, feet at the origin. Tag = 100 + 4 x figure + part (0 body, 1 head, 2 arms, 3 legs of somebody standing). */
function figure(m: Mesher, w: Who, id: number): void {
  const T = 100 + id * 4, body = (p: Paint): Mesher => m.paint({ ...p, tag: T }), head = (p: Paint): Mesher => m.paint({ ...p, tag: T + 1 }), arm = (p: Paint): Mesher => m.paint({ ...p, tag: T + 2 }), leg = (p: Paint): Mesher => m.paint({ ...p, tag: T + 3 }), hip = w.sit ? 0.5 : 0.92;
  // Seat and post.
  if (w.sit) { body({ color: 0x1b2022, rough: 0.85 }).at(0, 0.45, 0.02, () => m.box(0.46, 0.09, 0.44, 0.03)); m.at(0, 0.76, 0.25, () => m.box(0.42, 0.5, 0.07, 0.03), 0.12); body({ color: 0x5d6667, rough: 0.5, metal: 0.4 }).bar([0, 0.02, 0.02], [0, 0.42, 0.02], 0.045, 8); m.at(0, 0, 0.02, () => m.cyl(0.24, 0.2, 0.04, 12)); }
  body(SUIT); const ring = (y: number, z: number, a: number, b: number): V3[] => { const r: V3[] = []; for (let i = 0; i < 10; i++) { const t = (i / 10) * Math.PI * 2; r.push([Math.cos(t) * a, y, z - Math.sin(t) * b]); } return r; };
  const lean = w.sit ? -0.05 : 0; m.loft([ring(hip - 0.04, 0, 0.155, 0.12), ring(hip + 0.14, 0, 0.15, 0.115), ring(hip + 0.34, lean * 0.6, 0.18, 0.125), ring(hip + 0.48, lean, 0.19, 0.11), ring(hip + 0.555, lean, 0.075, 0.065)], { smooth: true });
  body({ color: w.vest, rough: 0.9 }); m.loft([ring(hip + 0.12, 0, 0.162, 0.128), ring(hip + 0.34, lean * 0.6, 0.19, 0.137), ring(hip + 0.46, lean, 0.198, 0.122), ring(hip + 0.52, lean, 0.13, 0.095)], { smooth: true, caps: false });
  for (const s of [-1, 1]) {
    if (w.sit) { body(SUIT).bar([s * 0.09, 0.52, 0], [s * 0.115, 0.52, -0.42], 0.075, 8, 0.06).bar([s * 0.115, 0.52, -0.42], [s * 0.12, 0.08, -0.4], 0.058, 8, 0.048); body(BOOTS).at(s * 0.12, 0.04, -0.45, () => m.box(0.09, 0.08, 0.26, 0.025)); }
    else { leg(SUIT).bar([s * 0.085, 0.9, 0], [s * 0.1, 0.48, -0.01], 0.078, 8, 0.06).bar([s * 0.1, 0.48, -0.01], [s * 0.11, 0.08, 0.02], 0.058, 8, 0.046); leg(BOOTS).at(s * 0.11, 0.045, -0.04, () => m.box(0.09, 0.09, 0.27, 0.025)); }
    const sh: V3 = [s * 0.2, hip + 0.47, lean], el: V3 = w.sit ? [s * 0.27, hip + 0.22, -0.16] : [s * 0.25, hip + 0.2, -0.05], ha: V3 = w.sit ? [s * 0.17, hip + 0.29, -0.42] : [s * 0.08, hip + 0.26, -0.27]; arm(SUIT).bar(sh, el, 0.052, 7, 0.043).bar(el, ha, 0.043, 7, 0.033); m.at(...sh, () => m.ball(0.056, 8, 5)); m.at(...el, () => m.ball(0.044, 7, 5)); arm({ color: w.skin, rough: 0.75 }).at(...ha, () => m.ball(0.043, 8, 5, 0.8, 1.2));
  }
  if (!w.sit && !w.bare) { arm(SET).at(0, hip + 0.3, -0.31, () => m.box(0.24, 0.015, 0.17, 0.005), 0.5); arm({ color: 0x9fb0b2, glow: 0.35 }).at(0, hip + 0.31, -0.308, () => m.box(0.21, 0.004, 0.14), 0.5); }
  const hy = hip + 0.71; head({ color: w.skin, rough: 0.72 }).bar([0, hip + 0.52, lean], [0, hy - 0.06, lean - 0.01], 0.05, 8); m.at(0, hy, lean - 0.015, () => { m.ball(0.093, 12, 9, 1.28, 1.12); m.at(0, -0.02, -0.105, () => m.box(0.022, 0.035, 0.025, 0.008)); });
  head({ color: w.hair, rough: 0.95 }).at(0, hy + 0.022, lean + 0.008, () => m.ball(0.0985, 12, 8, 1.18, 1.1)); if (id % 2 === 0) { head({ color: 0x232b30, rough: 0.9 }).at(0, hy + 0.07, lean - 0.02, () => m.cyl(0.103, 0.092, 0.06, 14)); m.at(0, hy + 0.075, lean - 0.115, () => m.box(0.14, 0.012, 0.09, 0.005)); }
  head(SET).at(-0.1, hy, lean, () => m.cyl(0.036, 0.036, 0.026, 10), 0, 0, Math.PI / 2).at(0.126, hy, lean, () => m.cyl(0.036, 0.036, 0.026, 10), 0, 0, Math.PI / 2); m.bar([-0.11, hy - 0.02, lean - 0.01], [-0.055, hy - 0.075, lean - 0.12], 0.006, 4);
}

/** Everybody in one draw call. Heads turn, shoulders rise with breath, hands work, all in the shader. */
export class Crew {
  readonly mesh: THREE.Mesh; readonly material: SurfaceMaterial; private u = { uT: { value: 0 }, uLook: { value: 0 }, uPos: { value: [] as THREE.Vector4[] }, uMove: { value: WATCH.map(() => new THREE.Vector4(0, 0, 0, 0)) }, uJolt: { value: new THREE.Vector2() } }; private look = 0; private lookAt = -1e9; private want = 0;
  constructor() {
    const m = new Mesher(); WATCH.forEach((w, i) => { const y = ROOM.pit; m.at(w.x, y, w.z, () => figure(m, w, i), 0, w.turn, 0); this.u.uPos.value.push(new THREE.Vector4(w.x, y + (w.sit ? 0.5 : 0.92), w.z, w.turn)); });
    this.material = surfaceMaterial({ wear: 0.25, scale: 1.7, uniforms: this.u, vertexHead: `uniform float uT, uLook; uniform vec4 uPos[${WATCH.length}]; uniform vec4 uMove[${WATCH.length}]; uniform vec2 uJolt;
      vec3 crewMove(vec3 p, inout vec3 n) { if (aMat.w < 99.5) return p; float id = floor((aMat.w - 100.0) / 4.0 + 0.01), part = aMat.w - 100.0 - id * 4.0; vec4 c = uPos[int(id)]; vec4 mv = uMove[int(id)]; float ph = id * 2.39;
        float breathe = sin(uT * 1.5 + ph) * 0.004, sway = sin(uT * 0.37 + ph) * 0.012 + sin(uT * 0.91 + ph * 2.0) * 0.005; float up = max(p.y - c.y, 0.0); p.x += sway * up * 1.4; p.y += breathe * step(0.2, up);
        if (part > 0.5 && part < 1.5) { float glance = sin(uT * 0.23 + ph) * 0.5 + sin(uT * 0.61 + ph * 1.7) * 0.22; glance = sign(glance) * smoothstep(0.12, 0.5, abs(glance)) * 0.6; float a = mix(glance, uLook - c.w - mv.z, abs(uLook) > 0.01 ? 0.75 : 0.0), cs = cos(a), sn = sin(a); vec2 q = p.xz - c.xz; p.xz = c.xz + vec2(cs * q.x + sn * q.y, -sn * q.x + cs * q.y); n.xz = vec2(cs * n.x + sn * n.z, -sn * n.x + cs * n.z); }
        if (part > 1.5) { float w = max(0.0, sin(uT * 0.31 + ph * 3.0)); p.y += w * sin(uT * 5.3 + ph) * 0.007; p.x += w * sin(uT * 3.7 + ph) * 0.008; }
        // Running: legs and arms swing about hip and shoulder in the figure's own axes, the body leans into it.
        if (mv.w > 0.01) { float cw = cos(c.w), sw = sin(c.w); vec2 q = p.xz - c.xz; vec3 l = vec3(cw * q.x - sw * q.y, p.y - c.y, sw * q.x + cw * q.y); float side = sign(l.x), beat = uT * 10.5, y0 = part > 2.5 ? 0.0 : 0.47;
          if (part > 1.5) { float a = sin(beat) * side * (part > 2.5 ? 0.85 : -0.6) * mv.w, ca = cos(a), sa = sin(a), y = l.y - y0; l.yz = vec2(y * ca - l.z * sa + y0, y * sa + l.z * ca); } l.y += abs(cos(beat)) * 0.045 * mv.w; l.z -= max(l.y, 0.0) * 0.16 * mv.w; p = vec3(c.x + cw * l.x + sw * l.z, c.y + l.y, c.z - sw * l.x + cw * l.z); }
        { float cs = cos(mv.z), sn = sin(mv.z); vec2 q = p.xz - c.xz; p.xz = c.xz + vec2(cs * q.x + sn * q.y, -sn * q.x + cs * q.y) + mv.xy; n.xz = vec2(cs * n.x + sn * n.z, -sn * n.x + cs * n.z); }
        p.xz += uJolt * up * up; return p; }`, normalBody: 'vec3 crewN = objectNormal; crewMove(position, crewN); objectNormal = crewN;', vertexBody: 'vec3 dummyN = normal; transformed = crewMove(transformed, dummyN);' });
    this.mesh = new THREE.Mesh(m.build(), this.material); this.mesh.frustumCulled = false; this.mesh.name = 'crew';
  }
  /** Something happened over there: heads turn that way for a few seconds. Yaw in room terms, right positive. */
  glance(yaw: number, now: number): void { this.want = -yaw || 0.02; this.lookAt = now; }
  private at = 0; private pace = 0; private faced = 0; private rest = 0; private jolt = new THREE.Vector2(); private joltV = new THREE.Vector2();
  /** Everybody braces. Direction the floor is thrown, room axes. */
  shove(x: number, z: number): void { this.joltV.x -= x; this.joltV.y -= z; }
  /** How far the messenger is on the way to the plot, 0 to 1. */
  get errand(): number { return this.at / RUN_LENGTH; }
  /** `trouble` brings the messenger running to the damage plot and turns the officer to it. `eye` = the player, whom nobody runs over. */
  update(now: number, dt: number, trouble = false, eye?: { x: number; z: number }): void {
    const goal = now - this.lookAt < 3.2 ? this.want : 0; this.look += (goal - this.look) * (1 - Math.exp(-dt / 0.22)); this.u.uT.value = now % 10000; this.u.uLook.value = Math.abs(this.look) < 0.012 ? 0 : this.look;
    this.faced += ((trouble ? 1 : 0) - this.faced) * (1 - Math.exp(-dt / 0.35)); this.u.uMove.value[OFFICER]!.z = this.faced * 2.35; this.rest = trouble ? 0 : this.rest + dt;
    const to = trouble ? RUN_LENGTH : this.rest > 8 ? 0 : this.at, dir = Math.sign(to - this.at), ahead = along(this.at + dir * 0.9), clear = !eye || Math.hypot(ahead.x - eye.x, ahead.z - eye.z) > 1.15, want = dir && clear ? (trouble ? 3.5 : 1.5) : 0; this.pace += (want - this.pace) * (1 - Math.exp(-dt / 0.18)); const go = Math.min(Math.abs(to - this.at), this.pace * dt); this.at += dir * go;
    const w = WATCH[RUNNER]!, p = along(this.at), mv = this.u.uMove.value[RUNNER]!, there = this.at >= RUN_LENGTH - 0.02, home = this.at <= 0.02, yaw = there ? Math.PI / 2 + 0.6 : home ? w.turn : Math.atan2(-p.dx * (dir || 1), -p.dz * (dir || 1)); mv.x = p.x - w.x; mv.y = p.z - w.z; let d = (yaw - w.turn - mv.z) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; mv.z += d * (1 - Math.exp(-dt / 0.16)); mv.w = Math.min(1, this.pace / 3.2) * (dir ? 1 : 0);
    // Knees give, then straighten.
    const h = Math.min(dt, 0.05); this.joltV.x += (-this.jolt.x * 90 - this.joltV.x * 9) * h; this.joltV.y += (-this.jolt.y * 90 - this.joltV.y * 9) * h; this.jolt.x += this.joltV.x * h; this.jolt.y += this.joltV.y * h; this.u.uJolt.value.copy(this.jolt).clampLength(0, 0.35);
  }
}
