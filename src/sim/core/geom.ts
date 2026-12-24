import type { Vec2 } from '../types.ts';
import { cos, sin } from './math.ts';

/** Convex or simple polygon as a flat list of points. */
export type Poly = Vec2[];

/** Place a footprint given in airframe axes (x forward, y right) at a ship-frame pose. */
export function placePoly(shape: readonly (readonly [number, number])[], x: number, y: number, h: number): Poly {
  const c = cos(h), s = sin(h);
  return shape.map(([px, py]) => ({ x: x + px * c - py * s, y: y + px * s + py * c }));
}
export function rectPoly(x0: number, y0: number, x1: number, y1: number): Poly {
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
}
/** Rectangle around a segment. */
export function segPoly(a: Vec2, b: Vec2, halfWidth: number, extend = 0): Poly {
  const dx = b.x - a.x, dy = b.y - a.y, l = Math.sqrt(dx * dx + dy * dy) || 1, ux = dx / l, uy = dy / l, nx = -uy * halfWidth, ny = ux * halfWidth;
  const ax = a.x - ux * extend, ay = a.y - uy * extend, bx = b.x + ux * extend, by = b.y + uy * extend;
  return [{ x: ax + nx, y: ay + ny }, { x: bx + nx, y: by + ny }, { x: bx - nx, y: by - ny }, { x: ax - nx, y: ay - ny }];
}
export function pointInPoly(px: number, py: number, poly: Poly): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!, b = poly[j]!;
    if (a.y > py !== b.y > py && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
export function distPointSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = px - (ax + t * dx), ey = py - (ay + t * dy); return Math.sqrt(ex * ex + ey * ey);
}
/** 0 when inside. */
export function distPointPoly(px: number, py: number, poly: Poly): number {
  if (pointInPoly(px, py, poly)) return 0;
  let d = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) d = Math.min(d, distPointSeg(px, py, poly[j]!.x, poly[j]!.y, poly[i]!.x, poly[i]!.y));
  return d;
}
/** Separating axis test for convex polygons. `gap` > 0 demands that much clearance, < 0 tolerates overlap. */
export function convexOverlap(a: Poly, b: Poly, gap = 0): boolean {
  for (const [p, q] of [[a, b], [b, a]] as const) {
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const ex = p[i]!.x - p[j]!.x, ey = p[i]!.y - p[j]!.y, l = Math.sqrt(ex * ex + ey * ey); if (l < 1e-9) continue;
      const nx = ey / l, ny = -ex / l;
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const v of p) { const d = v.x * nx + v.y * ny; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
      for (const v of q) { const d = v.x * nx + v.y * ny; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
      if (b0 >= a1 + gap || a0 >= b1 + gap) return false;
    }
  }
  return true;
}
export function polyRadius(shape: readonly (readonly [number, number])[]): number {
  let r = 0; for (const [x, y] of shape) r = Math.max(r, Math.sqrt(x * x + y * y)); return r;
}
/** Smallest distance between two polylines. */
export function distPolylines(a: readonly Vec2[], b: readonly Vec2[]): number {
  let d = Infinity;
  const seg = (p: readonly Vec2[], i: number): [Vec2, Vec2] => [p[Math.min(i, p.length - 1)]!, p[Math.min(i + 1, p.length - 1)]!];
  for (let i = 0; i < Math.max(1, a.length - 1); i++) for (let j = 0; j < Math.max(1, b.length - 1); j++) {
    const [p, q] = seg(a, i), [r, s] = seg(b, j);
    if (segCross(p, q, r, s)) return 0;
    d = Math.min(d, distPointSeg(p.x, p.y, r.x, r.y, s.x, s.y), distPointSeg(q.x, q.y, r.x, r.y, s.x, s.y),
      distPointSeg(r.x, r.y, p.x, p.y, q.x, q.y), distPointSeg(s.x, s.y, p.x, p.y, q.x, q.y));
  }
  return d;
}
export function segCross(p: Vec2, q: Vec2, r: Vec2, s: Vec2): boolean {
  const o = (a: Vec2, b: Vec2, c: Vec2): number => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  return o(p, q, r) > 0 !== o(p, q, s) > 0 && o(r, s, p) > 0 !== o(r, s, q) > 0;
}
