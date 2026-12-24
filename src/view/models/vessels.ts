import * as THREE from 'three';
import type { ActorKind } from '../../sim/types.ts';
import { Mesher, type Paint } from './mesher.ts';

/** Other traffic, seen from kilometres away: right size, right outline, few triangles. Waterline at y = 0. */
type V3 = [number, number, number];
const RUST: Paint = { color: 0x6b3a2c, rough: 0.85 }, WHITE: Paint = { color: 0xc3c6c1, rough: 0.7 }, GREY: Paint = { color: 0x5c666a, rough: 0.75 }, DARK: Paint = { color: 0x22282a, rough: 0.6 }, BLUE: Paint = { color: 0x2d4a5c, rough: 0.75 };
function hull(m: Mesher, L: number, B: number, free: number, p: Paint, sheer = 1.4): void {
  const rows: V3[][] = []; for (let i = 0; i <= 12; i++) { const t = i / 12, x = -L / 2 + t * L, w = (B / 2) * (t > 0.7 ? Math.pow(Math.max(0, 1 - (t - 0.7) / 0.3), 0.6) : t < 0.08 ? 0.82 + t * 2.2 : 1) + 0.05, y = free * (1 + (t > 0.75 ? ((t - 0.75) / 0.25) ** 2 * sheer * 0.4 : 0)); rows.push([[x, y, -w], [x, y, w], [x + (t - 0.5) * 0.02 * L * 0, 0, w * 0.93], [x, -3, w * 0.8], [x, -3, -w * 0.8], [x, 0, -w * 0.93]]); }
  m.paint(p).loft(rows);
}
const BUILD: Partial<Record<ActorKind, (m: Mesher) => void>> = {
  freighter(m) { hull(m, 130, 20, 8, RUST); m.paint(WHITE).at(-50, 16, 0, () => m.box(14, 16, 17, 0.3)); m.at(-50, 25.5, 0, () => m.box(8, 3, 20, 0.3)); m.paint(DARK).at(-46, 25.4, 0, () => m.box(0.4, 1.4, 17)); m.paint(BLUE).at(-55, 28, 0, () => m.box(4, 6, 5, 0.4)); const box = [0x7a4b33, 0x3f5a63, 0x86806a, 0x4c5a44, 0x6d2f2a]; for (let i = 0; i < 6; i++) for (let k = 0; k < 2; k++) m.paint({ color: box[(i * 3 + k) % 5]!, rough: 0.85 }).at(-34 + i * 14, 10.5 + k * 2.7, 0, () => m.box(12.4, 2.6, 16)); m.paint(GREY).bar([56, 9, 0], [56, 24, 0], 0.4, 6); },
  trawler(m) { hull(m, 34, 9, 3.6, BLUE, 2.4); m.paint(WHITE).at(4, 6.2, 0, () => m.box(8, 5, 6.4, 0.2)); m.paint(DARK).at(7.9, 7.4, 0, () => m.box(0.2, 1.2, 5.4)); m.paint(GREY).bar([-6, 3.6, 0], [-6, 15, 0], 0.18, 6).bar([-14, 3.6, -3], [-14, 11, -3], 0.2, 6).bar([-14, 3.6, 3], [-14, 11, 3], 0.2, 6).bar([-14, 11, -3], [-14, 11, 3], 0.2, 6).bar([-6, 14, 0], [-14, 9, 0], 0.08, 4); },
  liner(m) { hull(m, 210, 30, 14, WHITE); for (let i = 0; i < 5; i++) m.paint(i % 2 ? GREY : WHITE).at(-6 - i * 2, 15.6 + i * 3.2, 0, () => m.box(150 - i * 14, 3.1, 28 - i * 1.5, 0.2)); m.paint(BLUE).at(-40, 36, 0, () => m.box(12, 9, 8, 0.8)); },
  yacht(m) { hull(m, 26, 6, 2.4, WHITE, 2); m.paint(WHITE).at(-1, 3.6, 0, () => m.box(11, 2.2, 4.6, 0.4)); m.paint(DARK).at(-1, 3.8, 0, () => m.box(11.1, 0.8, 4.7)); m.paint(GREY).bar([-1, 4.6, 0], [-1, 9, 0], 0.08, 5); },
  corvette(m) { hull(m, 92, 12, 5.6, GREY, 2); m.paint(GREY).prism([[22, -4.6], [27, 0], [22, 4.6], [-14, 5.2], [-14, -5.2]], 5.6, 13, true, false, 0.18); m.prism([[8, -2], [8, 2], [0, 2], [0, -2]], 13, 24, true, false, 0.55); m.paint(DARK).prism([[21, -4.0], [24.4, 0], [21, 4.0], [18, 4.2], [18, -4.2]], 9.6, 10.8, false, false, 0.12); m.paint(GREY).at(34, 7.2, 0, () => m.box(4, 2, 3, 0.5)); m.bar([35, 7.6, 0], [41, 8.6, 0], 0.16, 6); m.at(-24, 7.4, 0, () => m.box(12, 3.4, 9, 0.5)); },
  survivors(m) { m.paint({ color: 0xc8542a, rough: 0.9 }); const N = 14; for (let i = 0; i < N; i++) { const a = (i / N) * 6.2832, b = ((i + 1) / N) * 6.2832; m.bar([Math.cos(a) * 2, 0.4, Math.sin(a) * 2], [Math.cos(b) * 2, 0.4, Math.sin(b) * 2], 0.45, 7); } m.cyl(1.7, 0.1, 1.9, 10); },
  submarine(m) { m.paint(DARK).at(0, -1.4, 0, () => m.bar([-34, 0, 0], [30, 0, 0], 2.4, 12)); m.at(6, 2.4, 0, () => m.box(8, 3.4, 1.8, 0.7)); },
};
/** Aircraft of others: a plain dart in dull paint, sized by kind. */
const AIR: Partial<Record<ActorKind, [number, number, number]>> = { recon: [7, 14, 0x55605c], loiter: [3.4, 2.6, 0x3f4642], bomber: [11, 9, 0x3c4240], raider: [8, 6, 0x3c4240], jamDrone: [8, 11, 0x4a4f46], surveyDrone: [6, 12, 0xb9642e], airliner: [58, 54, 0xc5c9c8] };
const cache = new Map<ActorKind, THREE.BufferGeometry>();
export function vesselGeometry(kind: ActorKind): THREE.BufferGeometry {
  let g = cache.get(kind); if (g) return g; const m = new Mesher(), a = AIR[kind];
  if (a) { const [L, S, col] = a, r = L * 0.06; m.paint({ color: col, rough: 0.7 }).bar([-L / 2, 0, 0], [L * 0.32, 0, 0], r, 10, r); m.at(L * 0.32, 0, 0, () => m.cyl(r, 0.02, L * 0.18, 10), 0, 0, -Math.PI / 2); for (const s of [-1, 1]) { const w = S < L ? L * 0.45 : L * 0.16; m.prism([[L * 0.12, s * r * 0.5], [L * 0.12 - w, s * r * 0.5], [-L * 0.12 - w * 0.35, s * S * 0.5], [L * 0.02 - w * 0.25, s * S * 0.5]], -0.012 * L, 0.012 * L); m.prism([[-L * 0.36, 0], [-L * 0.5, 0], [-L * 0.52, s * S * 0.17], [-L * 0.43, s * S * 0.17]], 0, 0.014 * L); } m.at(-L * 0.44, L * 0.07, 0, () => m.box(L * 0.1, L * 0.14, 0.012 * L)); }
  else (BUILD[kind] ?? BUILD.trawler!)(m); g = m.build(); cache.set(kind, g); return g;
}
export const isAir = (k: ActorKind): boolean => k in AIR;
