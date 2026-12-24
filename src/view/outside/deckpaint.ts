import '@fontsource/saira-stencil-one/latin-400.css';
import * as THREE from 'three';
import { CATS, DECK, LIFTS, SPOTS, STRIP } from '../../sim/data/layout.ts';
import { fbm } from '../models/noise.ts';

export const DECK_L = DECK.x1 - DECK.x0, DECK_W = DECK.y1 - DECK.y0;
const PAINT = 'rgba(196,199,190,', YELLOW = 'rgba(176,146,70,';

/** The flight deck seen from above: non-skid, tyre marks, oil, and worn paint from the layout data. */
export function paintDeck(low: boolean, maxSize: number): THREE.CanvasTexture {
  const s = Math.min(low ? 12 : 24, Math.floor(maxSize / DECK_L)), W = DECK_L * s, H = DECK_W * s, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d')!;
  const X = (x: number): number => (x - DECK.x0) * s, Y = (y: number): number => (y - DECK.y0) * s;
  let seed = 11; const rnd = (): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) / 16777216; };
  // Base coat, blotched, from a small noise image stretched over the deck.
  const n = document.createElement('canvas'); n.width = 420; n.height = 135; const ng = n.getContext('2d')!, im = ng.createImageData(420, 135);
  for (let y = 0; y < 135; y++) for (let x = 0; x < 420; x++) { const v = fbm(x / 26, y / 26, 1024, 4, 3) * 0.7 + fbm(x / 5, y / 5, 1024, 2, 9) * 0.3, b = 50 + (v - 0.5) * 38, k = (y * 420 + x) * 4; im.data[k] = b * 0.95; im.data[k + 1] = b * 1.02; im.data[k + 2] = b * 1.05; im.data[k + 3] = 255; }
  ng.putImageData(im, 0, 0); g.imageSmoothingQuality = 'high'; g.drawImage(n, 0, 0, W, H);
  // Plate seams and tie-down points.
  g.strokeStyle = 'rgba(0,0,0,0.16)'; g.lineWidth = Math.max(1, 0.05 * s); g.beginPath(); for (let x = DECK.x0; x <= DECK.x1; x += 12) { g.moveTo(X(x), 0); g.lineTo(X(x), H); } for (let y = -24; y <= 24; y += 8) { g.moveTo(0, Y(y)); g.lineTo(W, Y(y)); } g.stroke();
  g.fillStyle = 'rgba(8,10,11,0.5)'; for (let x = DECK.x0 + 3; x < DECK.x1; x += 6) for (let y = -24; y <= 24; y += 4) g.fillRect(X(x) - 0.09 * s, Y(y) - 0.09 * s, 0.18 * s, 0.18 * s);
  for (let i = 0; i < 90; i++) { const x = rnd() * W, y = rnd() * H, r = (0.3 + rnd() * rnd() * 2.6) * s, q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgba(10,11,11,${0.1 + rnd() * 0.25})`); q.addColorStop(1, 'rgba(10,11,11,0)'); g.fillStyle = q; g.beginPath(); g.ellipse(x, y, r, r * (0.4 + rnd() * 0.6), rnd() * 3, 0, 7); g.fill(); }

  const line = (ax: number, ay: number, bx: number, by: number, w: number, col: string, dash?: number[]): void => { g.strokeStyle = col; g.lineWidth = w * s; g.setLineDash((dash ?? []).map((d) => d * s)); g.beginPath(); g.moveTo(X(ax), Y(ay)); g.lineTo(X(bx), Y(by)); g.stroke(); g.setLineDash([]); };
  const text = (t: string, x: number, y: number, size: number, rot: number, col: string): void => { g.save(); g.translate(X(x), Y(y)); g.rotate(rot); g.font = `${size * s}px "Saira Stencil One", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = col; g.fillText(t, 0, 0); g.restore(); };
  // Landing strip: edges, dashed centre, threshold bars, tyre rubber at the touchdown point.
  const dx = STRIP.to.x - STRIP.from.x, dy = STRIP.to.y - STRIP.from.y, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L, at = (a: number, o: number): [number, number] => [STRIP.from.x + ux * a - uy * o, STRIP.from.y + uy * a + ux * o];
  const seg = (a0: number, o0: number, a1: number, o1: number, w: number, col: string, dash?: number[]): void => { const p = at(a0, o0), q = at(a1, o1); line(p[0], p[1], q[0], q[1], w, col, dash); };
  for (let i = 0; i < 46; i++) { const o = (rnd() - 0.5) * 5, a = STRIP.touchdown - 4 + rnd() * 9; seg(a, o, a + 12 + rnd() * 34, o + (rnd() - 0.5) * 1.2, 0.28 + rnd() * 0.3, `rgba(9,10,11,${0.05 + rnd() * 0.12})`); }
  const hw = STRIP.width / 2; for (const e of [-1, 1]) seg(1, e * hw, L - 1, e * hw, 0.45, PAINT + '0.72)'); seg(6, 0, L - 2, 0, 0.5, PAINT + '0.8)', [6, 4]);
  for (let i = -3; i <= 3; i++) if (i) seg(1.5, i * 1.75, 8, i * 1.75, 0.8, PAINT + '0.66)'); seg(9.6, -hw, 9.6, hw, 0.6, PAINT + '0.7)');
  for (let w = 0; w < 4; w++) seg(STRIP.touchdown - 5.4 + w * 3.6, -hw - 1, STRIP.touchdown - 5.4 + w * 3.6, hw + 1, 0.16, 'rgba(12,13,14,0.9)');
  { const p = at(17, 0); text('27', p[0], p[1], 7.5, Math.atan2(uy, ux) + Math.PI / 2, PAINT + '0.55)'); }
  // Foul line on the starboard side of the strip.
  seg(2, hw + 1.6, L - 4, hw + 1.6, 0.3, YELLOW + '0.7)', [2.4, 1.2]);
  // Catapults: slot, shuttle track, side lines, hold-back plate.
  for (const [id, c] of Object.entries(CATS)) {
    line(c.from.x, c.from.y, c.to.x, c.to.y, 1.5, 'rgba(18,21,22,0.75)'); line(c.from.x, c.from.y, c.to.x, c.to.y, 0.22, 'rgba(3,4,4,1)'); for (const e of [-1, 1]) { line(c.from.x - 4, c.from.y + (e * c.width) / 2, c.to.x, c.to.y + (e * c.width) / 2, 0.22, PAINT + '0.5)', [3, 2]); line(c.from.x, c.from.y + e * 0.85, c.to.x, c.to.y + e * 0.85, 0.1, PAINT + '0.35)'); }
    g.fillStyle = 'rgba(30,33,34,0.9)'; g.fillRect(X(c.from.x - 10.5), Y(c.from.y - 3.4), 3.4 * s, 6.8 * s); g.strokeStyle = YELLOW + '0.55)'; g.lineWidth = 0.2 * s; g.strokeRect(X(c.from.x - 10.5), Y(c.from.y - 3.4), 3.4 * s, 6.8 * s); text(id === 'C1' ? '1' : '2', c.from.x - 13.5, c.from.y, 4.2, Math.PI / 2, PAINT + '0.6)');
    const q = g.createLinearGradient(X(c.from.x), 0, X(c.to.x), 0); q.addColorStop(0, 'rgba(8,9,9,0.0)'); q.addColorStop(0.7, 'rgba(8,9,9,0.28)'); q.addColorStop(1, 'rgba(8,9,9,0.35)'); g.fillStyle = q; g.fillRect(X(c.from.x), Y(c.from.y - 1.3), (c.to.x - c.from.x) * s, 2.6 * s);
  }
  // Spots, pad and lifts.
  for (const p of SPOTS) if (p.level === 0) {
    if (p.kind === 'park') {
      const c = Math.cos(p.h), sn = Math.sin(p.h), P = (f: number, r: number): [number, number] => [p.x + f * c - r * sn, p.y + f * sn + r * c]; const tick = (f0: number, r0: number, f1: number, r1: number, col: string, w = 0.2): void => { const a = P(f0, r0), b = P(f1, r1); line(a[0], a[1], b[0], b[1], w, col); };
      for (const r of [-1, 1]) for (const f of [-1, 1]) { tick(f * 5.1, r * 4.4, f * 3.4, r * 4.4, YELLOW + '0.75)'); tick(f * 5.1, r * 4.4, f * 5.1, r * 2.9, YELLOW + '0.75)'); } tick(-4.6, 0, 3.8, 0, YELLOW + '0.45)', 0.14); tick(3.8, -0.9, 3.8, 0.9, YELLOW + '0.6)', 0.18);
      const q = P(-3.3, 2.7); text(p.id, q[0], q[1], 2.1, p.h + Math.PI / 2, PAINT + '0.7)'); if (p.charger) { const o = P(-5.6, 0); g.fillStyle = 'rgba(12,14,15,0.95)'; g.fillRect(X(o[0]) - 0.5 * s, Y(o[1]) - 0.5 * s, s, s); g.strokeStyle = YELLOW + '0.7)'; g.lineWidth = 0.12 * s; g.strokeRect(X(o[0]) - 0.5 * s, Y(o[1]) - 0.5 * s, s, s); }
    } else if (p.kind === 'pad') { g.strokeStyle = PAINT + '0.5)'; g.lineWidth = 0.4 * s; g.beginPath(); g.arc(X(p.x), Y(p.y), 9.4 * s, 0, 7); g.stroke(); g.lineWidth = 0.25 * s; g.beginPath(); g.arc(X(p.x), Y(p.y), 6.2 * s, 0, 7); g.stroke(); }
  }
  for (const L2 of Object.values(LIFTS)) { const x0 = L2.x - L2.l / 2, y0 = L2.y - L2.w / 2; g.fillStyle = 'rgba(66,72,72,0.35)'; g.fillRect(X(x0), Y(y0), L2.l * s, L2.w * s); g.strokeStyle = YELLOW + '0.75)'; g.lineWidth = 0.5 * s; g.setLineDash([1.6 * s, 1.1 * s]); g.strokeRect(X(x0 - 0.45), Y(y0 - 0.45), (L2.l + 0.9) * s, (L2.w + 0.9) * s); g.setLineDash([]); text(L2.name.slice(-1), L2.x, L2.y, 5.4, Math.PI / 2, PAINT + '0.4)'); }
  text('27', 74, 12.5, 9, Math.PI / 2, PAINT + '0.62)');
  // Edge line, then wear: scrape the paint back with the same noise.
  g.strokeStyle = PAINT + '0.45)'; g.lineWidth = 0.35 * s; g.beginPath(); DECK.outline.forEach(([x, y], i) => { const px = X(x * 0.986), py = Y(y * 0.965); if (i) g.lineTo(px, py); else g.moveTo(px, py); }); g.closePath(); g.stroke();
  g.globalAlpha = 0.24; g.globalCompositeOperation = 'multiply'; g.drawImage(n, 60, 20, 300, 96, 0, 0, W, H); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  for (let i = 0; i < 260; i++) { const x = rnd() * W, y = rnd() * H, l = (0.5 + rnd() * 5) * s; g.strokeStyle = rnd() < 0.5 ? 'rgba(50,54,55,0.35)' : 'rgba(18,20,21,0.3)'; g.lineWidth = (0.04 + rnd() * 0.12) * s; const a = (rnd() - 0.5) * 0.8; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.flipY = false; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}
