import * as THREE from 'three';
import { CATS, DECK, ISLAND, LIFTS, MOUNTS, STRIP } from '../../sim/data/layout.ts';
import type { LiftId } from '../../sim/types.ts';
import { HANGAR_DROP, LAYER_ISLAND } from '../bridge/plan.ts';
import { Mesher, type Paint } from '../models/mesher.ts';
import { surfaceMaterial, type SurfaceMaterial } from '../models/surface.ts';
import { DECK_L, DECK_W, paintDeck } from './deckpaint.ts';

type V3 = [number, number, number];
const HULL: Paint = { color: 0x5d676b, rough: 0.72, metal: 0.12 }, DARK: Paint = { color: 0x2b3133, rough: 0.8, metal: 0.1 }, BOOT: Paint = { color: 0x1a1c1d, rough: 0.8 }, RED: Paint = { color: 0x4a2520, rough: 0.9 }, RAIL: Paint = { color: 0x7d8788, rough: 0.5, metal: 0.4 }, UPPER: Paint = { color: 0x737d80, rough: 0.7, metal: 0.1 }, GLASS: Paint = { color: 0x0c1215, rough: 0.12, metal: 0.4 };

/** Port and starboard edge of the flight deck at a station along the ship. */
function edges(x: number): [number, number] {
  let lo = 0, hi = 0; const o = DECK.outline; for (let i = 0; i < o.length; i++) { const a = o[i]!, b = o[(i + 1) % o.length]!; if ((a[0] - x) * (b[0] - x) > 0 || a[0] === b[0]) continue; const y = a[1] + ((x - a[0]) / (b[0] - a[0])) * (b[1] - a[1]); lo = Math.min(lo, y); hi = Math.max(hi, y); } return [lo, hi];
}
const waterline = (x: number): number => (x > 34 ? 17 * Math.pow(Math.max(0, 1 - Math.pow((x - 34) / 75, 2.3)), 0.8) + 0.12 : x < -72 ? 17 - 3.2 * Math.pow((-72 - x) / 38, 2) : 17);

function hull(m: Mesher): void {
  const xs: number[] = []; for (let x = DECK.x0 + 0.1; x < DECK.x1; x += x > 58 || x < -92 ? 3.2 : 8) xs.push(x); xs.push(DECK.x1 - 0.1); const H = DECK.height;
  const side = (s: -1 | 1): void => {
    const row = (x: number): V3[] => { const [p, q] = edges(x), e = Math.abs(s < 0 ? p : q), w = waterline(x), fore = x > 44 ? (x - 44) / 66 : 0, up = Math.min(e - 0.4, w + (e - w) * 0.62), rake = (y: number): number => x + fore * fore * y * 0.02; return [[x, 0, s * e], [x, -1.5, s * e], [rake(-6), -6.2, s * up], [rake(-10), -10.2, s * (w * 1.035 + 0.35)], [rake(-14), -H + 1.1, s * w], [rake(-16), -H - 0.7, s * w], [rake(-16), -H - 3, s * w * 0.96]]; };
    const R = xs.map(row), paints = [DARK, HULL, HULL, HULL, BOOT, RED];
    for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < 6; j++) { m.paint(paints[j]!); const a = R[i]![j]!, b = R[i + 1]![j]!, c = R[i + 1]![j + 1]!, d = R[i]![j + 1]!; if (s > 0) m.quad(d, c, b, a); else m.quad(a, b, c, d); }
    m.paint(HULL); const A = R[0]!, Z = R[R.length - 1]!; for (let j = 0; j < 6; j++) { const a = A[j]!, d = A[j + 1]!, a0: V3 = [a[0], a[1], 0], d0: V3 = [d[0], d[1], 0], z = Z[j]!, y = Z[j + 1]!, z0: V3 = [z[0], z[1], 0], y0: V3 = [y[0], y[1], 0]; m.quad(a0, a, d, d0); m.quad(z, z0, y0, y); }
  };
  side(-1); side(1);
  // Deck-edge walkway with a safety net frame, both sides, where the edge runs nearly straight.
  for (const s of [-1, 1] as const) for (let x = DECK.x0 + 6; x < DECK.x1 - 8; x += 7) {
    if (s > 0 && x > ISLAND.x0 - 12 && x < ISLAND.x1 + 8) continue; const k = s < 0 ? 0 : 1; if (Math.abs(edges(x)[k] - edges(x + 6.7)[k]) > 1) continue; const e = Math.abs(edges(x + 3.5)[k]) + 0.05; m.paint(DARK).slab(x, -1.35, s * e, x + 6.7, -1.25, s * (e + 1.3)); m.paint(RAIL).bar([x, -0.35, s * (e + 1.3)], [x + 6.7, -0.35, s * (e + 1.3)], 0.035, 4).bar([x, -1.3, s * (e + 1.3)], [x, -0.35, s * (e + 1.3)], 0.03, 4);
  }
  // Hangar side openings, scuttles, bilge keels of nothing: just enough scale on the flanks.
  for (const s of [-1, 1]) for (let x = -86; x < 56; x += 9) { m.paint(BOOT).at(x, -8.1, s * (17.9), () => m.box(1.1, 0.7, 0.5)); }
  // Wire engines and landing aids beside the strip.
  for (const [a, o] of [[STRIP.touchdown + 26, -10.5]] as const) { const dx = STRIP.to.x - STRIP.from.x, dy = STRIP.to.y - STRIP.from.y, l = Math.hypot(dx, dy); m.paint(DARK).at(STRIP.from.x + (dx / l) * a - (dy / l) * o, 0.6, STRIP.from.y + (dy / l) * a + (dx / l) * o, () => { m.box(1.2, 1.2, 2.6, 0.08); m.paint({ color: 0xffc36b, glow: 2.4 }); for (let i = -2; i <= 2; i++) m.at(-0.62, 0.25, i * 0.42, () => m.box(0.05, 0.3, 0.3)); }); }
}

/** Mounts, as simple shapes. Their aim is animated by the weapons view later. */
function mounts(m: Mesher): void {
  for (const d of MOUNTS) m.at(d.x, d.z, d.y, () => {
    const s = Math.sign(d.y) || 1; m.paint(DARK);
    if (d.kind === 'gun') { m.at(0, -1.9, s * 1.6, () => m.cyl(1.3, 2.3, 1.7, 14)); m.paint(UPPER).at(0, -0.2, s * 1.6, () => m.cyl(1.15, 1.0, 1.3, 14)); m.at(0, 0.7, s * 1.6, () => { m.box(1.3, 1.1, 1.5, 0.15); m.paint(DARK).bar([0, 0.1, s * 0.6], [0, 0.25, s * 2.7], 0.11, 8); }); }
    else if (d.kind === 'swarm') m.at(0, -0.3, s * 1.2, () => { m.paint(UPPER).box(3.6, 2.2, 1.9, 0.12); m.paint(BOOT); for (let i = 0; i < 12; i++) m.at(-1.32 + (i % 4) * 0.88, -0.62 + Math.floor(i / 4) * 0.62, s * 0.96, () => m.cyl(0.21, 0.21, 0.03, 8), Math.PI / 2); });
    else if (d.kind === 'sam') m.at(0, 0.06, 0, () => { m.paint(UPPER).box(6, 0.12, 4, 0.03); m.paint(DARK); for (let i = 0; i < 16; i++) m.at(-2.3 + (i % 4) * 1.5, 0.08, -1.35 + Math.floor(i / 4) * 0.9, () => m.box(1.15, 0.06, 0.7, 0.02)); });
    else if (d.kind === 'rail') { m.paint(UPPER).at(-3, 0, 0, () => m.box(6, 1.2, 1.6, 0.2)); m.paint(DARK).at(1.5, 0.1, 0, () => m.box(4.5, 0.55, 0.7, 0.08)); }
  });
}

/** The island as others see it. The bridge itself is inside it, so bridge cameras never draw this. */
function island(m: Mesher): void {
  // Drawn around its own aft wall at x = 2 and put where the layout has it.
  m.at(ISLAND.x0 - 2, 0, 0, () => islandAt2(m));
}
function islandAt2(m: Mesher): void {
  const { y0, y1 } = ISLAND, x0 = 2, x1 = 2 + ISLAND.x1 - ISLAND.x0; m.paint(UPPER);
  m.prism([[x0, y0 + 1], [x0 + 1.5, y0], [x1 - 1.5, y0], [x1, y0 + 1], [x1, y1], [x0, y1]], 0, 7.1, true, false); m.paint(GLASS).prism([[7.6, 20.6], [9.8, 18.4], [18.2, 18.4], [20.4, 20.6], [20.4, 25.6], [7.6, 25.6]], 7.1, 10.2, false, false);
  m.paint(UPPER).prism([[7, 20.2], [9.5, 17.9], [18.5, 17.9], [21, 20.2], [21, 26], [7, 26]], 10.1, 10.9); m.slab(2, 7.1, 24, 26, 9.4, 27, 0.1); m.slab(9, 10.9, 20.5, 19, 14.2, 25.6, 0.2); m.paint(GLASS).slab(9.6, 12, 20.4, 18.4, 13.2, 20.5); m.paint(UPPER).slab(11, 14.2, 21, 17, 17, 25, 0.2);
  m.paint(DARK).bar([12, 17, 23], [12, 30, 23], 0.42, 8, 0.2).bar([12, 24, 20.6], [12, 24, 25.4], 0.12, 6).bar([12, 27, 21.6], [12, 27, 24.4], 0.09, 6); m.slab(4, 9.4, 24.6, 8, 14, 26.6, 0.4); m.paint(UPPER).at(21, 12.6, 24, () => m.ball(1.7, 14, 9));
  m.paint(RAIL); for (const y of [7.6, 8.1]) m.pipe([[2.2, y, 18.8], [25.8, y, 18.8]], 0.03, 4);
}

export interface ShipModel { group: THREE.Group; lifts: Record<LiftId, THREE.Mesh>; deckMaterial: THREE.MeshStandardMaterial; metal: SurfaceMaterial; shuttles: THREE.InstancedMesh }
export function buildShip(low: boolean, maxTex: number): ShipModel {
  const group = new THREE.Group(), tex = paintDeck(low, maxTex);
  const deckMaterial = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.93, metalness: 0.02 });
  // The stencil face may arrive a moment later than the first frame: paint again once it is here.
  void document.fonts.load('40px "Saira Stencil One"').then(() => { deckMaterial.map = paintDeck(low, maxTex); tex.dispose(); });
  const shape = new THREE.Shape(); DECK.outline.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y))); shape.closePath();
  const rect = (L: { x: number; y: number; l: number; w: number }): THREE.Path => { const p = new THREE.Path(), a = L.x - L.l / 2, b = L.x + L.l / 2, c = L.y - L.w / 2, d = L.y + L.w / 2; p.moveTo(a, c); p.lineTo(a, d); p.lineTo(b, d); p.lineTo(b, c); p.closePath(); return p; };
  shape.holes.push(rect(LIFTS.L1), rect(LIFTS.L2));
  const flat = (g: THREE.BufferGeometry): THREE.BufferGeometry => { const p = g.getAttribute('position') as THREE.BufferAttribute, uv = new Float32Array(p.count * 2), n = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); uv[i * 2] = (x - DECK.x0) / DECK_L; uv[i * 2 + 1] = (y - DECK.y0) / DECK_W; p.setXYZ(i, x, 0, y); n[i * 3 + 1] = 1; } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); const ix = g.getIndex()!; for (let i = 0; i < ix.count; i += 3) { const b = ix.getX(i + 1), c = ix.getX(i + 2); ix.setX(i + 1, c); ix.setX(i + 2, b); } g.computeBoundingSphere(); return g; };
  const deck = new THREE.Mesh(flat(new THREE.ShapeGeometry(shape)), deckMaterial); deck.receiveShadow = true; deck.name = 'deck'; group.add(deck);

  const metal = surfaceMaterial({ wear: 0.6, scale: 0.05, streaks: 0.7, side: THREE.DoubleSide }), m = new Mesher(); hull(m); mounts(m);
  // Lift wells: four walls and a dark floor.
  for (const L of Object.values(LIFTS)) { const a = L.x - L.l / 2, b = L.x + L.l / 2, c = L.y - L.w / 2, d = L.y + L.w / 2, f = -HANGAR_DROP - 0.4; m.paint(DARK).quad([a, f, c], [b, f, c], [b, 0, c], [a, 0, c]).quad([b, f, d], [a, f, d], [a, 0, d], [b, 0, d]).quad([a, f, d], [a, f, c], [a, 0, c], [a, 0, d]).quad([b, f, c], [b, f, d], [b, 0, d], [b, 0, c]); m.paint(BOOT).quad([a, f, d], [b, f, d], [b, f, c], [a, f, c]); }
  const body = new THREE.Mesh(m.build(), metal); body.castShadow = body.receiveShadow = true; body.name = 'hull'; group.add(body);
  const im = new Mesher(); island(im); const isl = new THREE.Mesh(im.build(), metal); isl.castShadow = isl.receiveShadow = true; isl.layers.set(LAYER_ISLAND); isl.name = 'island'; group.add(isl);

  const lifts = {} as Record<LiftId, THREE.Mesh>;
  for (const [id, L] of Object.entries(LIFTS) as [LiftId, (typeof LIFTS)[LiftId]][]) {
    const g = new THREE.PlaneGeometry(L.l - 0.16, L.w - 0.16); g.translate(L.x, L.y, 0); const plate = new THREE.Mesh(flat(g), deckMaterial); plate.receiveShadow = true;
    const e = new Mesher(); e.paint(DARK).at(L.x, -0.36, L.y, () => e.box(L.l - 0.16, 0.7, L.w - 0.16)); const under = new THREE.Mesh(e.build(), metal); under.receiveShadow = true; plate.add(under); plate.name = id; lifts[id] = plate; group.add(plate);
  }
  const sh = new Mesher(); sh.paint({ color: 0x8e9696, rough: 0.4, metal: 0.6 }).at(0, 0.12, 0, () => sh.box(1.9, 0.24, 0.5, 0.06)); const shuttles = new THREE.InstancedMesh(sh.build(), metal, 2); shuttles.frustumCulled = false; group.add(shuttles);
  void CATS; return { group, lifts, deckMaterial, metal, shuttles };
}
