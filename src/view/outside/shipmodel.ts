import * as THREE from 'three';
import { CATS, DECK, ISLAND, LIFTS, MOUNTS, STRIP } from '../../sim/data/layout.ts';
import type { LiftId } from '../../sim/types.ts';
import { HANGAR_DROP, LAYER_ISLAND } from '../bridge/plan.ts';
import { Mesher, type Paint } from '../models/mesher.ts';
import { surfaceMaterial, type SurfaceMaterial } from '../models/surface.ts';
import type { Atmos } from './atmos.ts';
import { DECK_L, DECK_W, paintDeck } from './deckpaint.ts';
import { deckSurface } from './decksurface.ts';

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

/** The blast plate behind each catapult: length, width and hinge. The deck paint shows the same rectangle. */
export const PLATE = { l: 3.4, w: 6.8, x: (id: 'C1' | 'C2'): number => CATS[id].from.x - 7.1 };
/** Gear lashed down where nothing is ever towed: against the island, and in the corner forward of the aft park. */
function stowed(m: Mesher): void {
  const YEL: Paint = { color: 0x9a7f36, rough: 0.7 }, RUB: Paint = { color: 0x17191a, rough: 0.9 }, STEEL: Paint = { color: 0x8a9292, rough: 0.5, metal: 0.4 }, GREEN: Paint = { color: 0x4c5648, rough: 0.8 }, REDP: Paint = { color: 0x8a2f24, rough: 0.7 }, wheel = (x: number, z: number, r = 0.42): void => { m.paint(RUB).at(x, r, z - 0.15, () => m.cyl(r, r, 0.3, 12), Math.PI / 2); };
  // The crash crane, for whatever ends up where it should not.
  m.at(6, 0, 23.6, () => { for (const x of [-1.05, 1.05]) for (const z of [-1.7, 0, 1.7]) wheel(x, z, 0.5); m.paint(YEL).at(0, 0.95, 0, () => m.box(2.1, 0.7, 5, 0.1)); m.at(0.35, 1.85, 1.5, () => m.box(1.2, 1.2, 1.5, 0.12)); m.paint(GLASS).at(0.35, 2.0, 0.73, () => m.box(1.0, 0.6, 0.06)); m.paint(YEL).bar([-0.45, 1.5, 2.2], [-0.45, 2.5, -3.1], 0.2, 6, 0.13).bar([-0.45, 1.2, 0.6], [-0.45, 2.0, -0.6], 0.09, 6); m.paint(STEEL).bar([-0.45, 2.4, -3.0], [-0.45, 1.5, -3.0], 0.025, 4); m.paint(RUB).at(-0.45, 1.4, -3.0, () => m.box(0.2, 0.35, 0.2, 0.05)); });
  // Fire cart, bottles, chocks and a rack of hoses along the island wall.
  m.at(12.6, 0, 17.7, () => { for (const x of [-1.1, 1.1]) for (const z of [-0.45, 0.45]) wheel(x, z, 0.3); m.paint(REDP).at(0, 0.72, 0, () => m.box(3, 0.6, 1.05, 0.08)); m.paint(STEEL).at(-0.5, 1.25, 0, () => m.cyl(0.4, 0.4, 0.5, 14)); m.paint(RUB).at(0.9, 1.15, 0, () => m.cyl(0.36, 0.36, 0.3, 14)); });
  for (let i = 0; i < 6; i++) m.paint(i % 3 === 2 ? GREEN : STEEL).at(16.6 + i * 0.36, 0, 18.1, () => m.at(0, 0.02, 0, () => m.cyl(0.14, 0.14, 1.35, 9))); m.paint(DARK).bar([16.3, 0.9, 17.92], [18.8, 0.9, 17.92], 0.03, 4);
  m.at(21, 0, 17.95, () => { m.paint(YEL); for (let i = 0; i < 4; i++) m.at(-0.8 + i * 0.55, 0.16, 0, () => m.box(0.42, 0.3, 0.7, 0.05)); }); m.at(24.6, 0, 17.9, () => { m.paint(GREEN).at(0, 0.5, 0, () => m.box(2.2, 0.95, 0.95, 0.05)); m.at(0.1, 1.2, 0, () => m.box(1.5, 0.42, 0.8, 0.05)); });
  // Low trolleys, nose to tail, wheels chocked.
  for (let i = 0; i < 3; i++) m.at(-36 + i * 2.3, 0, 24.2, () => { for (const x of [-0.6, 0.6]) for (const z of [-1.1, 1.1]) wheel(x, z, 0.2); m.paint(i === 1 ? YEL : STEEL).at(0, 0.42, 0, () => m.box(1.5, 0.14, 3, 0.04)); m.paint(DARK).bar([0, 0.4, -1.5], [0, 0.75, -2.4], 0.04, 5); if (i === 2) m.paint(GREEN).at(0, 0.8, 0.1, () => m.box(1.2, 0.6, 2.2, 0.06)); });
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
  m.paint(RAIL); for (const y of [7.6, 8.1]) m.pipe([[2.2, y, 18.8], [25.8, y, 18.8]], 0.03, 4); for (let x = 2.2; x < 26; x += 2.36) m.bar([x, 7.1, 18.8], [x, 8.1, 18.8], 0.028, 4);
  // The bridge from outside: posts between the panes, and at night the red light behind them.
  const RED: Paint = { color: 0x3a120c, rough: 0.2, glow: 0.5, tag: 1 }; m.paint(UPPER); for (let i = 0; i < 5; i++) m.slab(9.95 + i * 2.0, 7.1, 18.33, 10.07 + i * 2.0, 10.2, 18.45); m.paint(RED).slab(10.2, 8.2, 18.375, 17.8, 9.6, 18.395); m.slab(9.9, 12.25, 20.385, 18.1, 12.95, 20.395); m.paint(UPPER); for (let i = 0; i < 6; i++) m.slab(9.85 + i * 1.64, 11.95, 20.34, 9.97 + i * 1.64, 13.25, 20.5);
  // The deckhouse wall a deck crew walks past: plating, doors with coamings, a ladder, pipes, vents, floodlights.
  const w = y0 - 0.02; m.paint({ ...UPPER, rough: 0.85 }); for (let i = 1; i < 6; i++) m.slab(3.5 + i * 3.5, 0, w - 0.03, 3.58 + i * 3.5, 7.1, w + 0.1); m.slab(3.4, 3.5, w - 0.04, 24.6, 3.6, w + 0.1);
  for (const x of [6.4, 15.6, 22.6]) { m.paint(DARK).slab(x, 0.25, w - 0.05, x + 1.1, 2.35, w + 0.1); m.paint(RAIL).slab(x - 0.12, 0.13, w - 0.1, x + 1.22, 0.25, w + 0.1); m.at(x + 0.92, 1.3, w - 0.1, () => m.cyl(0.13, 0.13, 0.05, 10), Math.PI / 2); m.paint({ color: 0xffe2b0, rough: 0.4, glow: 1.3, tag: 1 }).at(x + 0.55, 2.62, w - 0.08, () => m.box(0.34, 0.14, 0.14)); }
  m.paint(RAIL); for (const z of [0, 0.45]) m.bar([12.1 + z, 0.2, w - 0.16], [12.1 + z, 8.1, w - 0.16], 0.03, 4); for (let y = 0.5; y < 7.4; y += 0.36) m.bar([12.1, y, w - 0.16], [12.55, y, w - 0.16], 0.02, 4); m.paint(UPPER).bar([19.2, 0, w - 0.12], [19.2, 7.1, w - 0.12], 0.1, 7).bar([19.6, 0, w - 0.1], [19.6, 5.4, w - 0.1], 0.07, 6); m.paint(DARK); for (const x of [4.6, 9.2, 21.4]) for (let k = 0; k < 4; k++) m.slab(x, 4.6 + k * 0.24, w - 0.06, x + 1.5, 4.72 + k * 0.24, w + 0.1);
  m.paint({ color: 0x9aa3a0, rough: 0.8 }); digits(m, 17.2, 4.0, w - 0.045, 2.5);
}
/** Her number on the deckhouse, the same 27 as on the deck. Read from port, where the bow is on the left: `u` runs aft. */
function digits(m: Mesher, x: number, y: number, z: number, h: number): void {
  const t = h * 0.17, w = h * 0.54, o = w * 1.45, box = (u0: number, y0: number, u1: number, y1: number): void => { m.slab(x - u1, y + y0, z, x - u0, y + y1, z + 0.08); };
  box(0, h - t, w, h); box(w - t, h * 0.5, w, h - t); box(0, h * 0.5 - t / 2, w, h * 0.5 + t / 2); box(0, t, t, h * 0.5); box(0, 0, w, t); box(o, h - t, o + w, h); box(o + w - t, 0, o + w, h - t);
}

export interface ShipModel { group: THREE.Group; lifts: Record<LiftId, THREE.Mesh>; deckMaterial: ReturnType<typeof deckSurface>; metal: SurfaceMaterial; shuttles: THREE.InstancedMesh; /** Blast plates behind the catapults, hinged at their forward edge. */ plates: Record<'C1' | 'C2', THREE.Mesh> }
export function buildShip(low: boolean, maxTex: number, atmos: Atmos): ShipModel {
  const group = new THREE.Group(), tex = paintDeck(low, maxTex);
  const deckMaterial = deckSurface(tex, atmos);
  // The stencil face may arrive a moment later than the first frame: paint again once it is here.
  void document.fonts.load('40px "Saira Stencil One"').then(() => { deckMaterial.map = paintDeck(low, maxTex); tex.dispose(); });
  const shape = new THREE.Shape(); DECK.outline.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y))); shape.closePath();
  const rect = (L: { x: number; y: number; l: number; w: number }): THREE.Path => { const p = new THREE.Path(), a = L.x - L.l / 2, b = L.x + L.l / 2, c = L.y - L.w / 2, d = L.y + L.w / 2; p.moveTo(a, c); p.lineTo(a, d); p.lineTo(b, d); p.lineTo(b, c); p.closePath(); return p; };
  shape.holes.push(rect(LIFTS.L1), rect(LIFTS.L2));
  const flat = (g: THREE.BufferGeometry): THREE.BufferGeometry => { const p = g.getAttribute('position') as THREE.BufferAttribute, uv = new Float32Array(p.count * 2), n = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); uv[i * 2] = (x - DECK.x0) / DECK_L; uv[i * 2 + 1] = (y - DECK.y0) / DECK_W; p.setXYZ(i, x, 0, y); n[i * 3 + 1] = 1; } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); const ix = g.getIndex()!; for (let i = 0; i < ix.count; i += 3) { const b = ix.getX(i + 1), c = ix.getX(i + 2); ix.setX(i + 1, c); ix.setX(i + 2, b); } g.computeBoundingSphere(); return g; };
  const deck = new THREE.Mesh(flat(new THREE.ShapeGeometry(shape)), deckMaterial); deck.receiveShadow = true; deck.name = 'deck'; group.add(deck);

  const metal = surfaceMaterial({ wear: 0.6, scale: 0.05, streaks: 0.7, side: THREE.DoubleSide }), m = new Mesher(); hull(m); mounts(m); stowed(m);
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
  const plates = {} as ShipModel['plates'];
  for (const id of ['C1', 'C2'] as const) { const b = new Mesher(), W = PLATE.w; b.paint({ color: 0x272c2e, rough: 0.85, metal: 0.15 }).at(-PLATE.l / 2, -0.07, 0, () => b.box(PLATE.l, 0.14, W, 0.03)); b.paint(DARK); for (let i = -2; i <= 2; i++) b.at(-PLATE.l / 2, -0.24, i * W * 0.2, () => b.box(PLATE.l * 0.9, 0.22, 0.14)); b.paint({ color: 0x6e6034, rough: 0.85 }).at(-PLATE.l + 0.16, 0.004, 0, () => b.box(0.24, 0.012, W * 0.96)); for (const s of [-1, 1]) b.paint({ color: 0x8e9696, rough: 0.35, metal: 0.6 }).bar([-PLATE.l * 0.62, -0.2, s * W * 0.3], [-PLATE.l * 0.35, -2.1, s * W * 0.3], 0.09, 7);
    const p = new THREE.Mesh(b.build(), metal); p.position.set(PLATE.x(id), 0.012, CATS[id].from.y); p.castShadow = p.receiveShadow = true; p.name = 'blast plate ' + id; plates[id] = p; group.add(p); }
  return { group, lifts, deckMaterial, metal, shuttles, plates };
}
