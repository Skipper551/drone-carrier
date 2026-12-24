import * as THREE from 'three';
import type { DroneTypeId } from '../../sim/types.ts';
import { Mesher, type Paint } from './mesher.ts';

/**
 * Airframes as low solids: x to the nose, y up, z to the right, wheels on y = 0, true size.
 * Vertex tags drive moving parts in the fleet shader: 1 and -1 fold with the right and left wing,
 * 3 are lamps lit in flight, 4 is the hook, 5 the undercarriage, 6 the stores, 7 and 8 rotors about a
 * fore and aft or an upright axle, 9 the blur of a rotor at speed, 10 control surfaces.
 */
type V3 = [number, number, number];
const TOP: Paint = { color: 0x8d9799, rough: 0.62, metal: 0.08 }, BELLY: Paint = { color: 0x687276, rough: 0.7, metal: 0.08 }, DARK: Paint = { color: 0x24292b, rough: 0.55 }, EYE: Paint = { color: 0x0a0e11, rough: 0.08, metal: 0.6 }, MARK: Paint = { color: 0xb5862f, rough: 0.7 }, METAL: Paint = { color: 0x9aa09f, rough: 0.4, metal: 0.7 }, STORE: Paint = { color: 0xa9aca3, rough: 0.6, tag: 6 };
const lampG: Paint = { color: 0x54e08a, glow: 3, tag: 3 }, lampR: Paint = { color: 0xff4a3a, glow: 3, tag: 3 }, lampW: Paint = { color: 0xffffff, glow: 3, tag: 3 };

/** Body from cross-sections: x, height of centre, half width, half height, squareness 2..6. */
function body(m: Mesher, secs: [number, number, number, number, number?][], seg = 12): void {
  m.loft(secs.map(([x, y, w, h, n = 2.4]) => { const r: V3[] = []; for (let i = 0; i < seg; i++) { const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), e = 2 / n; r.push([x, y + h * Math.sign(c) * Math.pow(Math.abs(c), e), w * Math.sign(s) * Math.pow(Math.abs(s), e)]); } return r; }), { smooth: true });
}
/** Tapered slab wing between a root and a tip chord. Points are front x, back x, height, z, thickness. */
function wing(m: Mesher, a: [number, number, number, number, number], b: [number, number, number, number, number]): void {
  const sec = (q: [number, number, number, number, number]): V3[] => { const [f, k, y, z, t] = q, L = f - k; return [[f, y, z], [f - L * 0.3, y + t / 2, z], [k, y + t * 0.06, z], [k, y - t * 0.06, z], [f - L * 0.3, y - t / 2, z]]; };
  const A = sec(a), B = sec(b); const out = b[3] > a[3]; m.loft(out ? [A, B] : [B, A]);
}
const both = (f: (s: 1 | -1) => void): void => { f(1); f(-1); };
function gear(m: Mesher, nose: number, main: number, track: number, h: number): void {
  const leg = (x: number, z: number): void => { m.paint({ ...METAL, tag: 5 }).bar([x, h, z], [x, 0.22, z], 0.055, 6); m.paint({ ...DARK, tag: 5 }).at(x, 0.22, z - 0.09, () => m.cyl(0.22, 0.22, 0.18, 10), Math.PI / 2); }; leg(nose, 0); both((s) => leg(main, s * track));
}
function hook(m: Mesher, x: number, y: number): void { m.paint({ ...METAL, tag: 4 }).bar([x, y, 0], [x - 1.5, 0.12, 0], 0.045, 5); m.at(x - 1.5, 0.1, 0, () => m.box(0.16, 0.1, 0.28)); }

/** A propeller on a fore and aft axle, blades of length r, with the disc the eye sees once it turns fast. */
function prop(m: Mesher, x: number, y: number, z: number, r: number, blades = 2, chord = 0.13): void {
  m.moving(() => [y, z], () => { m.paint({ ...DARK, tag: 7 }); for (let i = 0; i < blades; i++) m.at(x, y, z, () => m.at(0, r * 0.52, 0, () => m.box(0.045, r * 0.96, chord), 0, 0.42, 0), (i / blades) * Math.PI * 2); m.paint({ ...DARK, tag: 9 }).at(x, y, z, () => m.cyl(r, r, 0.012, 24), 0, 0, Math.PI / 2); });
  m.paint(METAL).at(x - 0.02, y, z, () => m.ball(0.1, 8, 5));
}
/** The same lying down, inside a duct. */
function fan(m: Mesher, x: number, y: number, z: number, r: number, blades: number, chord: number): void {
  m.moving(() => [x, z], () => { m.paint({ ...DARK, tag: 8 }); for (let i = 0; i < blades; i++) m.at(x, y, z, () => m.at(r * 0.54, 0, 0, () => m.box(r * 0.88, 0.05, chord), 0.3), 0, (i / blades) * Math.PI * 2, 0); m.paint({ ...DARK, tag: 9 }).at(x, y, z, () => m.cyl(r * 0.98, r * 0.98, 0.012, 24)); });
}
/** A flap along a trailing edge: hinge from (xa, za) to (xb, zb), reaching back by `ca` and `cb`. Lies a hair proud of the wing it is cut from. */
function flap(m: Mesher, s: 1 | -1, a: [number, number, number, number], b: [number, number, number, number], t = 0.05): void {
  const [xa, ya, za, ca] = a, [xb, yb, zb, cb] = b, hinge = (z: number): number => xa + ((xb - xa) * (Math.abs(z) - za)) / (zb - za);
  m.moving((x, _y, z) => [Math.max(0, hinge(z) - x), s], () => { m.paint({ ...TOP, color: 0x7f898b, tag: 10 }); wing(m, [xa, xa - ca, ya, s * za, t], [xb, xb - cb, yb, s * zb, t]); });
}

const BUILD: Record<DroneTypeId, (m: Mesher) => void> = {
  scout(m) {
    m.paint(TOP); body(m, [[4.5, 1.25, 0.06, 0.06], [4.1, 1.27, 0.3, 0.3], [3.2, 1.32, 0.5, 0.52], [1.6, 1.4, 0.56, 0.62], [-0.8, 1.36, 0.5, 0.52], [-2.6, 1.34, 0.26, 0.28], [-4.3, 1.36, 0.12, 0.14]]);
    m.paint(EYE).at(3.75, 0.92, 0, () => m.ball(0.3, 10, 7)); m.paint(DARK).at(0.2, 1.95, 0, () => m.box(1.5, 0.16, 0.4, 0.06));
    both((s) => { m.paint(TOP); wing(m, [0.85, -0.85, 1.72, s * 0.3, 0.26], [0.75, -0.7, 1.76, s * 3.75, 0.2]); m.paint({ ...TOP, tag: s }); wing(m, [0.75, -0.7, 1.76, s * 3.8, 0.2], [0.3, -0.45, 1.86, s * 9, 0.09]); m.paint({ ...DARK, tag: s }); wing(m, [-0.42, -0.72, 1.775, s * 4.2, 0.03], [-0.3, -0.5, 1.84, s * 8.6, 0.02]); m.paint({ ...MARK, tag: s }).at(0.05, 1.88, s * 7.6, () => m.box(0.62, 0.02, 0.3)); m.paint(TOP); wing(m, [-3.4, -4.2, 1.5, s * 0.1, 0.1], [-3.8, -4.4, 2.5, s * 1.5, 0.05]); });
    prop(m, -4.42, 1.36, 0, 0.85, 3); both((s) => { flap(m, s, [-0.5, 1.735, 0.9, 0.42], [-0.45, 1.765, 3.6, 0.36]); flap(m, s, [-4.02, 1.62, 0.25, 0.32], [-4.26, 2.42, 1.42, 0.26], 0.05); }); gear(m, 2.8, -0.7, 0.75, 1.0); hook(m, -2.2, 1.1); m.paint(lampG).at(0.3, 1.86, 3.72, () => m.ball(0.07, 6, 4)); m.paint(lampR).at(0.3, 1.86, -3.72, () => m.ball(0.07, 6, 4)); m.paint(lampW).at(-4.1, 1.55, 0, () => m.ball(0.08, 6, 4));
  },
  interceptor(m) {
    m.paint(TOP); body(m, [[4.5, 1.1, 0.04, 0.03, 2], [3.4, 1.15, 0.24, 0.2, 2.2], [1.6, 1.22, 0.5, 0.38, 2.8], [-0.6, 1.25, 0.78, 0.44, 3.4], [-3.2, 1.22, 0.74, 0.38, 3.6], [-4.4, 1.2, 0.52, 0.28, 3]]);
    m.paint(EYE).at(2.55, 1.42, 0, () => m.box(0.9, 0.12, 0.26, 0.05)); m.paint(DARK).at(-0.2, 1.7, 0, () => m.box(1.5, 0.18, 0.7, 0.07)); m.at(-4.45, 1.2, 0, () => m.cyl(0.3, 0.3, 0.12, 12), 0, 0, Math.PI / 2);
    both((s) => { m.paint(TOP); wing(m, [1.7, -3.6, 1.18, s * 0.5, 0.2], [-2.3, -4.0, 1.12, s * 3.0, 0.06]); wing(m, [-2.7, -4.5, 1.5, s * 0.62, 0.1], [-3.8, -4.7, 2.55, s * 1.15, 0.05]); m.paint(MARK).at(-2.9, 1.2, s * 2.3, () => m.box(0.5, 0.02, 0.5)); wing(m.paint(TOP), [2.5, 1.8, 1.25, s * 0.32, 0.06], [2.0, 1.75, 1.3, s * 1.05, 0.03]); for (const z of [1.3, 2.0]) { m.paint(STORE).bar([0.4 - z * 0.5, 0.92, s * z], [-2.2 - z * 0.2, 0.92, s * z], 0.075, 7); } m.paint(s > 0 ? lampG : lampR).at(-2.6, 1.14, s * 2.98, () => m.ball(0.07, 6, 4)); });
    m.paint(lampW).at(-4.4, 1.62, 0, () => m.ball(0.07, 6, 4)); both((s) => flap(m, s, [-3.1, 1.15, 0.95, 0.52], [-3.62, 1.12, 2.7, 0.34], 0.06)); gear(m, 2.3, -1.8, 0.95, 0.95); hook(m, -2.7, 1.0);
  },
  strike(m) {
    m.paint(TOP); body(m, [[5, 1.2, 0.1, 0.05, 2], [3.6, 1.25, 0.7, 0.32, 2.4], [1.6, 1.32, 1.25, 0.55, 2.8], [-1.0, 1.32, 1.3, 0.55, 3], [-3.4, 1.25, 1.05, 0.34, 3], [-4.3, 1.22, 0.8, 0.12, 3]], 14); m.paint(EYE).at(3.5, 1.5, 0, () => m.box(0.9, 0.1, 0.42, 0.04)); m.paint(DARK).at(1.0, 1.88, 0, () => m.box(1.3, 0.2, 0.9, 0.08));
    both((s) => { m.paint(TOP); wing(m, [2.9, -3.4, 1.28, s * 0.9, 0.36], [-1.9, -4.35, 1.2, s * 4.2, 0.09]); m.paint(DARK); wing(m, [-3.35, -3.75, 1.29, s * 1.2, 0.03], [-4.2, -4.5, 1.21, s * 4.0, 0.02]); m.paint({ ...STORE }).bar([1.4, 0.72, s * 1.9], [-2.0, 0.72, s * 1.9], 0.17, 8); m.at(1.4, 0.72, s * 1.9, () => m.cyl(0.17, 0.02, 0.5, 8), 0, 0, -Math.PI / 2); m.paint({ ...DARK, tag: 6 }).at(-1.6, 0.72, s * 1.9, () => m.box(0.5, 0.03, 0.9)); m.paint(MARK).at(-2.6, 1.3, s * 3.0, () => m.box(0.5, 0.02, 0.5)); m.paint(s > 0 ? lampG : lampR).at(-2.4, 1.22, s * 4.15, () => m.ball(0.07, 6, 4)); }); both((s) => flap(m, s, [-3.0, 1.27, 1.25, 0.62], [-3.92, 1.21, 3.9, 0.4], 0.07)); gear(m, 2.6, -1.4, 1.1, 0.95); hook(m, -2.6, 1.0);
  },
  lifter(m) {
    m.paint(TOP); body(m, [[4.6, 1.9, 0.3, 0.25, 2.6], [3.9, 1.95, 1.0, 0.75, 3.4], [2.2, 2.05, 1.35, 1.05, 4], [-2.6, 2.05, 1.35, 1.05, 4], [-4.2, 2.2, 0.8, 0.6, 3.4], [-4.8, 2.3, 0.3, 0.25, 3]], 14); m.paint(EYE).at(4.1, 2.25, 0, () => m.box(0.7, 0.35, 1.2, 0.1)); m.paint(DARK).slab(-1.8, 0.98, -0.8, 1.6, 1.04, 0.8); m.paint(MARK).slab(-2.4, 3.1, -0.2, 2.0, 3.12, 0.2);
    for (const x of [4.35, -4.35]) both((s) => { m.paint(BELLY).bar([x * 0.5, 2.5, s * 0.9], [x, 2.75, s * 4.6], 0.27, 8, 0.2); const ring: V3[][] = []; void ring;
      m.at(x, 2.5, s * 4.5, () => { const R = 3.35, N = 28; m.paint(TOP); for (let i = 0; i < N; i++) { const a = (i / N) * 6.2832, b = ((i + 1) / N) * 6.2832, p = (r: number, y: number, t: number): V3 => [Math.cos(t) * r, y, Math.sin(t) * r]; m.quad(p(R, 0, a), p(R, 0, b), p(R, 0.62, b), p(R, 0.62, a)); m.quad(p(R, 0.62, a), p(R, 0.62, b), p(R - 0.28, 0.7, b), p(R - 0.28, 0.7, a)); m.paint(DARK).quad(p(R - 0.28, 0, b), p(R - 0.28, 0, a), p(R - 0.28, 0.7, a), p(R - 0.28, 0.7, b)); m.paint(TOP); }
        m.paint(DARK).cyl(0.42, 0.3, 0.6, 10);  m.paint(BELLY); for (let i = 0; i < 3; i++) m.at(0, 0.05, 0, () => m.at(1.6, 0, 0, () => m.box(3.1, 0.09, 0.1)), 0, (i / 3) * 6.2832 + 0.4, 0); });
      fan(m, x, 2.8, s * 4.5, 3.05, 5, 0.36); m.paint(s > 0 ? lampG : lampR).at(x + Math.sign(x) * 2.2, 3.15, s * 7.2, () => m.ball(0.1, 6, 4)); });
    both((s) => { m.paint(METAL).bar([2.2, 1.2, s * 1.2], [2.5, 0.12, s * 1.9], 0.09, 6).bar([-2.4, 1.2, s * 1.2], [-2.7, 0.12, s * 1.9], 0.09, 6).bar([3.3, 0.12, s * 1.9], [-3.4, 0.12, s * 1.9], 0.1, 7); });
  },
  relay(m) {
    m.paint(TOP); body(m, [[4.5, 1.3, 0.06, 0.06], [3.8, 1.32, 0.3, 0.28], [2.2, 1.4, 0.46, 0.46], [-0.5, 1.45, 0.42, 0.44], [-3.2, 1.5, 0.24, 0.24], [-4.2, 1.52, 0.1, 0.1]]); m.paint(EYE).at(3.4, 1.02, 0, () => m.ball(0.22, 9, 6));
    both((s) => { m.paint(TOP); wing(m, [2.7, 1.5, 1.3, s * 0.35, 0.16], [0.6, -0.3, 1.5, s * 4.85, 0.1]); wing(m, [-2.6, -3.9, 2.0, s * 0.1, 0.12], [0.1, -0.75, 1.62, s * 4.85, 0.1]); m.paint(BELLY); wing(m, [0.75, -0.95, 1.2, s * 4.9, 0.1], [0.5, -0.9, 2.1, s * 5.0, 0.06]); m.paint(MARK).at(0.8, 1.52, s * 3.6, () => m.box(0.4, 0.02, 0.4)); m.paint(s > 0 ? lampG : lampR).at(0, 2.12, s * 5.0, () => m.ball(0.07, 6, 4)); });
    m.paint(TOP); wing(m, [-2.2, -3.6, 1.5, 0.05, 0.14], [-2.6, -3.9, 2.05, 0.06, 0.12]); m.paint(DARK).at(0.3, 1.86, 0, () => m.cyl(0.62, 0.5, 0.2, 18)); m.paint(METAL).bar([0.3, 2.0, 0], [0.3, 3.1, 0], 0.035, 5); prop(m, -4.25, 1.52, 0, 0.75, 2); gear(m, 2.6, -1.0, 0.8, 1.0); hook(m, -2.4, 1.2);
  },
  jammer(m) {
    m.paint(TOP); body(m, [[4.6, 1.3, 0.12, 0.12], [3.9, 1.32, 0.42, 0.4], [2.0, 1.42, 0.62, 0.6], [-1.0, 1.42, 0.58, 0.56], [-3.6, 1.4, 0.28, 0.26], [-4.5, 1.4, 0.12, 0.12]]);
    both((s) => { m.paint(TOP); wing(m, [0.9, -1.0, 1.55, s * 0.4, 0.24], [0.6, -0.9, 1.55, s * 3.95, 0.14]); m.paint(BELLY); m.at(0, 0, s * 2.3, () => body(m, [[3.6, 1.15, 0.12, 0.12], [3.1, 1.15, 0.42, 0.42], [0.6, 1.15, 0.5, 0.5], [-1.2, 1.15, 0.36, 0.36], [-1.7, 1.15, 0.1, 0.1]], 10)); m.paint(DARK).at(3.0, 1.15, s * 2.3, () => m.cyl(0.44, 0.43, 0.5, 12), 0, 0, Math.PI / 2); for (let i = 0; i < 3; i++) m.bar([1.4 - i * 0.7, 1.5, s * 2.3], [1.2 - i * 0.7, 2.05, s * 2.3], 0.03, 4); m.paint(TOP); wing(m, [-3.4, -4.4, 1.5, s * 0.1, 0.1], [-3.8, -4.5, 1.6, s * 1.9, 0.06]); m.paint(MARK).at(-0.1, 1.64, s * 3.3, () => m.box(0.5, 0.02, 0.4)); m.paint(s > 0 ? lampG : lampR).at(0, 1.56, s * 3.95, () => m.ball(0.07, 6, 4)); });
    m.paint(TOP); wing(m, [-3.0, -4.3, 1.5, -0.03, 0.1], [-3.9, -4.6, 2.9, 0.03, 0.06]); m.paint(EYE).at(3.95, 1.45, 0, () => m.box(0.5, 0.16, 0.5, 0.06)); prop(m, -4.58, 1.4, 0, 0.8, 3); both((s) => { flap(m, s, [-0.62, 1.55, 0.9, 0.4], [-0.55, 1.55, 3.7, 0.36]); flap(m, s, [-4.1, 1.51, 0.3, 0.32], [-4.24, 1.6, 1.8, 0.28], 0.04); }); gear(m, 2.9, -0.8, 1.0, 1.0); hook(m, -2.4, 1.1);
  },
  subhunter(m) {
    m.paint(TOP); body(m, [[4.4, 1.3, 0.3, 0.3, 3], [3.8, 1.35, 0.7, 0.62, 3.2], [2.0, 1.42, 0.85, 0.78, 3.4], [0.2, 1.42, 0.8, 0.72, 3.2], [-1.2, 1.55, 0.36, 0.34, 2.6], [-3.4, 1.65, 0.17, 0.17], [-5.7, 1.7, 0.1, 0.1]], 14); m.paint(EYE).at(4.2, 1.45, 0, () => m.box(0.5, 0.4, 0.95, 0.1)); m.paint(DARK).at(2.2, 0.62, 0, () => m.cyl(0.55, 0.5, 0.22, 16));
    both((s) => { m.paint(TOP); wing(m, [1.5, 0.3, 2.0, s * 0.3, 0.2], [1.2, 0.35, 2.05, s * 3.6, 0.14]); m.at(0.75, 1.9, s * 3.7, () => { const N = 24, R = 1.12; for (let i = 0; i < N; i++) { const a = (i / N) * 6.2832, b = ((i + 1) / N) * 6.2832, p = (r: number, y: number, t: number): V3 => [Math.cos(t) * r, y, Math.sin(t) * r]; m.quad(p(R, 0, a), p(R, 0, b), p(R, 0.34, b), p(R, 0.34, a)); m.quad(p(R, 0.34, a), p(R, 0.34, b), p(R - 0.12, 0.38, b), p(R - 0.12, 0.38, a)); } m.paint(DARK).cyl(0.2, 0.15, 0.4, 8);  }); for (let i = 0; i < 3; i++) m.paint(STORE).bar([1.7 - i * 0.8, 0.88, s * 0.98], [1.1 - i * 0.8, 0.88, s * 0.98], 0.12, 7); m.paint(TOP); wing(m, [-4.7, -5.6, 1.7, s * 0.08, 0.08], [-5.0, -5.7, 2.3, s * 1.0, 0.05]); m.paint(s > 0 ? lampG : lampR).at(0.75, 2.0, s * 4.85, () => m.ball(0.07, 6, 4)); }); both((s) => fan(m, 0.75, 2.1, s * 3.7, 1.05, 4, 0.2)); gear(m, 3.2, 0.3, 0.8, 0.9); hook(m, -1.0, 1.4);
  },
  swarm(m) {
    m.paint(BELLY).at(0, 0.42, 0, () => m.box(6.4, 0.3, 7.8, 0.06)); m.paint(DARK); for (const x of [-2.4, 2.4]) for (const z of [-3, 3]) m.at(x, 0.2, z - 0.1, () => m.cyl(0.2, 0.2, 0.2, 9), Math.PI / 2);
    for (let i = 0; i < 12; i++) { const x = 1.6 - Math.floor(i / 6) * 3.1, z = -3.2 + (i % 6) * 1.28; m.paint({ ...TOP, tag: 20 + i }); m.at(x, 0.95, z, () => { m.bar([1.2, 0, 0], [-1.1, 0, 0], 0.14, 7); m.at(1.2, 0, 0, () => m.cyl(0.14, 0.02, 0.4, 7), 0, 0, -Math.PI / 2); wing(m, [0.3, -0.9, 0.02, 0.05, 0.05], [-0.4, -1.0, 0.02, 0.58, 0.03]); wing(m, [0.3, -0.9, 0.02, -0.05, 0.05], [-0.4, -1.0, 0.02, -0.58, 0.03]); wing(m, [-0.7, -1.1, 0.05, -0.02, 0.05], [-0.95, -1.2, 0.5, 0.02, 0.03]); m.paint({ ...DARK, tag: 20 + i }).bar([0.2, -0.38, 0], [0.2, 0, 0], 0.05, 5).bar([-0.6, -0.38, 0], [-0.6, 0, 0], 0.05, 5); }); }
  },
};
/** Where the wing folds, metres from the centre line. 0 = does not fold. */
export const HINGE: Record<DroneTypeId, { z: number; y: number }> = { scout: { z: 3.78, y: 1.76 }, interceptor: { z: 0, y: 0 }, lifter: { z: 0, y: 0 }, relay: { z: 0, y: 0 }, strike: { z: 0, y: 0 }, jammer: { z: 0, y: 0 }, subhunter: { z: 0, y: 0 }, swarm: { z: 0, y: 0 } };
export const DRONE_TYPES = Object.keys(BUILD) as DroneTypeId[];
const cache = new Map<DroneTypeId, THREE.BufferGeometry>();
export function airframeGeometry(type: DroneTypeId): THREE.BufferGeometry { let g = cache.get(type); if (!g) { const m = new Mesher(); BUILD[type](m); g = m.build(true); cache.set(type, g); } return g; }

export function towRobot(): THREE.BufferGeometry {
  const m = new Mesher(); m.paint({ color: 0xa38a43, rough: 0.65 }).at(0, 0.42, 0, () => m.box(1.9, 0.42, 1.3, 0.1)); m.paint(DARK).at(0, 0.68, 0, () => m.box(1.2, 0.14, 0.9, 0.04)); for (const x of [-0.62, 0.62]) for (const s of [-1, 1]) m.at(x, 0.24, s * 0.68 - 0.1, () => m.cyl(0.24, 0.24, 0.2, 10), Math.PI / 2); m.paint(METAL).at(-1.15, 0.34, 0, () => m.box(0.55, 0.12, 0.5, 0.03)); m.paint({ color: 0xffb648, glow: 2.2 }).at(0.55, 0.82, 0, () => m.cyl(0.09, 0.07, 0.16, 8)); return m.build();
}
