/**
 * The search grid. Both levels share one grid of 1.5 m cells anchored at (0, 0).
 *
 * Every cell holds its clearance: how far it is from the nearest thing one could hit. An airframe
 * is treated as a disc that contains it at any heading, so "fits here" is one comparison and a
 * route for a small airframe and one for a lifter come from the same numbers.
 */
import { distPointPoly, distPointSeg, pointInPoly, rectPoly, segPoly, type Poly } from '../../core/geom.ts';
import { CATS, DECK, HANGAR, ISLAND, LIFTS, STRIP } from '../../data/layout.ts';
import { COST, TOW } from '../../data/deck.ts';
import type { LiftId, Vec2 } from '../../types.ts';

export const G = 1.5;
/** Cells from the middle of the ship to the edge of the grid: the whole deck and hangar, and one spare. */
const reachOf = (xs: number[]): number => Math.ceil(Math.max(...xs.map(Math.abs)) / G) + 1;
const CX = reachOf([...DECK.outline.map((p) => p[0]), HANGAR.x0, HANGAR.x1]), CY = reachOf([...DECK.outline.map((p) => p[1]), HANGAR.y0, HANGAR.y1]);
export const NX = 2 * CX + 1, NY = 2 * CY + 1, N = NX * NY;
export const cellX = (c: number): number => ((c % NX) - CX) * G;
export const cellY = (c: number): number => (Math.floor(c / NX) - CY) * G;

/** Clearances beyond this do not matter to anybody. */
const FAR = 11;

/** Clearance left by one obstacle: only the cells it matters to. */
export interface Stamp { cells: number[]; d: number[] }

function stampBox(x0: number, y0: number, x1: number, y1: number, dist: (x: number, y: number) => number): Stamp {
  const cells: number[] = [], d: number[] = [];
  const i0 = Math.max(0, Math.floor((x0 - FAR) / G) + CX), i1 = Math.min(NX - 1, Math.ceil((x1 + FAR) / G) + CX);
  const j0 = Math.max(0, Math.floor((y0 - FAR) / G) + CY), j1 = Math.min(NY - 1, Math.ceil((y1 + FAR) / G) + CY);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const v = dist((i - CX) * G, (j - CY) * G);
    if (v < FAR) { cells.push(j * NX + i); d.push(v); }
  }
  return { cells, d };
}
export function polyStamp(p: Poly): Stamp {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const v of p) { x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
  return stampBox(x0, y0, x1, y1, (x, y) => distPointPoly(x, y, p));
}
export function discStamp(cx: number, cy: number, r: number): Stamp {
  return stampBox(cx - r, cy - r, cx + r, cy + r, (x, y) => Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy)) - r);
}
const scratch = new Float64Array(N);
/** Everything within `r` of a path. */
export function pathStamp(path: readonly Vec2[], r: number): Stamp {
  const reach = FAR + r, cells: number[] = [], d: number[] = []; scratch.fill(FAR);
  let lo = N, hi = -1;
  for (let k = 0; k < Math.max(1, path.length - 1); k++) {
    const a = path[k]!, b = path[Math.min(k + 1, path.length - 1)]!;
    const i0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - reach) / G) + CX), i1 = Math.min(NX - 1, Math.ceil((Math.max(a.x, b.x) + reach) / G) + CX);
    const j0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - reach) / G) + CY), j1 = Math.min(NY - 1, Math.ceil((Math.max(a.y, b.y) + reach) / G) + CY);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const c = j * NX + i, v = distPointSeg((i - CX) * G, (j - CY) * G, a.x, a.y, b.x, b.y) - r;
      if (v < scratch[c]!) { scratch[c] = v; if (c < lo) lo = c; if (c > hi) hi = c; }
    }
  }
  for (let c = lo; c <= hi; c++) if (scratch[c]! < FAR) { cells.push(c); d.push(scratch[c]!); }
  return { cells, d };
}
export function lay(clear: Float64Array, s: Stamp): void {
  const { cells, d } = s; for (let k = 0; k < cells.length; k++) { const c = cells[k]!; if (d[k]! < clear[c]!) clear[c] = d[k]!; }
}

// ---------------------------------------------------------------- the ship itself, worked out once

const field = (f: (x: number, y: number) => number): Float64Array => { const a = new Float64Array(N); for (let c = 0; c < N; c++) a[c] = f(cellX(c), cellY(c)); return a; };
/** Room inside an outline, negative outside it. */
const room = (p: Poly) => (x: number, y: number): number => {
  if (pointInPoly(x, y, p)) { let d = Infinity; for (let i = 0, j = p.length - 1; i < p.length; j = i++) d = Math.min(d, distPointSeg(x, y, p[j]!.x, p[j]!.y, p[i]!.x, p[i]!.y)); return d; }
  return -distPointPoly(x, y, p);
};
export const DECK_POLY: Poly = DECK.outline.map(([x, y]) => ({ x, y }));
export const HANGAR_POLY: Poly = rectPoly(HANGAR.x0, HANGAR.y0, HANGAR.x1, HANGAR.y1);
export const ISLAND_POLY: Poly = rectPoly(ISLAND.x0, ISLAND.y0, ISLAND.x1, ISLAND.y1);
export const liftPoly = (id: LiftId): Poly => { const l = LIFTS[id]; return rectPoly(l.x - l.l / 2, l.y - l.w / 2, l.x + l.l / 2, l.y + l.w / 2); };
/** Distance from a point outside to an outline. */
export const nearestEdge = (x: number, y: number, p: Poly): number => distPointPoly(x, y, p);
const deckRoom = room(DECK_POLY), hangarRoom = room(HANGAR_POLY);
/** Clearance from edges, walls and the island. */
export const BASE: readonly [Float64Array, Float64Array] = [
  field((x, y) => Math.min(deckRoom(x, y), distPointPoly(x, y, ISLAND_POLY))), field(hangarRoom),
];
export const LIFT_STAMP: Record<LiftId, Stamp> = { L1: polyStamp(liftPoly('L1')), L2: polyStamp(liftPoly('L2')) };
const STRIP_POLY = segPoly(STRIP.from, STRIP.to, STRIP.width / 2);
/** Distance to the edge of the landing strip, 0 on it. */
export const STRIP_DIST: Float64Array = field((x, y) => distPointPoly(x, y, STRIP_POLY));
const LANE_DIST = field((x, y) => Math.min(...(['C1', 'C2'] as const).map((c) => distPointPoly(x, y, segPoly(CATS[c].from, CATS[c].to, CATS[c].width / 2)))));
const NONE = new Float64Array(N).fill(FAR);

/** Bilinear reading of a cell field anywhere on the deck. */
export function sample(f: Float64Array, x: number, y: number): number {
  const u = Math.max(0, Math.min(NX - 1.001, x / G + CX)), v = Math.max(0, Math.min(NY - 1.001, y / G + CY));
  const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, c = j * NX + i;
  return (f[c]! * (1 - a) + f[c + 1]! * a) * (1 - b) + (f[c + NX]! * (1 - a) + f[c + NX + 1]! * a) * b;
}

// ---------------------------------------------------------------- search

export interface SearchInput {
  level: 0 | 1;
  clear: Float64Array;
  /** Clearance needed: the airframe's radius plus a margin. */
  need: number; radius: number;
  from: Vec2; to: Vec2;
  /**
   * Least clearance accepted at the start and at the destination. An airframe may stand closer to
   * its neighbours than it may roll past them, so close to the ends the route may be as tight as
   * the end itself, but never tighter than this.
   */
  needFrom: number; needTo: number;
  /** Extra cost per cell for things that could be shifted, as a multiple of distance. */
  soft?: Float64Array;
}

const g = new Float64Array(N + 1), prev = new Int32Array(N + 1), seen = new Int32Array(N + 1), done = new Int32Array(N + 1), goalD = new Float64Array(N + 1), goalGen = new Int32Array(N + 1);
let gen = 0;
const heapF: number[] = [], heapC: number[] = [];
// Ties are broken by cell number, so the same deck always gives the same route.
const less = (f: number, c: number, f2: number, c2: number): boolean => f < f2 || (f === f2 && c < c2);
function push(f: number, c: number): void {
  let k = heapF.length; heapF.push(f); heapC.push(c);
  while (k > 0) { const p = (k - 1) >> 1; if (!less(f, c, heapF[p]!, heapC[p]!)) break; heapF[k] = heapF[p]!; heapC[k] = heapC[p]!; k = p; }
  heapF[k] = f; heapC[k] = c;
}
function pop(): number {
  const top = heapC[0]!, f = heapF.pop()!, c = heapC.pop()!, n = heapF.length;
  if (n === 0) return top;
  let k = 0;
  for (;;) {
    let m = 2 * k + 1; if (m >= n) break;
    if (m + 1 < n && less(heapF[m + 1]!, heapC[m + 1]!, heapF[m]!, heapC[m]!)) m++;
    if (!less(heapF[m]!, heapC[m]!, f, c)) break;
    heapF[k] = heapF[m]!; heapC[k] = heapC[m]!; k = m;
  }
  heapF[k] = f; heapC[k] = c; return top;
}
const DIR = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
const NEAR_FROM = 5, NEAR_TO = 3, HOOK = 2.4, SQRT2 = 1.4142135623730951;

/** Counts full searches, for the performance test. */
export const counters = { searches: 0 };

/** Shortest sensible route, smoothed. Null when there is none. */
export function search(q: SearchInput): Vec2[] | null {
  counters.searches++;
  const { clear, need, radius, from, to, soft } = q, onDeck = q.level === 0;
  const strip = onDeck ? STRIP_DIST : NONE, lane = onDeck ? LANE_DIST : NONE;
  const roomFrom = sample(clear, from.x, from.y), roomTo = sample(clear, to.x, to.y);
  if (roomFrom < q.needFrom - 1e-6 || roomTo < q.needTo - 1e-6) return null;
  const needFrom = Math.min(need, roomFrom - 0.02), needTo = Math.min(need, roomTo - 0.02);
  const needAt = (x: number, y: number): number => {
    let n = need;
    if (needFrom < n) { const dx = x - from.x, dy = y - from.y; if (dx * dx + dy * dy < NEAR_FROM * NEAR_FROM) n = needFrom; }
    if (needTo < n) { const dx = x - to.x, dy = y - to.y; if (dx * dx + dy * dy < NEAR_TO * NEAR_TO) n = needTo; }
    return n;
  };
  const penalty = (c: number): number => (strip[c]! < radius ? COST.strip : 0) + (lane[c]! < radius ? COST.lane : 0) + (soft ? soft[c]! : 0);
  /** Highest penalty along a straight tow, or -1 when it does not fit. */
  const line = (ax: number, ay: number, bx: number, by: number): number => {
    const dx = bx - ax, dy = by - ay, n = Math.max(1, Math.ceil(Math.sqrt(dx * dx + dy * dy) / 0.75)); let worst = 0;
    for (let k = 0; k <= n; k++) {
      const x = ax + (dx * k) / n, y = ay + (dy * k) / n;
      if (sample(clear, x, y) < needAt(x, y) - 1e-6) return -1;
      const p = penalty((Math.round(y / G) + CY) * NX + Math.round(x / G) + CX); if (p > worst) worst = p;
    }
    return worst;
  };

  gen++; heapF.length = 0; heapC.length = 0;
  const hooks = (p: Vec2, use: (c: number, d: number) => void): void => {
    const i0 = Math.round(p.x / G) + CX, j0 = Math.round(p.y / G) + CY;
    for (let j = Math.max(0, j0 - 2); j <= Math.min(NY - 1, j0 + 2); j++) for (let i = Math.max(0, i0 - 2); i <= Math.min(NX - 1, i0 + 2); i++) {
      const c = j * NX + i, x = (i - CX) * G, y = (j - CY) * G, d = Math.sqrt((x - p.x) * (x - p.x) + (y - p.y) * (y - p.y));
      if (d < HOOK && clear[c]! >= needAt(x, y) && line(p.x, p.y, x, y) >= 0) use(c, d);
    }
  };
  hooks(to, (c, d) => { goalGen[c] = gen; goalD[c] = d; });
  const h = (c: number): number => { const dx = Math.abs(cellX(c) - to.x), dy = Math.abs(cellY(c) - to.y); return dx > dy ? dx + 0.41421356 * dy : dy + 0.41421356 * dx; };
  hooks(from, (c, d) => { seen[c] = gen; g[c] = d; prev[c] = -1; push(d + h(c), c); });
  let found = false;
  while (heapF.length) {
    const c = pop(); if (done[c] === gen) continue; done[c] = gen;
    if (c === N) { found = true; break; }
    const gc = g[c]!;
    if (goalGen[c] === gen) { const t = gc + goalD[c]!; if (seen[N] !== gen || t < g[N]!) { seen[N] = gen; g[N] = t; prev[N] = c; push(t, N); } }
    const i = c % NX, j = (c - i) / NX;
    for (let k = 0; k < 8; k++) {
      const ni = i + DIR[k]![0], nj = j + DIR[k]![1]; if (ni < 0 || nj < 0 || ni >= NX || nj >= NY) continue;
      const m = nj * NX + ni; if (done[m] === gen) continue;
      const cl = clear[m]!;
      if (cl < need && cl < needAt((ni - CX) * G, (nj - CY) * G)) continue;
      const tight = cl < need + G ? COST.tight * (need + G - Math.max(cl, need)) / G : 0;
      const t = gc + (k < 4 ? G : G * SQRT2) * (1 + tight + penalty(m));
      if (seen[m] !== gen || t < g[m]! - 1e-9) { seen[m] = gen; g[m] = t; prev[m] = c; push(t + h(m), m); }
    }
  }
  if (!found) return null;
  const raw: Vec2[] = [{ x: to.x, y: to.y }];
  for (let c = prev[N]!; c >= 0; c = prev[c]!) raw.push({ x: cellX(c), y: cellY(c) });
  raw.push({ x: from.x, y: from.y }); raw.reverse();
  return round(straighten(raw, line), line);
}

type Line = (ax: number, ay: number, bx: number, by: number) => number;

/** Pull the string tight, without cutting across anything the route went out of its way to avoid. */
function straighten(raw: Vec2[], line: Line): Vec2[] {
  const out = [raw[0]!]; let i = 0;
  while (i < raw.length - 1) {
    let j = i + 1, worst = Math.max(0, line(raw[i]!.x, raw[i]!.y, raw[j]!.x, raw[j]!.y));
    while (j + 1 < raw.length) {
      const leg = Math.max(0, line(raw[j]!.x, raw[j]!.y, raw[j + 1]!.x, raw[j + 1]!.y)), w = Math.max(worst, leg);
      const cut = line(raw[i]!.x, raw[i]!.y, raw[j + 1]!.x, raw[j + 1]!.y);
      if (cut < 0 || cut > w + 1e-9) break;
      worst = w; j++;
    }
    out.push(raw[j]!); i = j;
  }
  return out;
}

const len = (a: Vec2, b: Vec2): number => Math.sqrt((b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y));

/** Round the corners off so the airframe swings through them. */
function round(p: Vec2[], line: Line): Vec2[] {
  const out: Vec2[] = [p[0]!];
  for (let i = 1; i < p.length - 1; i++) {
    const a = p[i - 1]!, b = p[i]!, c = p[i + 1]!, la = len(a, b), lc = len(b, c); if (la < 1e-6 || lc < 1e-6) continue;
    const old = Math.max(line(a.x, a.y, b.x, b.y), line(b.x, b.y, c.x, c.y));
    let cut = Math.min(TOW.corner, la * 0.5, lc * 0.5), arc: Vec2[] = [b];
    for (let tries = 0; tries < 4 && cut > 0.4; tries++, cut *= 0.6) {
      const s = { x: b.x + ((a.x - b.x) / la) * cut, y: b.y + ((a.y - b.y) / la) * cut }, e = { x: b.x + ((c.x - b.x) / lc) * cut, y: b.y + ((c.y - b.y) / lc) * cut };
      const pts: Vec2[] = [0, 0.25, 0.5, 0.75, 1].map((t) => ({ x: (1 - t) * (1 - t) * s.x + 2 * t * (1 - t) * b.x + t * t * e.x, y: (1 - t) * (1 - t) * s.y + 2 * t * (1 - t) * b.y + t * t * e.y }));
      let ok = true;
      for (let k = 0; k + 1 < pts.length && ok; k++) { const w = line(pts[k]!.x, pts[k]!.y, pts[k + 1]!.x, pts[k + 1]!.y); ok = w >= 0 && w <= old + 1e-9; }
      if (ok) { arc = pts; break; }
    }
    out.push(...arc);
  }
  if (p.length > 1) out.push(p[p.length - 1]!);
  return out.map((v) => ({ x: Math.round(v.x * 100) / 100, y: Math.round(v.y * 100) / 100 }));
}

// ---------------------------------------------------------------- along a path

export function pathLength(p: readonly Vec2[]): number { let l = 0; for (let i = 1; i < p.length; i++) l += len(p[i - 1]!, p[i]!); return l; }
/** Point and direction (unit vector) at a distance along a path. */
export function along(p: readonly Vec2[], dist: number): { x: number; y: number; ux: number; uy: number } {
  let left = dist, ux = 1, uy = 0;
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1]!, b = p[i]!, l = len(a, b); if (l < 1e-9) continue;
    ux = (b.x - a.x) / l; uy = (b.y - a.y) / l; if (left <= l) return { x: a.x + ux * left, y: a.y + uy * left, ux, uy }; left -= l;
  }
  const e = p[p.length - 1]!; return { x: e.x, y: e.y, ux, uy };
}
/** What is left of a path from a distance on. Always at least one point. */
export function rest(p: readonly Vec2[], dist: number): Vec2[] {
  let left = dist;
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1]!, b = p[i]!, l = len(a, b);
    if (left < l) return [{ x: a.x + ((b.x - a.x) * left) / l, y: a.y + ((b.y - a.y) * left) / l }, ...p.slice(i)];
    left -= l;
  }
  return p.length ? [p[p.length - 1]!] : [];
}
/** Does a disc of this radius following the path touch the strip, widened by `extra` on each side? */
export function touchesStrip(p: readonly Vec2[], radius: number, extra = 0): boolean {
  const l = pathLength(p), n = Math.max(1, Math.ceil(l));
  for (let k = 0; k <= n; k++) { const q = along(p, (l * k) / n); if (sample(STRIP_DIST, q.x, q.y) < radius + extra - 0.15) return true; }
  return false;
}
