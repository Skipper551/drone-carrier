import '@fontsource/b612/latin-400.css';
import '@fontsource/b612/latin-700.css';
import '@fontsource/b612-mono/latin-400.css';
import '@fontsource/b612-mono/latin-700.css';
import './colon.css';
import * as THREE from 'three';

/** B612 was drawn for cockpit displays: the same faces are used here and in the DOM panels. */
export type Face = 'sans' | 'bold' | 'mono' | 'monoBold';
const CSS: Record<Face, [string, string]> = {
  sans: ['400', '"B612", sans-serif'], bold: ['700', '"B612", sans-serif'],
  mono: ['400', '"DC Colon", "B612 Mono", monospace'], monoBold: ['700', '"DC Colon", "B612 Mono", monospace'],
};
export const cssFont = (face: Face, px: number): string => `${CSS[face][0]} ${px}px ${CSS[face][1]}`;

/** Resolves when all faces can be drawn on a canvas. Never rejects: a fallback face is better than nothing. */
export async function fontsReady(): Promise<void> {
  try { await Promise.all((Object.keys(CSS) as Face[]).map((f) => document.fonts.load(cssFont(f, 16), 'AaBb 0189'))); } catch { /* fall back */ }
}

export interface Glyph { u0: number; v0: number; u1: number; v1: number; w: number; h: number; ox: number; oy: number; adv: number }

const PAD = 1;

/**
 * Glyphs rasterised at the exact device size they are shown at, so text on the table is as crisp
 * as the browser's own. New sizes and characters are added when first asked for.
 */
export class GlyphAtlas {
  readonly texture: THREE.CanvasTexture;
  /** Goes up when old texture coordinates stop being valid. */
  version = 0;
  /** Device pixels per sheet pixel. */
  scale = 1;
  private canvas = document.createElement('canvas');
  private g: CanvasRenderingContext2D;
  private map = new Map<string, Glyph>();
  private x = 0; private y = 0; private row = 0; private dirty = false; private font = '';

  constructor(private size = 1024) {
    this.canvas.width = this.canvas.height = size;
    this.g = this.canvas.getContext('2d', { willReadFrequently: false })!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    Object.assign(this.texture, { flipY: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  }
  setScale(scale: number): void { if (Math.abs(scale - this.scale) > 1e-6) { this.scale = scale; this.reset(); } }
  reset(): void { this.g.clearRect(0, 0, this.size, this.size); this.map.clear(); this.x = this.y = this.row = 0; this.font = ''; this.version++; this.dirty = true; }

  glyph(face: Face, px: number, ch: string): Glyph {
    const key = face + px + ch, hit = this.map.get(key); if (hit) return hit;
    const g = this.g, k = this.scale, font = cssFont(face, px * k);
    if (this.font !== font) { g.font = font; this.font = font; g.textBaseline = 'alphabetic'; g.fillStyle = '#fff'; }
    const m = g.measureText(ch), l = Math.ceil(m.actualBoundingBoxLeft) + PAD, r = Math.ceil(m.actualBoundingBoxRight) + PAD,
      a = Math.ceil(m.actualBoundingBoxAscent) + PAD, d = Math.ceil(m.actualBoundingBoxDescent) + PAD, w = Math.max(1, l + r), h = Math.max(1, a + d);
    if (this.x + w > this.size) { this.x = 0; this.y += this.row; this.row = 0; }
    if (this.y + h > this.size) this.reset();
    g.fillText(ch, this.x + l, this.y + a); this.dirty = true;
    const s = this.size, out: Glyph = { u0: this.x / s, v0: this.y / s, u1: (this.x + w) / s, v1: (this.y + h) / s, w: w / k, h: h / k, ox: -l / k, oy: -a / k, adv: m.width / k };
    this.x += w + 1; this.row = Math.max(this.row, h + 1); this.map.set(key, out); return out;
  }
  width(face: Face, px: number, text: string): number { let w = 0; for (const ch of text) w += this.glyph(face, px, ch).adv; return w; }
  /** Upload if anything was added since the last call. */
  flush(): void { if (this.dirty) { this.texture.needsUpdate = true; this.dirty = false; } }
}
