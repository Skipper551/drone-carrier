/**
 * Deterministic maths for the simulation.
 *
 * Browsers may round Math.sin, exp and friends differently in the last bit, which would make a
 * replay drift. Everything here uses only + - * / and Math.sqrt, floor, abs, min, max, round,
 * which are exact by specification. Simulation code must use these and never Math.sin etc.
 * (tests/purity.test.ts enforces it.)
 */

export const PI = 3.141592653589793;
export const TAU = 6.283185307179586;
export const HALF_PI = 1.5707963267948966;
export const DEG = PI / 180;
export const KN = 0.514444;

const PIO2_HI = 1.5707963267341256, PIO2_LO = 6.077100506506192e-11;

function kSin(x: number): number {
  const z = x * x;
  return x + x * z * (-0.16666666666666632 + z * (0.00833333333332249 + z * (-0.0001984126982985795
    + z * (2.7557313707070068e-6 + z * (-2.5050760253406863e-8 + z * 1.58969099521155e-10)))));
}
function kCos(x: number): number {
  const z = x * x;
  return 1 - 0.5 * z + z * z * (0.0416666666666666 + z * (-0.001388888888887411 + z * (2.480158728947673e-5
    + z * (-2.7557314351390663e-7 + z * (2.087572321298175e-9 - z * 1.1359647557788195e-11)))));
}

export function sin(x: number): number {
  const n = Math.round(x / HALF_PI), r = (x - n * PIO2_HI) - n * PIO2_LO;
  switch (((n % 4) + 4) % 4) { case 0: return kSin(r); case 1: return kCos(r); case 2: return -kSin(r); default: return -kCos(r); }
}
export function cos(x: number): number {
  const n = Math.round(x / HALF_PI), r = (x - n * PIO2_HI) - n * PIO2_LO;
  switch (((n % 4) + 4) % 4) { case 0: return kCos(r); case 1: return -kSin(r); case 2: return -kCos(r); default: return kSin(r); }
}
export function tan(x: number): number { return sin(x) / cos(x); }

export function atan(x: number): number {
  if (x < 0) return -atan(-x);
  if (x > 1) return HALF_PI - atan(1 / x);
  // Two half-angle reductions bring x under 0.2, then a Taylor series to x^23.
  let y = x / (1 + Math.sqrt(1 + x * x)); y = y / (1 + Math.sqrt(1 + y * y));
  const z = y * y; let s = 0;
  for (let k = 23; k >= 1; k -= 2) s = 1 / k - z * s;
  return 4 * y * s;
}
export function atan2(y: number, x: number): number {
  if (x === 0 && y === 0) return 0;
  if (x > 0) return atan(y / x);
  if (x < 0) return y >= 0 ? atan(y / x) + PI : atan(y / x) - PI;
  return y > 0 ? HALF_PI : -HALF_PI;
}
export function asin(x: number): number { const c = clamp(x, -1, 1); return atan2(c, Math.sqrt(1 - c * c)); }
export function acos(x: number): number { return HALF_PI - asin(x); }

export function exp(x: number): number {
  if (!(x > -700)) return 0;
  if (x > 709) return 1.7976931348623157e308;
  const n = Math.round(x / 0.6931471805599453), r = x - n * 0.6931471805599453;
  let s = 1; for (let k = 16; k >= 1; k--) s = 1 + (r / k) * s;
  let p = 1, b = n < 0 ? 0.5 : 2, e = Math.abs(n);
  while (e > 0) { if (e % 2 === 1) p *= b; b *= b; e = Math.floor(e / 2); }
  return s * p;
}
export function ln(x: number): number {
  if (!(x > 0)) return -1.7976931348623157e308;
  if (x > 1.7e308) return 709;
  let n = 0; while (x > 1.5) { x /= 2; n++; } while (x < 0.75) { x *= 2; n--; }
  const y = (x - 1) / (x + 1), z = y * y; let s = 0;
  for (let k = 31; k >= 1; k -= 2) s = 1 / k + z * s;
  return 2 * y * s + n * 0.6931471805599453;
}
export function pow(b: number, e: number): number { return b <= 0 ? 0 : exp(e * ln(b)); }
export function hypot(x: number, y: number, z = 0): number { return Math.sqrt(x * x + y * y + z * z); }

export function clamp(x: number, a: number, b: number): number { return x < a ? a : x > b ? b : x; }
export function clamp01(x: number): number { return x < 0 ? 0 : x > 1 ? 1 : x; }
export function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }
export function smooth(t: number): number { const c = clamp01(t); return c * c * (3 - 2 * c); }
/** Wrap to (-PI, PI]. */
export function wrapPi(a: number): number { let r = a % TAU; if (r > PI) r -= TAU; if (r <= -PI) r += TAU; return r; }
/** Wrap to [0, TAU). */
export function wrapTau(a: number): number { const r = a % TAU; return r < 0 ? r + TAU : r; }
export function approach(x: number, to: number, step: number): number { return x < to ? Math.min(to, x + step) : Math.max(to, x - step); }
export function approachAngle(a: number, to: number, step: number): number { const d = wrapPi(to - a); return wrapTau(a + clamp(d, -step, step)); }

/** Compass bearing from a to b in the world frame (x east, y north). */
export function bearing(ax: number, ay: number, bx: number, by: number): number { return wrapTau(atan2(bx - ax, by - ay)); }
/** Unit vector for a compass angle in the world frame. */
export function dirWorld(h: number): { x: number; y: number } { return { x: sin(h), y: cos(h) }; }

/** Ship frame (x forward, y starboard) to world frame. */
export function shipToWorld(sx: number, sy: number, shipX: number, shipY: number, heading: number): { x: number; y: number } {
  const s = sin(heading), c = cos(heading);
  return { x: shipX + sx * s + sy * c, y: shipY + sx * c - sy * s };
}
export function worldToShip(wx: number, wy: number, shipX: number, shipY: number, heading: number): { x: number; y: number } {
  const s = sin(heading), c = cos(heading), dx = wx - shipX, dy = wy - shipY;
  return { x: dx * s + dy * c, y: dx * c - dy * s };
}
