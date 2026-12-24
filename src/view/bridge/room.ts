import * as THREE from 'three';
import { Mesher, type Paint } from '../models/mesher.ts';
import { surfaceMaterial, type SurfaceMaterial } from '../models/surface.ts';
import { BOARD, ROOM, TABLE, WARN } from './plan.ts';

type P2 = [number, number]; type V3 = [number, number, number];

export const PAINT = {
  wall: { color: 0x79827f, rough: 0.78 }, wallLow: { color: 0x4a5355, rough: 0.8 }, ceiling: { color: 0x474f50, rough: 0.9 },
  rubber: { color: 0x25292a, rough: 0.96 }, deckPlate: { color: 0x2d3334, rough: 0.7, metal: 0.25 },
  console: { color: 0x3f484a, rough: 0.6, metal: 0.1 }, consoleDark: { color: 0x1d2223, rough: 0.7 }, edge: { color: 0x8c9594, rough: 0.42, metal: 0.55 },
  rail: { color: 0x9aa3a2, rough: 0.35, metal: 0.7 }, black: { color: 0x101314, rough: 0.55 }, cable: { color: 0x15191a, rough: 0.85 }, brass: { color: 0x9b7d43, rough: 0.4, metal: 0.8 },
  nosing: { color: 0x9c8440, rough: 0.8 }, red: { color: 0x7d2c22, rough: 0.55 }, white: { color: 0xb9beba, rough: 0.7 }, canvas: { color: 0x3b4238, rough: 0.95 },
  lamp: { color: 0xfff1dc, rough: 0.4, glow: 1, tag: 1 }, strip: { color: 0xe0a33c, rough: 0.5, glow: 1, tag: 2 },
} satisfies Record<string, Paint>;

/** Outward normal (away from the room) of each glass pane, in x, z. */
function outward(a: P2, b: P2): P2 { const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); return [dz / l, -dx / l]; }
/** The glass line pushed out by `d`, corners mitred, so the raked panes meet cleanly. */
export function glassLine(d: number): P2[] {
  const g = ROOM.glass, n = g.length;
  return g.map((p, i) => {
    const a = i > 0 ? outward(g[i - 1]!, p) : null, b = i < n - 1 ? outward(p, g[i + 1]!) : null;
    if (!a || !b) { const o = (a ?? b)!; return [p[0] + o[0] * d, p[1] + o[1] * d]; }
    const mx = a[0] + b[0], mz = a[1] + b[1], k = (2 * d) / (mx * mx + mz * mz); return [p[0] + mx * k, p[1] + mz * k];
  });
}
/** Distance the glass leans out at a height. */
export const lean = (y: number): number => (ROOM.rake * (y - 0.34)) / (ROOM.head - 0.34);
const mix = (a: P2, b: P2, t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const at = (p: P2, y: number): V3 => [p[0], y, p[1]];

/** Panes per side of the glass line: two extra mullions on the long port side. */
const PANES = [1, 1, 3, 1, 1];

function shell(m: Mesher): void {
  const R = ROOM, floor = glassLine(0.02).map((p) => [p[0], p[1]] as P2); floor.push([5.72, R.back], [-5.72, R.back]);
  // Pit floor in worn plate, with a lighter walkway mat behind the stations.
  m.paint(PAINT.deckPlate).prism(floor, R.pit - 0.08, R.pit); m.paint(PAINT.rubber).slab(-3.3, R.pit, -2.05, 3.3, R.pit + 0.012, -1.32); m.slab(-4.45, R.pit, -1.3, -3.45, R.pit + 0.012, 2.6); m.slab(3.45, R.pit, -1.3, 4.45, R.pit + 0.012, 2.6);
  // Command platform.
  const X = R.platform.x, z0 = R.platform.z0, plat: P2[] = [[-X, z0 + 0.5], [-X + 0.5, z0], [X - 0.5, z0], [X, z0 + 0.5], [X, R.back], [-X, R.back]];
  m.paint(PAINT.wallLow).prism(plat, R.pit, -0.03, false, false); m.paint(PAINT.rubber).prism(plat, -0.03, 0, true, false);
  m.paint(PAINT.edge); for (let i = 0; i < 4; i++) { const a = plat[(i + 5) % 6]!, b = plat[i]!; if (i > 0) m.bar(at(a, 0.004), at(b, 0.004), 0.016, 4); }
  m.bar(at(plat[3]!, 0.004), at(plat[4]!, 0.004), 0.016, 4).bar(at(plat[0]!, 0.004), at(plat[5]!, 0.004), 0.016, 4);
  // Steps down on both sides.
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
    const y = -0.19 * (i + 1), x = s * (X + 0.13 + i * 0.26); m.paint(PAINT.deckPlate).at(x, y - 0.02, -0.12, () => m.box(0.27, 0.04, 1.1, 0.008)); m.paint(PAINT.nosing).at(x + s * 0.12, y + 0.002, -0.12, () => m.box(0.035, 0.006, 1.06));
    m.paint(PAINT.wallLow).at(s * (X + 0.4), -0.5, 0.45, () => m.box(0.75, 0.5, 0.03)).at(s * (X + 0.4), -0.5, -0.69, () => m.box(0.75, 0.5, 0.03));
  }
  // Walls under the glass, window frames and mullions.
  const bot = glassLine(lean(R.pit) * 0.3);
  for (let i = 0; i < R.glass.length - 1; i++) {
    const sill = R.sill[i]!, A = bot[i]!, B = bot[i + 1]!, S = glassLine(lean(sill)), a = S[i]!, b = S[i + 1]!, n = outward(R.glass[i]!, R.glass[i + 1]!);
    m.paint(PAINT.wall).quad(at(A, R.pit), at(B, R.pit), at(b, sill - 0.05), at(a, sill - 0.05)); m.paint(PAINT.edge).quad(at(a, sill - 0.05), at(b, sill - 0.05), at(b, sill), at(a, sill));
    const o = 0.16; m.paint(PAINT.wallLow).quad(at(a, sill), at(b, sill), [b[0] + n[0] * o, sill - 0.02, b[1] + n[1] * o], [a[0] + n[0] * o, sill - 0.02, a[1] + n[1] * o]);
    // Kick plate and a heater duct along the foot of the wall.
    m.paint(PAINT.wallLow).bar([A[0] - n[0] * 0.07, R.pit + 0.09, A[1] - n[1] * 0.07], [B[0] - n[0] * 0.07, R.pit + 0.09, B[1] - n[1] * 0.07], 0.055, 8);
  }
  const top = glassLine(lean(R.head));
  for (let i = 0; i < R.glass.length - 1; i++) {
    const k = PANES[i]!, sill = R.sill[i]!, S = glassLine(lean(sill));
    for (let j = 0; j <= k; j++) {
      if (j === 0 && i > 0) continue; const next = j === k && i < R.sill.length - 1 ? R.sill[i + 1]! : sill, lo = Math.min(sill, next), L = j === k ? glassLine(lean(lo))[i + 1]! : mix(S[i]!, S[i + 1]!, j / k), H = mix(top[i]!, top[i + 1]!, j / k);
      m.paint(PAINT.wallLow).bar(at(L, lo), at(H, R.head), 0.034, 6); m.paint(PAINT.black).bar([L[0] * 0.992, lo, L[1] * 0.992], [H[0] * 0.992, R.head, H[1] * 0.992], 0.012, 4);
    }
    // Steps in the sill between tall and low panes.
    m.paint(PAINT.edge).bar(at(S[i]!, sill), at(S[i + 1]!, sill), 0.022, 6).bar(at(top[i]!, R.head), at(top[i + 1]!, R.head), 0.03, 6);
  }
  // Deep header over the glass, then the ceiling.
  const inner = glassLine(-0.22), C = R.ceiling;
  for (let i = 0; i < R.glass.length - 1; i++) {
    m.paint(PAINT.wallLow).quad(at(top[i]!, R.head), at(top[i + 1]!, R.head), at(inner[i + 1]!, R.head + 0.1), at(inner[i]!, R.head + 0.1)); m.paint(PAINT.ceiling).quad(at(inner[i]!, R.head + 0.1), at(inner[i + 1]!, R.head + 0.1), at(inner[i + 1]!, C), at(inner[i]!, C));
    const p = inner[i]!, q = inner[i + 1]!; m.paint(PAINT.cable).bar(at(mix(p, q, 0.02), R.head + 0.17), at(mix(p, q, 0.98), R.head + 0.17), 0.018, 5).bar(at(mix(p, q, 0.02), R.head + 0.22), at(mix(p, q, 0.98), R.head + 0.22), 0.012, 5);
  }
  const ceil = glassLine(-0.2); ceil.push([5.75, 1.3], [5.75, R.back], [-5.75, R.back], [-5.75, 1.3]);
  m.paint(PAINT.ceiling).prism(ceil, C, C + 0.05);
  // Beams and cable trays under the ceiling.
  for (const x of [-4.3, -2.15, 2.15, 4.3]) m.paint(PAINT.ceiling).slab(x - 0.05, C - 0.14, -2.6, x + 0.05, C, 2.7).paint(PAINT.wallLow).slab(x - 0.09, C - 0.155, -2.6, x + 0.09, C - 0.14, 2.7);
  for (const z of [-1.55, 1.95]) { m.paint(PAINT.rail).slab(-5.4, C - 0.2, z - 0.15, 5.4, C - 0.19, z - 0.135).slab(-5.4, C - 0.2, z + 0.135, 5.4, C - 0.19, z + 0.15); for (let x = -5.2; x < 5.4; x += 0.4) m.slab(x, C - 0.2, z - 0.15, x + 0.025, C - 0.193, z + 0.15); m.paint(PAINT.cable); for (let i = 0; i < 6; i++) m.bar([-5.4, C - 0.175 + (i % 2) * 0.02, z - 0.11 + i * 0.043], [5.4, C - 0.175 + ((i + 1) % 2) * 0.02, z - 0.11 + i * 0.043], 0.014 + (i % 3) * 0.004, 5); }
  m.paint(PAINT.wall).pipe([[-5.5, C - 0.12, 0.5], [-1.9, C - 0.12, 0.5], [-1.9, C - 0.12, 2.6]], 0.045, 8); m.paint(PAINT.red).pipe([[5.5, C - 0.1, 0.9], [2.6, C - 0.1, 0.9], [2.6, C - 0.1, 2.7]], 0.028, 8);
  // Side and back walls.
  for (const s of [-1, 1]) {
    m.paint(PAINT.wall).slab(s * 5.72, R.pit, 1.35, s * 5.82, C, R.back); m.paint(PAINT.wallLow).slab(s * 5.7, R.pit, 1.35, s * 5.73, 0.2, R.back);
    m.paint(PAINT.wall).slab(s * 5.72, R.head, 1.35, s * 6.1, C, R.back);
  }
  m.paint(PAINT.wall).slab(-5.8, R.pit, R.back, 5.8, C, R.back + 0.1); m.paint(PAINT.wallLow).slab(-5.8, R.pit, R.back - 0.012, 5.8, 0.95, R.back); m.paint(PAINT.edge).slab(-5.8, 0.95, R.back - 0.018, 5.8, 0.965, R.back);
  // Watertight door in the back wall.
  m.at(-1.5, 0, R.back - 0.02, () => {
    m.paint(PAINT.wallLow).at(0, 1.02, 0, () => m.box(0.98, 2.04, 0.07, 0.03)); m.paint(PAINT.wall).at(0, 1.02, -0.045, () => m.box(0.8, 1.86, 0.05, 0.02));
    m.paint(PAINT.rail); for (const y of [0.35, 1.02, 1.7]) for (const x of [-0.36, 0.36]) m.at(x, y, -0.09, () => m.box(0.13, 0.03, 0.03, 0.006)); m.at(0.05, 1.02, -0.1, () => m.cyl(0.13, 0.13, 0.015, 14), Math.PI / 2);
  });
  // Lockers, an extinguisher, a board of notices, life jackets.
  for (let i = 0; i < 3; i++) m.paint(PAINT.console).at(1.0 + i * 0.52, 0.95, R.back - 0.19, () => { m.box(0.5, 1.9, 0.36, 0.012); m.paint(PAINT.black).at(0, 0.7, -0.183, () => m.box(0.26, 0.05, 0.004)); m.paint(PAINT.rail).at(0.19, 0, -0.19, () => m.box(0.02, 0.12, 0.02)); });
  m.paint(PAINT.red).at(0.35, 0.35, R.back - 0.1, () => m.cyl(0.075, 0.075, 0.48, 12)); m.paint(PAINT.black).at(0.35, 0.83, R.back - 0.1, () => m.cyl(0.03, 0.02, 0.09, 8));
  m.paint(PAINT.white).at(-3.3, 1.35, R.back - 0.02, () => m.box(0.9, 0.62, 0.02, 0.006));
  m.paint({ color: 0x8a4c22, rough: 0.9 }); for (let i = 0; i < 3; i++) m.at(3.15 + i * 0.34, 1.25, R.back - 0.1, () => m.box(0.28, 0.5, 0.16, 0.05));
}

/** The damage control plot stands against the aft wall, the warning panel hangs beside the overhead display. Live faces are in stations.ts. */
function boards(m: Mesher): void {
  const { x, y, z, w, h } = BOARD; m.paint(PAINT.console).at(x - 0.035, y, z, () => m.box(0.07, h + 0.1, w + 0.1, 0.015)); m.paint(PAINT.black).at(x + 0.001, y, z, () => m.box(0.006, h + 0.03, w + 0.03, 0.002));
  m.paint(PAINT.edge).at(x + 0.05, y - h / 2 - 0.05, z, () => m.box(0.13, 0.018, w + 0.06, 0.005)); m.paint({ color: 0x8a3a30, rough: 0.7 }).bar([x + 0.05, y - h / 2 - 0.036, z - 0.3], [x + 0.05, y - h / 2 - 0.036, z - 0.18], 0.006, 5).paint({ color: 0x3f6f8a, rough: 0.7 }).bar([x + 0.06, y - h / 2 - 0.036, z - 0.12], [x + 0.045, y - h / 2 - 0.036, z], 0.006, 5);
  m.paint(PAINT.black).at(x + 0.12, y + h / 2 + 0.1, z, () => m.box(0.05, 0.04, w * 0.7, 0.01)); m.bar([x, y + h / 2 + 0.08, z], [x + 0.12, y + h / 2 + 0.1, z], 0.012, 5);
  m.paint(PAINT.console).at(WARN.x, WARN.y, WARN.z, () => m.box(WARN.w + 0.06, WARN.h + 0.05, 0.07, 0.012), WARN.tilt);
}

/** Handrails along the platform edge, aft of the steps so they never cross the view of the deck. */
function rails(m: Mesher): void {
  const X = ROOM.platform.x - 0.05, h = 0.92;
  for (const s of [-1, 1]) {
    m.paint(PAINT.rail).pipe([[s * X, 0, 0.62], [s * X, h, 0.62], [s * X, h, ROOM.back]], 0.019, 7); m.bar([s * X, 0.48, 0.62], [s * X, 0.48, ROOM.back], 0.012, 6); m.bar([s * X, 0, 1.7], [s * X, h, 1.7], 0.016, 6);
  }
}

/** The table: a heavy steel desk with a glass top that is the only bright thing here. */
function table(m: Mesher): void {
  const { w, d, y, rim } = TABLE, W = w / 2 + rim, D = d / 2 + rim;
  m.paint(PAINT.consoleDark).at(0, 0.06, 0, () => m.box(w * 0.62, 0.12, d * 0.62, 0.02)); m.paint(PAINT.console).at(0, 0.42, 0, () => m.box(w * 0.7, 0.62, d * 0.66, 0.05)); m.at(0, y - 0.135, 0, () => m.box(w + rim * 1.4, 0.17, d + rim * 1.4, 0.035));
  // Rim round the glass, worn bright on the inner lip.
  const top = y + 0.012, th = 0.05;
  m.paint(PAINT.console); for (const s of [-1, 1]) { m.at(0, top - th / 2, s * (d / 2 + rim / 2), () => m.box(2 * W, th, rim, 0.014)); m.at(s * (w / 2 + rim / 2), top - th / 2, 0, () => m.box(rim, th, d, 0.014)); }
  m.paint(PAINT.edge); for (const s of [-1, 1]) { m.slab(-w / 2, y - 0.004, s * (d / 2) - 0.003, w / 2, top + 0.0015, s * (d / 2) + 0.003); m.slab(s * (w / 2) - 0.003, y - 0.004, -d / 2, s * (w / 2) + 0.003, top + 0.0015, d / 2); }
  m.paint({ color: 0x0a1114, rough: 0.25 }).slab(-w / 2, y - 0.03, -d / 2, w / 2, y - 0.004, d / 2);
  // Grab rail on the far side and ends, vents and a cable trunk to the ceiling-less floor.
  m.paint(PAINT.rail).pipe([[-W + 0.1, y - 0.06, -D - 0.055], [W - 0.1, y - 0.06, -D - 0.055]], 0.014, 7); for (const x of [-W + 0.12, 0, W - 0.12]) m.bar([x, y - 0.06, -D - 0.055], [x, y - 0.08, -D + 0.05], 0.009, 5);
  m.paint(PAINT.black); for (let i = 0; i < 9; i++) for (const s of [-1, 1]) m.at(s * w * 0.352, 0.3 + i * 0.045, 0, () => m.box(0.012, 0.018, d * 0.4));
  // Things people leave on it: phone handset, a mug, a pencil, a rolled chart.
  m.paint(PAINT.black).at(W - 0.045, top + 0.02, -0.35, () => { m.box(0.05, 0.03, 0.2, 0.012); m.at(0, 0.012, -0.08, () => m.box(0.055, 0.035, 0.05, 0.012)); m.at(0, 0.012, 0.08, () => m.box(0.055, 0.035, 0.05, 0.012)); });
}
/** The mug slides with the heel, so it is its own object. */
export function mug(): THREE.BufferGeometry {
  const m = new Mesher(); m.paint({ color: 0xa9aca4, rough: 0.35 }).cyl(0.036, 0.039, 0.085, 18, false).at(0, 0.004, 0, () => m.cyl(0.034, 0.034, 0.002, 18)); m.paint({ color: 0x1c120b, rough: 0.2 }).at(0, 0.066, 0, () => m.cyl(0.036, 0.036, 0.002, 18));
  m.paint({ color: 0xa9aca4, rough: 0.35 }).pipe([[0.036, 0.068, 0], [0.064, 0.062, 0], [0.066, 0.034, 0], [0.036, 0.022, 0]], 0.0055, 6); return m.build();
}

/** Recessed lamps in the ceiling and floor-edge strips for red-alert light. */
function lamps(m: Mesher): void {
  const C = ROOM.ceiling;
  for (const [x, z] of [[-3.3, -1.0], [3.3, -1.0], [-3.3, 1.3], [3.3, 1.3], [0, 2.3]] as P2[]) { m.paint(PAINT.black).at(x, C - 0.03, z, () => m.box(0.62, 0.06, 0.16, 0.012)); m.paint(PAINT.lamp).at(x, C - 0.063, z, () => m.box(0.54, 0.008, 0.09)); }
  const X = ROOM.platform.x; m.paint(PAINT.strip); for (const s of [-1, 1]) m.slab(s * (X + 0.002), -0.075, -0.7, s * (X + 0.008), -0.06, 0.75); m.slab(-X + 0.52, -0.075, ROOM.platform.z0 - 0.008, X - 0.52, -0.06, ROOM.platform.z0 - 0.002);
}

/** Panes: slightly tinted, a faint reflection of the room at low angles. */
export function glassPanes(): THREE.Mesh {
  const pos: number[] = [], idx: number[] = [], nor: number[] = [], top = glassLine(lean(ROOM.head));
  for (let i = 0; i < ROOM.glass.length - 1; i++) {
    const S = glassLine(lean(ROOM.sill[i]!)), a = S[i]!, b = S[i + 1]!, c = top[i + 1]!, d = top[i]!, k = pos.length / 3, y = ROOM.sill[i]!;
    pos.push(a[0], y, a[1], b[0], y, b[1], c[0], ROOM.head, c[1], d[0], ROOM.head, d[1]); idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    const u = new THREE.Vector3(b[0] - a[0], 0, b[1] - a[1]), v = new THREE.Vector3(d[0] - a[0], ROOM.head - y, d[1] - a[1]), n = u.cross(v).normalize(); for (let q = 0; q < 4; q++) nor.push(n.x, n.y, n.z);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    uniforms: { uTint: { value: 0.3 }, uGlow: { value: 1 }, uRain: { value: 0 }, uTime: { value: 0 }, uOut: { value: new THREE.Color() } },
    vertexShader: 'varying vec3 vP; varying vec3 vN; void main(){ vP = position; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vP; varying vec3 vN; uniform float uTint, uGlow, uRain, uTime; uniform vec3 uOut;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main(){
        vec3 V = normalize(cameraPosition - vP); float f = pow(1.0 - abs(dot(V, normalize(vN))), 4.0);
        // The table's light, smeared low in the glass.
        float smear = exp(-pow((vP.y - 0.62) * 2.6, 2.0)) * exp(-vP.x * vP.x * 0.05);
        vec3 c = vec3(0.010, 0.016, 0.018) + vec3(0.030, 0.040, 0.042) * smear * uGlow; float a = clamp(uTint + f * 0.35, 0.0, 0.85);
        if (uRain > 0.01) {
          // Small beads that cling and dry, and a few that gather, let go and run, pushed aft by the wind. Each is a lens: sky below, sea above.
          vec2 q = vec2(abs(vN.x) > abs(vN.z) ? vP.z : vP.x, vP.y), g = q * 34.0; vec2 id = floor(g); float r = h(id), life = fract(uTime * (0.03 + 0.05 * h(id + 7.0)) + r), size = (0.10 + 0.20 * h(id + 3.0)) * smoothstep(0.0, 0.15, life) * (1.0 - smoothstep(0.7, 1.0, life));
          vec2 p = fract(g) - 0.5 - (vec2(h(id + 1.0), h(id + 2.0)) - 0.5) * 0.5; float bead = step(1.0 - 0.42 * uRain, h(id + floor(uTime * 0.03 + r) + 11.0)) * (1.0 - smoothstep(size * 0.6, size, length(p))), lens = bead * (0.35 - p.y / max(size, 0.02) * 0.8);
          float cx = q.x * 9.0 + 0.22 * sin(q.y * 7.0 + floor(q.x * 9.0) * 2.4) + 0.10 * sin(q.y * 23.0), col = floor(cx), k = h(vec2(col, 5.0)), run = q.y * 0.55 + uTime * (0.10 + 0.32 * k) + k * 9.0, cell = floor(run), y = fract(run), x = (fract(cx) - 0.5) - (h(vec2(col, cell)) - 0.5) * 0.4, on = step(1.0 - 0.6 * uRain, h(vec2(col + 3.0, cell)));
          float head = on * (1.0 - smoothstep(0.5, 1.0, length(vec2(x / 0.065, (y - 0.10) / 0.012)))), trail = on * (1.0 - smoothstep(0.012, 0.035, abs(x))) * smoothstep(0.10, 0.13, y) * (1.0 - smoothstep(0.13, 0.75, y));
          float bright = max(0.0, lens) + head * 0.75 + trail * 0.16, dark = bead * max(0.0, 0.5 - lens) + head * 0.2; c += uOut * bright * 0.9 + vec3(0.022, 0.020, 0.017) * bright * uGlow; a = clamp(a + (bead * 0.42 + head * 0.55 + trail * 0.10) + dark * 0.15, 0.0, 0.9);
        }
        gl_FragColor = vec4(c, a);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, mat); mesh.renderOrder = 5; mesh.name = 'glass'; return mesh;
}

export interface Room { group: THREE.Group; material: SurfaceMaterial; glass: THREE.Mesh; lampLevel: THREE.IUniform<number>; stripLevel: THREE.IUniform<number>; /** Battery lanterns. */ batteryLevel: THREE.IUniform<number> }
export function buildRoom(extra?: (m: Mesher) => void): Room {
  const group = new THREE.Group(), m = new Mesher(), lampLevel = { value: 1 }, stripLevel = { value: 0 }, batteryLevel = { value: 0 };
  shell(m); rails(m); table(m); boards(m); lamps(m); extra?.(m);
  // Lamps and floor strips are the same mesh as the walls; `tag` picks which level drives their glow.
  // A dead lamp is a dark lamp: its cover must not go on shining in the light it throws itself.
  const material = surfaceMaterial({ wear: 0.55, scale: 0.42, streaks: 0.35, uniforms: { uLamp: lampLevel, uStrip: stripLevel, uBattery: batteryLevel }, vertexHead: 'uniform float uLamp; uniform float uStrip; uniform float uBattery;', vertexBody: 'if (aMat.w > 0.5 && aMat.w < 1.5) { float on = clamp(uLamp, 0.05, 1.0); vColor.rgb *= on; vMat.z *= uLamp / on; } else if (aMat.w > 1.5 && aMat.w < 2.5) vMat.z *= uStrip; else if (aMat.w > 2.5 && aMat.w < 3.5) vMat.z *= uBattery;', side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(m.build(), material); mesh.name = 'room'; const glass = glassPanes();
  group.add(mesh, glass); return { group, material, glass, lampLevel, stripLevel, batteryLevel };
}
