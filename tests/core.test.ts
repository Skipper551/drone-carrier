import { describe, expect, test } from 'vitest';
import * as m from '../src/sim/core/math.ts';
import { convexOverlap, distPolylines, placePoly, rectPoly } from '../src/sim/core/geom.ts';

describe('deterministic maths matches the platform to high precision', () => {
  const near = (a: number, b: number, e = 1e-12): void => { expect(Math.abs(a - b)).toBeLessThan(e); };
  test('trigonometry', () => {
    for (let i = -400; i < 400; i++) {
      const x = i * 0.0317;
      near(m.sin(x), Math.sin(x)); near(m.cos(x), Math.cos(x)); near(m.atan(x), Math.atan(x));
      near(m.atan2(x, 1.3 - i * 0.01), Math.atan2(x, 1.3 - i * 0.01)); near(m.asin(i / 400), Math.asin(i / 400), 1e-9);
    }
    near(m.sin(1000.5), Math.sin(1000.5), 1e-10);
  });
  test('exp, ln, pow', () => {
    for (let i = 1; i < 200; i++) {
      const x = i * 0.113;
      near(m.exp(x - 10) / Math.exp(x - 10), 1); near(m.ln(x), Math.log(x)); near(m.pow(x, 0.37) / Math.pow(x, 0.37), 1);
    }
  });
  test('ship and world frames round-trip', () => {
    const w = m.shipToWorld(30, -7, 100, 200, 1.1), s = m.worldToShip(w.x, w.y, 100, 200, 1.1);
    near(s.x, 30, 1e-9); near(s.y, -7, 1e-9);
    // Heading east: the bow points at +x, starboard at -y (south).
    const e = m.shipToWorld(10, 0, 0, 0, m.HALF_PI); near(e.x, 10, 1e-9); near(e.y, 0, 1e-9);
    const b = m.shipToWorld(0, 10, 0, 0, m.HALF_PI); near(b.y, -10, 1e-9);
  });
});

describe('geometry', () => {
  test('overlap with and without a gap', () => {
    const a = rectPoly(0, 0, 10, 10), b = rectPoly(11, 0, 20, 10);
    expect(convexOverlap(a, b)).toBe(false); expect(convexOverlap(a, b, 2)).toBe(true);
    const c = placePoly([[5, 5], [-5, 5], [-5, -5], [5, -5]], 14, 5, Math.PI / 4);
    expect(convexOverlap(a, c)).toBe(true);
  });
  test('polyline distance', () => {
    expect(distPolylines([{ x: 0, y: 0 }, { x: 10, y: 0 }], [{ x: 5, y: 4 }, { x: 5, y: 9 }])).toBe(4);
    expect(distPolylines([{ x: 0, y: 0 }, { x: 10, y: 0 }], [{ x: 5, y: -4 }, { x: 5, y: 9 }])).toBe(0);
  });
});
