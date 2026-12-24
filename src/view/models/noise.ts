import * as THREE from 'three';

/** Repeatable noise for looks only. Nothing here ever reaches the simulation. */
function hash(x: number, y: number, s: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Smooth value noise that repeats every `per` cells. */
export function tileNoise(x: number, y: number, per: number, s: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const w = (n: number): number => ((n % per) + per) % per;
  const a = hash(w(xi), w(yi), s), b = hash(w(xi + 1), w(yi), s), c = hash(w(xi), w(yi + 1), s), d = hash(w(xi + 1), w(yi + 1), s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x: number, y: number, per: number, oct: number, s: number): number {
  let a = 0.5, f = 0, n = 0; for (let i = 0; i < oct; i++) { f += a * tileNoise(x, y, per, s + i); n += a; x *= 2; y *= 2; per *= 2; a *= 0.5; } return f / n;
}

let shared: THREE.DataTexture | null = null;
/**
 * One small tiling texture used everywhere: r = broad blotches, g = fine grain, b = scratches and
 * streaks, a = clumpy cells for foam and cloud.
 */
export function noiseTexture(): THREE.DataTexture {
  if (shared) return shared;
  const N = 256, d = new Uint8Array(N * N * 4);
  // Feature points for the cell channel, on an 12 x 12 tiling grid.
  const G = 14, px: number[] = [], py: number[] = [];
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) { px.push(i + hash(i, j, 91)); py.push(j + hash(i, j, 92)); }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, k = (y * N + x) * 4;
    d[k] = 255 * fbm(u * 4, v * 4, 4, 5, 1);
    d[k + 1] = 255 * (0.6 * tileNoise(u * 64, v * 64, 64, 7) + 0.4 * hash(x, y, 8));
    d[k + 2] = 255 * Math.pow(fbm(u * 48, v * 3, 3, 1, 21) * 0.5 + tileNoise(u * 96, v * 2, 96, 22) * 0.5, 2.2) * 1.6;
    const gx = u * G, gy = v * G, ci = Math.floor(gx), cj = Math.floor(gy); let m = 9, m2 = 9;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const ii = ci + a, jj = cj + b, q = (((jj % G) + G) % G) * G + (((ii % G) + G) % G);
      const dx = px[q]! + (ii - (((ii % G) + G) % G)) - gx, dy = py[q]! + (jj - (((jj % G) + G) % G)) - gy, r = Math.sqrt(dx * dx + dy * dy);
      if (r < m) { m2 = m; m = r; } else if (r < m2) m2 = r;
    }
    d[k + 3] = 255 * Math.min(1, (m2 - m) * 1.1);
  }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return (shared = t);
}
