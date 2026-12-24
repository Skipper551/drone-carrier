import { describe, expect, test } from 'vitest';
import { computeLayout, levelViews, toSheet, toShip, type Rect } from '../src/view/table/layout.ts';
import { triangulate } from '../src/view/table/batch.ts';
import { DRAWINGS } from '../src/view/table/silhouettes.ts';
import { AIRFRAMES } from '../src/sim/data/airframes.ts';
import { DECK } from '../src/sim/data/layout.ts';

const SIZES = [[1440, 900], [1440, 789], [1920, 1080], [1280, 720], [1108, 692], [2560, 1440]] as const;
const apart = (a: Rect, b: Rect): boolean => a.x + a.w <= b.x + 0.5 || b.x + b.w <= a.x + 0.5 || a.y + a.h <= b.y + 0.5 || b.y + b.h <= a.y + 0.5;

describe('table layout', () => {
  test.each(SIZES)('zones at %i x %i stay on the sheet and never overlap', (W, H) => {
    const L = computeLayout(W, H), zones = { top: L.top, stack: L.stack, main: L.main, right: L.right, helm: L.helm, power: L.power, slot: L.slot, ...(L.sea.w ? { sea: L.sea } : {}) };
    for (const [n, r] of Object.entries(zones)) {
      expect(r.x, n).toBeGreaterThanOrEqual(0); expect(r.y, n).toBeGreaterThanOrEqual(0); expect(r.x + r.w, n).toBeLessThanOrEqual(W + 0.5); expect(r.y + r.h, n).toBeLessThanOrEqual(H + 0.5); expect(r.w, n).toBeGreaterThan(90);
    }
    const list = Object.entries(zones); for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) expect(apart(list[i]![1], list[j]![1]), `${list[i]![0]} over ${list[j]![0]}`).toBe(true);
    // Both decks lie inside the main zone.
    const deck = toSheet(L.decks[0], DECK.x0, DECK.y0), bow = toSheet(L.decks[1], DECK.x1, 26); expect(deck.x).toBeGreaterThanOrEqual(L.main.x - 1); expect(deck.y).toBeGreaterThanOrEqual(L.main.y - 1); expect(bow.x).toBeLessThanOrEqual(L.main.x + L.main.w + 1); expect(bow.y).toBeLessThanOrEqual(L.main.y + L.main.h + 1);
  });
  test('matches the sizes in the interface specification at 1440 x 900', () => {
    const L = computeLayout(1440, 900); expect(L.s).toBeCloseTo(1000 / 220, 3); expect(L.stack.w).toBeCloseTo(108, 0); expect(L.right.w).toBeCloseTo(284, 0); expect(L.dock.y).toBeCloseTo(551.6, 1); expect(L.dock.h).toBeCloseTo(336.4, 1);
    expect(L.helm.w).toBeCloseTo(440, 0); expect(L.sea.w).toBeCloseTo(300, 0); expect(L.power.w).toBeCloseTo(364, 0); expect(L.slot.y).toBeCloseTo(L.power.y + L.power.h + 8, 3); expect(L.slot.h).toBeGreaterThan(135);
  });
  test('the chart inset is there on every laptop size we support', () => { for (const [W, H] of [[1440, 900], [1440, 789], [1920, 1080]] as const) expect(computeLayout(W, H).sea.w).toBeGreaterThan(170); });
  test('sheet and ship coordinates round-trip on every layer', () => {
    const L = computeLayout(1440, 900);
    for (const layer of ['deck', 'hangar', 'comps', 'sea'] as const) { const V = levelViews(L, layer); for (const l of [0, 1, 2] as const) { const p = toSheet(V[l], 38, -10), q = toShip(V[l], p.x, p.y); expect(q.x).toBeCloseTo(38, 6); expect(q.y).toBeCloseTo(-10, 6); } }
  });
});

describe('shapes', () => {
  test('ear clipping covers concave outlines exactly', () => {
    for (const [type, d] of Object.entries(DRAWINGS)) for (const part of d.parts) {
      const X = part.map((p) => p[0]), Y = part.map((p) => p[1]); let area = 0, sum = 0; for (let i = 0, j = part.length - 1; i < part.length; j = i++) area += X[j]! * Y[i]! - X[i]! * Y[j]!;
      const t = triangulate(part, X, Y, part.length); for (let i = 0; i < t.length; i += 3) { const [a, b, c] = [t[i]!, t[i + 1]!, t[i + 2]!]; sum += Math.abs((X[b]! - X[a]!) * (Y[c]! - Y[a]!) - (Y[b]! - Y[a]!) * (X[c]! - X[a]!)); }
      expect(sum, type).toBeCloseTo(Math.abs(area), 6);
    }
  });
  test('silhouettes stay inside the collision box, so what looks clear is clear', () => {
    for (const [type, d] of Object.entries(DRAWINGS)) {
      const a = AIRFRAMES[type as keyof typeof AIRFRAMES]; let hx = 0, hy = 0; for (const [x, y] of a.spread) { hx = Math.max(hx, Math.abs(x)); hy = Math.max(hy, Math.abs(y)); }
      for (const part of [...d.parts, ...(d.outer ? [d.outer] : [])]) for (const [x, y] of part) { expect(Math.abs(x), type).toBeLessThanOrEqual(hx + 0.35); expect(Math.abs(y), type).toBeLessThanOrEqual(hy + 0.35); }
      for (const r of d.rings ?? []) expect(Math.abs(r.y) + r.r, type).toBeLessThanOrEqual(hy + 0.35);
    }
  });
});
