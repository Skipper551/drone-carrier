import type { DroneTypeId, Vec2 } from '../../sim/index.ts';
import type { HoloBatch } from './batch.ts';
import { C } from './theme.ts';

type P = readonly [number, number];
type Shape = readonly P[];
/** A lifter's open rotor ring. */
interface Ring { x: number; y: number; r: number; w: number }
interface Drawing {
  /** Filled together. Axes: x forward, y right, metres. */
  parts: Shape[];
  rings?: Ring[];
  /** Panel lines and sensor windows, drawn in the background colour on a filled shape. */
  cuts: Shape[];
  /** Outer wing panels that swing up and over when folded, hinged at `hinge` metres from the centre line. */
  outer?: Shape; hinge?: number;
}

const mirror = (s: Shape): Shape => s.map(([x, y]) => [x, -y] as P);
/** Outline given for the right half, nose first: closes itself on the left. */
const sym = (half: Shape): Shape => [...half, ...[...half].reverse().filter(([, y]) => Math.abs(y) > 1e-6).map(([x, y]) => [x, -y] as P)];

const dart = (x: number, y: number): Shape => [[x + 0.85, y], [x - 0.75, y + 0.72], [x - 0.4, y], [x - 0.75, y - 0.72]];
export const SWARM_CELLS: Vec2[] = Array.from({ length: 12 }, (_, i) => ({ x: 1.95 - Math.floor(i / 4) * 1.95, y: -2.85 + (i % 4) * 1.9 }));

/**
 * Plan views, drawn to the same size as the collision shapes in data/airframes.ts. Each type has
 * one feature you can name at 40 pixels: long wings, dart, four rings, diamond with a hole, W,
 * two pods, wingtip discs, crate of darts.
 */
export const DRAWINGS: Record<DroneTypeId, Drawing> = {
  scout: {
    parts: [sym([[4.5, 0.22], [3.7, 0.62], [0.9, 0.72], [-2.9, 0.4], [-3.4, 1.9], [-4.4, 1.9], [-4.1, 0.3]]), sym([[1.05, 0.5], [0.9, 3.5], [-0.75, 3.5], [-0.95, 0.5]])],
    outer: [[0.9, 3.4], [0.5, 8.6], [0.1, 9], [-0.6, 9], [-0.75, 3.4]], hinge: 3.4,
    cuts: [[[3.3, -0.42], [3.3, 0.42]]],
  },
  interceptor: {
    parts: [sym([[4.6, 0], [2.4, 0.62], [0.9, 1], [-2.2, 3], [-3.3, 3], [-3, 1.45], [-4.4, 1.05], [-4.1, 0]])],
    cuts: [[[2.5, -0.35], [1.2, 0], [2.5, 0.35]], [[-1.2, 1.1], [-3, 1.3]], [[-1.2, -1.1], [-3, -1.3]]],
  },
  lifter: {
    parts: [sym([[4, 1.1], [3.4, 1.9], [-3.4, 1.9], [-4.4, 1.2]]), [[3.6, 5.1], [-3.6, 5.1], [-3.6, 4.3], [3.6, 4.3]], [[3.6, -4.3], [-3.6, -4.3], [-3.6, -5.1], [3.6, -5.1]], [[0.8, 4.8], [-0.8, 4.8], [-0.8, -4.8], [0.8, -4.8]]],
    rings: [{ x: 4.55, y: 4.55, r: 3.3, w: 0.8 }, { x: 4.55, y: -4.55, r: 3.3, w: 0.8 }, { x: -4.55, y: 4.55, r: 3.3, w: 0.8 }, { x: -4.55, y: -4.55, r: 3.3, w: 0.8 }],
    cuts: [[[2.4, -1], [2.4, 1]], [[-2.6, -1.1], [-2.6, 1.1], [0.9, 1.1], [0.9, -1.1], [-2.6, -1.1]]],
  },
  relay: {
    parts: [
      [[4.1, 0], [3.1, 0.9], [0.35, 5], [-0.75, 5], [1.9, 0]], [[4.1, 0], [3.1, -0.9], [0.35, -5], [-0.75, -5], [1.9, 0]],
      [[0.35, 5], [-0.75, 5], [-4.2, 0.4], [-2.9, 0.2]], [[0.35, -5], [-0.75, -5], [-4.2, -0.4], [-2.9, -0.2]],
      sym([[4.5, 0.2], [3.6, 0.6], [-3.6, 0.42], [-4.2, 0.2]]),
    ],
    cuts: [[[3.2, -0.36], [3.2, 0.36]]],
  },
  strike: {
    parts: [sym([[4.9, 0.12], [-1.7, 4.2], [-3.5, 4.2], [-2, 2.2], [-4.3, 0]])],
    cuts: [[[2.9, -0.62], [1.7, 0], [2.9, 0.62]], [[-0.6, 1.5], [-2.2, 1.5]], [[-0.6, -1.5], [-2.2, -1.5]]],
  },
  jammer: {
    parts: [sym([[3, 0.15], [2.3, 0.75], [-3.2, 0.6], [-3.4, 1.9], [-4.5, 1.9], [-4.3, 0.2]]), sym([[0.5, 0], [0.5, 4], [-1.3, 4], [-1.6, 0]]),
      [[4.5, 2.1], [4.1, 3.1], [-0.2, 3.25], [-0.2, 1.55], [4.1, 1.7]], [[4.5, -2.1], [4.1, -1.7], [-0.2, -1.55], [-0.2, -3.25], [4.1, -3.1]]],
    cuts: [[[3.4, 1.7], [3.4, 3.05]], [[3.4, -1.7], [3.4, -3.05]]],
  },
  subhunter: {
    parts: [sym([[4.4, 0.7], [3.6, 1.2], [0, 1.1], [-1.4, 0.35], [-4.7, 0.3], [-4.9, 1.3], [-5.8, 1.3], [-5.7, 0.2]]), sym([[1.3, 0], [1.1, 3.4], [-0.3, 3.4], [-0.5, 0]])],
    rings: [{ x: 0.4, y: 3.35, r: 1.15, w: 0.5 }, { x: 0.4, y: -3.35, r: 1.15, w: 0.5 }],
    cuts: [[[3, -0.75], [3, 0.75]], [[1.6, -0.6], [1.6, 0.6], [-0.2, 0.6], [-0.2, -0.6], [1.6, -0.6]]],
  },
  swarm: { parts: [], cuts: [] },
};
const PALLET: Shape = [[3.25, 3.2], [2.7, 4], [-3.25, 4], [-3.25, -4], [2.7, -4], [3.25, -3.2]];
for (const d of Object.values(DRAWINGS)) if (d.outer) d.parts = [...d.parts];

export interface DrawnFrame {
  type: DroneTypeId;
  /** Sheet position, sheet angle (0 = right), pixels per metre. */
  x: number; y: number; h: number; s: number;
  /** Solid can fly, outline cannot, dots is a last known place. */
  style: 'solid' | 'outline' | 'dots';
  fold?: number; units?: number; color?: number; a?: number;
  /** What shows through an outline. */
  back?: number;
  /** White offset outline. */
  selected?: boolean; halo?: number;
  damaged?: boolean;
}

const buf: Vec2[] = Array.from({ length: 48 }, () => ({ x: 0, y: 0 })), views = new Map<number, Vec2[]>();
/** A shared scratch slice of the right length, so nothing is allocated per frame. */
function put(shape: Shape, f: DrawnFrame, yMap?: (y: number) => number): Vec2[] {
  const c = Math.cos(f.h) * f.s, s = Math.sin(f.h) * f.s; let out = views.get(shape.length);
  if (!out) { out = buf.slice(0, shape.length); views.set(shape.length, out); }
  for (let i = 0; i < shape.length; i++) { const p = shape[i]!, y = yMap ? yMap(p[1]) : p[1]; out[i]!.x = f.x + p[0] * c - y * s; out[i]!.y = f.y + p[0] * s + y * c; }
  return out;
}

/** Draw one airframe. Layers of strokes under the fill make clean outlines around overlapping parts. */
export function drawAirframe(b: HoloBatch, f: DrawnFrame): void {
  const d = DRAWINGS[f.type], a = f.a ?? 1, ink = f.color ?? C.ink, back = f.back ?? C.deck;
  const shapes: { key: Shape; map?: (y: number) => number; lift?: number }[] = f.type === 'swarm' ? [{ key: PALLET }] : d.parts.map((key) => ({ key }));
  if (d.outer) {
    // The panel turns about its hinge: seen from above it shortens, then lies over the inner wing.
    const t = (f.fold ?? 0) * 1.75, k = Math.cos(t), hinge = d.hinge!, bow = (y: number): number => hinge + (y - hinge) * k, port = (y: number): number => -bow(-y);
    shapes.push({ key: d.outer, map: bow, lift: f.fold ?? 0 }, { key: LEFT.get(d.outer) ?? left(d.outer), map: port, lift: f.fold ?? 0 });
  }
  const stroke = (w: number, color: number, al: number): void => {
    for (const p of shapes) b.polyline(put(p.key, f, p.map), w, color, al, true);
    for (const r of d.rings ?? []) { const q = at(f, r.x, r.y); b.ring(q.x, q.y, r.r * f.s, r.w * f.s + w, color, al); }
  };
  if (f.selected) { stroke(10, C.select, a); stroke(6, back, 1); }
  else if (f.halo) stroke(f.halo, C.ground, 0.55 * a);
  if (f.style === 'dots') { for (const p of shapes) b.dashed(put(p.key, f, p.map), 1.5, ink, a, 2, 3, 0, true); for (const r of d.rings ?? []) { const q = at(f, r.x, r.y); b.dashedRing(q.x, q.y, r.r * f.s, 1.5, ink, a, 2, 3); } return; }
  const solid = f.style === 'solid';
  if (!solid) stroke(3, ink, a);
  const fill = solid ? ink : back;
  for (const p of shapes) b.poly(put(p.key, f, p.map), fill, solid ? a : 1, 'solid', p.key);
  for (const r of d.rings ?? []) { const q = at(f, r.x, r.y); if (solid) b.disc(q.x, q.y, r.r * f.s, ink, 0.12 * a); b.ring(q.x, q.y, r.r * f.s, r.w * f.s, fill, solid ? a : 1); }
  const cut = solid ? C.ground : ink, ca = (solid ? 0.75 : 0.55) * a;
  if (f.s > 3.2) for (const c of d.cuts) b.polyline(put(c, f), Math.max(1, f.s * 0.16), cut, ca);
  if (f.type === 'swarm') {
    const n = f.units ?? 12;
    for (let i = 0; i < 12; i++) { const cell = SWARM_CELLS[i]!, key = DARTS[i]!; if (i < n) b.poly(put(key, f), solid ? C.ground : ink, a * (solid ? 0.8 : 1), 'solid', key); else { const q = at(f, cell.x, cell.y); b.disc(q.x, q.y, Math.max(1, f.s * 0.2), cut, ca * 0.6); } }
  }
  if (f.damaged) { const p = put(NOTCH, f); b.poly(p, back, 1, 'solid', NOTCH); }
}
const LEFT = new Map<Shape, Shape>();
const left = (s: Shape): Shape => { const m = mirror(s); LEFT.set(s, m); return m; };
const DARTS: Shape[] = SWARM_CELLS.map((c) => dart(c.x, c.y));
/** A bite out of the right wing. */
const NOTCH: Shape = [[0.9, 2.6], [-0.4, 1.5], [-1.6, 1.9], [-1, 3], [-2.9, 3.4], [-1.4, 4.6], [0.4, 4]];
const at = (f: DrawnFrame, x: number, y: number): Vec2 => { const c = Math.cos(f.h) * f.s, s = Math.sin(f.h) * f.s; return { x: f.x + x * c - y * s, y: f.y + x * s + y * c }; };
