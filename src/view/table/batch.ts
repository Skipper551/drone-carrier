import * as THREE from 'three';
import type { Vec2 } from '../../sim/index.ts';
import type { Face, GlyphAtlas } from './font.ts';
import { C } from './theme.ts';

/** How a fill is painted. Hatches are drawn in sheet pixels, so neighbouring shapes line up. */
export type Fill = 'solid' | 'hatch' | 'cross' | 'lines';
const MODE: Record<Fill, number> = { solid: 0, hatch: 2, cross: 3, lines: 4 }, GLYPH = 1;
const MAX_CLIPS = 16;

export interface TextOpts { size?: number; face?: Face; a?: number; align?: 'l' | 'c' | 'r'; base?: 'alpha' | 'middle' | 'top'; angle?: number; track?: number }

const VERT = /* glsl */ `
uniform vec4 uClip[${MAX_CLIPS}];
attribute vec4 acol; attribute vec2 auv; attribute vec4 ameta;
varying vec4 vCol; varying vec2 vUv; varying vec2 vPos; flat varying vec4 vClip; flat varying vec4 vMeta;
void main() {
  vCol = acol; vUv = auv; vPos = position.xy; vMeta = ameta; vClip = uClip[int(ameta.y + 0.5)];
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, 0.0, 1.0);
}`;
const FRAG = /* glsl */ `
uniform sampler2D uAtlas; uniform float uGain;
varying vec4 vCol; varying vec2 vUv; varying vec2 vPos; flat varying vec4 vClip; flat varying vec4 vMeta;
float stripes(float c, float gap, float w) {
  float d = abs(mod(c, gap) - gap * 0.5);
  return clamp((w * 0.5 - d) / max(fwidth(c), 1e-4) + 0.5, 0.0, 1.0);
}
void main() {
  if (vPos.x < vClip.x || vPos.y < vClip.y || vPos.x > vClip.z || vPos.y > vClip.w) discard;
  float a = vCol.a; int m = int(vMeta.x + 0.5); float w = vMeta.w / 16.0;
  if (m == 1) a *= texture2D(uAtlas, vUv).a;
  else if (m == 2) a *= stripes((vPos.x + vPos.y) * 0.70710678, vMeta.z, w);
  else if (m == 3) a *= max(stripes((vPos.x + vPos.y) * 0.70710678, vMeta.z, w), stripes((vPos.x - vPos.y) * 0.70710678, vMeta.z, w));
  else if (m == 4) a *= stripes(vPos.y, vMeta.z, w);
  if (a < 0.002) discard;
  vec3 c = vCol.rgb;
  gl_FragColor = vec4(mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)) * uGain, 1.0);
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * a, a);
}`;

const TRIS = new WeakMap<object, number[]>();

/** Triangulate a simple polygon by clipping ears. Cached by the identity of the shape. */
export function triangulate(key: object, X: ArrayLike<number>, Y: ArrayLike<number>, n: number): number[] {
  const hit = TRIS.get(key); if (hit) return hit;
  let area = 0; for (let i = 0, j = n - 1; i < n; j = i++) area += X[j]! * Y[i]! - X[i]! * Y[j]!;
  const v: number[] = []; for (let i = 0; i < n; i++) v.push(area > 0 ? i : n - 1 - i);
  const cross = (a: number, b: number, c: number): number => (X[b]! - X[a]!) * (Y[c]! - Y[a]!) - (Y[b]! - Y[a]!) * (X[c]! - X[a]!);
  const out: number[] = []; let guard = n * n;
  while (v.length > 3 && guard-- > 0) {
    let cut = false;
    for (let i = 0; i < v.length; i++) {
      const a = v[(i + v.length - 1) % v.length]!, b = v[i]!, c = v[(i + 1) % v.length]!;
      if (cross(a, b, c) <= 1e-9) { if (Math.abs(cross(a, b, c)) <= 1e-9) { v.splice(i, 1); cut = true; break; } continue; }
      let clear = true;
      for (const p of v) if (p !== a && p !== b && p !== c && cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0) { clear = false; break; }
      if (clear) { out.push(a, b, c); v.splice(i, 1); cut = true; break; }
    }
    if (!cut) break;
  }
  if (v.length === 3) out.push(v[0]!, v[1]!, v[2]!);
  TRIS.set(key, out); return out;
}

/**
 * Immediate-mode vector drawing in sheet pixels: call `begin`, draw back to front, call `end`.
 * One draw call. Edges carry their own one-pixel feather, so lines are smooth without MSAA.
 */
export class HoloBatch {
  readonly mesh: THREE.Mesh;
  /** Multiplies every alpha. */
  alpha = 1;
  /** Below 1 mixes every colour towards the table glass: a layer that is present but not in focus. */
  lum = 1;
  /** Size of one device pixel in sheet pixels. */
  px = 1;
  private geo = new THREE.BufferGeometry();
  private mat: THREE.ShaderMaterial;
  private pos: Float32Array; private col: Uint8Array; private uv: Float32Array; private meta: Uint8Array; private idx: Uint32Array;
  private nv = 0; private ni = 0; private full = false;
  private r = 0; private g = 0; private b = 0; private a = 1;
  private mode = 0; private gap = 7; private wide = 24; private clipAt = 0; private clipN = 1; private clipStack: number[] = [];
  private clips = Array.from({ length: MAX_CLIPS }, () => new THREE.Vector4(-1e6, -1e6, 1e6, 1e6));
  private X = new Float64Array(8192); private Y = new Float64Array(8192);

  constructor(private atlas: GlyphAtlas, readonly maxVerts = 90000) {
    const maxIdx = maxVerts * 3;
    this.pos = new Float32Array(maxVerts * 2); this.col = new Uint8Array(maxVerts * 4); this.uv = new Float32Array(maxVerts * 2); this.meta = new Uint8Array(maxVerts * 4); this.idx = new Uint32Array(maxIdx);
    const attr = (name: string, arr: Float32Array | Uint8Array, n: number, norm = false): void => { this.geo.setAttribute(name, new THREE.BufferAttribute(arr, n, norm).setUsage(THREE.DynamicDrawUsage)); };
    attr('position', this.pos, 2); attr('acol', this.col, 4, true); attr('auv', this.uv, 2); attr('ameta', this.meta, 4);
    this.geo.setIndex(new THREE.BufferAttribute(this.idx, 1).setUsage(THREE.DynamicDrawUsage)); this.geo.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uClip: { value: this.clips }, uAtlas: { value: atlas.texture }, uGain: { value: 1 } }, vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
    });
    this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); this.mesh = new THREE.Mesh(this.geo, this.mat); this.mesh.frustumCulled = false; this.mesh.raycast = () => {};
  }
  set gain(v: number) { this.mat.uniforms.uGain!.value = v; }
  get verts(): number { return this.nv; }
  get tris(): number { return this.ni / 3; }

  begin(): void { this.nv = this.ni = 0; this.full = false; this.clipN = 1; this.clipAt = 0; this.clipStack.length = 0; this.alpha = 1; this.lum = 1; }
  end(): void {
    const put = (name: string, n: number): void => { const at = this.geo.getAttribute(name) as THREE.BufferAttribute; at.clearUpdateRanges(); at.addUpdateRange(0, n); at.needsUpdate = true; };
    put('position', this.nv * 2); put('acol', this.nv * 4); put('auv', this.nv * 2); put('ameta', this.nv * 4);
    const ix = this.geo.index!; ix.clearUpdateRanges(); ix.addUpdateRange(0, this.ni); ix.needsUpdate = true;
    this.geo.setDrawRange(0, this.ni);
  }

  /** Everything until `unclip` is cut to this rectangle, itself cut to the one around it. */
  clip(x: number, y: number, w: number, h: number): void {
    this.clipStack.push(this.clipAt);
    if (this.clipN >= MAX_CLIPS) return;
    const o = this.clips[this.clipAt]!, c = this.clips[this.clipN]!;
    c.set(Math.max(x, o.x), Math.max(y, o.y), Math.min(x + w, o.z), Math.min(y + h, o.w)); this.clipAt = this.clipN++;
  }
  unclip(): void { this.clipAt = this.clipStack.pop() ?? 0; }

  snap(v: number): number { return Math.round(v / this.px) * this.px; }

  // ---- raw vertices ----------------------------------------------------------------------------

  private paint(color: number, a: number, fill: Fill = 'solid', gap = 7, wide = 1.5): void {
    const l = this.lum, G = C.ground, m = (s: number): number => { const g = (G >> s) & 255; return g + (((color >> s) & 255) - g) * l; };
    this.r = m(16); this.g = m(8); this.b = m(0); this.a = Math.min(1, a * this.alpha); this.mode = MODE[fill]; this.gap = gap; this.wide = Math.round(wide * 16);
  }
  private room(v: number, i: number): boolean {
    if (this.nv + v <= this.maxVerts && this.ni + i <= this.idx.length) return true;
    if (!this.full) { this.full = true; console.warn('Table batch is full'); }
    return false;
  }
  private v(x: number, y: number, k = 1, u = 0, w = 0): number {
    const n = this.nv++, n2 = n * 2, n4 = n * 4;
    this.pos[n2] = x; this.pos[n2 + 1] = y; this.uv[n2] = u; this.uv[n2 + 1] = w;
    this.col[n4] = this.r; this.col[n4 + 1] = this.g; this.col[n4 + 2] = this.b; this.col[n4 + 3] = this.a * k * 255;
    this.meta[n4] = this.mode; this.meta[n4 + 1] = this.clipAt; this.meta[n4 + 2] = this.gap; this.meta[n4 + 3] = this.wide;
    return n;
  }
  private t(a: number, b: number, c: number): void { const i = this.ni; this.idx[i] = a; this.idx[i + 1] = b; this.idx[i + 2] = c; this.ni = i + 3; }
  private q(a: number, b: number, c: number, d: number): void { this.t(a, b, c); this.t(a, c, d); }

  // ---- fills -----------------------------------------------------------------------------------

  /** Axis-aligned rectangle on whole device pixels. */
  rect(x: number, y: number, w: number, h: number, color: number, a = 1, fill: Fill = 'solid', gap?: number, wide?: number): void {
    if (w <= 0 || h <= 0 || !this.room(4, 6)) return;
    this.paint(color, a, fill, gap, wide);
    const x0 = this.snap(x), y0 = this.snap(y), x1 = Math.max(x0 + this.px, this.snap(x + w)), y1 = Math.max(y0 + this.px, this.snap(y + h));
    this.q(this.v(x0, y0), this.v(x1, y0), this.v(x1, y1), this.v(x0, y1));
  }

  /** Any simple polygon. Pass the constant shape it came from as `key` to reuse its triangles. */
  poly(pts: readonly Vec2[], color: number, a = 1, fill: Fill = 'solid', key: object = pts, gap?: number, wide?: number): void {
    const n = pts.length; if (n < 3) return;
    for (let i = 0; i < n; i++) { this.X[i] = pts[i]!.x; this.Y[i] = pts[i]!.y; }
    this.paint(color, a, fill, gap, wide); this.fillXY(n, key);
  }
  disc(x: number, y: number, r: number, color: number, a = 1, fill: Fill = 'solid'): void {
    const n = Math.max(8, Math.min(72, Math.ceil(r * 1.6) + 6));
    for (let i = 0; i < n; i++) { const t = (i / n) * Math.PI * 2; this.X[i] = x + Math.cos(t) * r; this.Y[i] = y + Math.sin(t) * r; }
    this.paint(color, a, fill); this.fillXY(n, null);
  }
  private fillXY(n: number, key: object | null): void {
    if (!this.room(n * 2, n * 9)) return;
    const X = this.X, Y = this.Y, f = this.px / 2; let area = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) area += X[j]! * Y[i]! - X[i]! * Y[j]!;
    const o = area > 0 ? 1 : -1, base = this.nv;
    for (let i = 0; i < n; i++) {
      const h = (i + n - 1) % n, j = (i + 1) % n;
      let ax = X[i]! - X[h]!, ay = Y[i]! - Y[h]!, bx = X[j]! - X[i]!, by = Y[j]! - Y[i]!;
      const al = Math.hypot(ax, ay) || 1, bl = Math.hypot(bx, by) || 1; ax /= al; ay /= al; bx /= bl; by /= bl;
      let nx = (ay + by) * o, ny = -(ax + bx) * o; const l2 = nx * nx + ny * ny, k = l2 > 0.25 ? 2 / l2 : 1 / (Math.sqrt(l2) || 1); nx *= k * f; ny *= k * f;
      this.v(X[i]! - nx, Y[i]! - ny); this.v(X[i]! + nx, Y[i]! + ny, 0);
    }
    if (key) { const T = triangulate(key, X, Y, n); for (let i = 0; i < T.length; i += 3) this.t(base + T[i]! * 2, base + T[i + 1]! * 2, base + T[i + 2]! * 2); }
    else for (let i = 1; i < n - 1; i++) this.t(base, base + i * 2, base + i * 2 + 2);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.q(base + i * 2, base + i * 2 + 1, base + j * 2 + 1, base + j * 2); }
  }

  // ---- lines -----------------------------------------------------------------------------------

  line(x0: number, y0: number, x1: number, y1: number, w: number, color: number, a = 1): void {
    this.X[0] = x0; this.Y[0] = y0; this.X[1] = x1; this.Y[1] = y1; this.paint(color, a); this.strokeXY(0, 2, w, false);
  }
  polyline(pts: readonly Vec2[], w: number, color: number, a = 1, closed = false): void {
    const n = Math.min(pts.length, 4000); for (let i = 0; i < n; i++) { this.X[i] = pts[i]!.x; this.Y[i] = pts[i]!.y; }
    this.paint(color, a); this.strokeXY(0, n, w, closed);
  }
  frame(x: number, y: number, w: number, h: number, lw: number, color: number, a = 1): void {
    this.rect(x, y, w, lw, color, a); this.rect(x, y + h - lw, w, lw, color, a); this.rect(x, y + lw, lw, h - 2 * lw, color, a); this.rect(x + w - lw, y + lw, lw, h - 2 * lw, color, a);
  }
  dashed(pts: readonly Vec2[], w: number, color: number, a = 1, on = 8, off = 6, phase = 0, closed = false): void {
    const src = closed ? [...pts, pts[0]!] : pts; if (src.length < 2) return; this.paint(color, a);
    const cyc = on + off; let at = ((phase % cyc) + cyc) % cyc, m = 0; const S = 4096, X = this.X, Y = this.Y;
    const add = (x: number, y: number): void => { if (m < 4000) { X[S + m] = x; Y[S + m] = y; m++; } };
    const done = (): void => { if (m > 1) this.strokeXY(S, m, w, false); m = 0; };
    if (at < on) add(src[0]!.x, src[0]!.y);
    for (let i = 1; i < src.length; i++) {
      const p = src[i - 1]!, q = src[i]!, l = Math.hypot(q.x - p.x, q.y - p.y); let d = 0;
      while (d < l - 1e-6) {
        const pen = at < on, left = (pen ? on : cyc) - at, go = Math.min(left, l - d); d += go; at += go;
        const x = p.x + (q.x - p.x) * (d / l), y = p.y + (q.y - p.y) * (d / l), turn = go >= left - 1e-9;
        if (pen) { add(x, y); if (turn) { done(); at = on; } } else if (turn) { at = 0; add(x, y); }
      }
    }
    done();
  }
  arc(x: number, y: number, r: number, a0: number, a1: number, w: number, color: number, a = 1): void {
    if (r <= 0) return;
    const span = Math.abs(a1 - a0), full = span >= Math.PI * 2 - 1e-6, n = Math.max(3, Math.min(180, Math.ceil(span * Math.sqrt(r) * 2.2) + 2)), m = full ? n : n + 1;
    for (let i = 0; i < m; i++) { const t = a0 + ((a1 - a0) * i) / n; this.X[i] = x + Math.cos(t) * r; this.Y[i] = y + Math.sin(t) * r; }
    this.paint(color, a); this.strokeXY(0, m, w, full);
  }
  ring(x: number, y: number, r: number, w: number, color: number, a = 1): void { this.arc(x, y, r, 0, Math.PI * 2, w, color, a); }
  dashedRing(x: number, y: number, r: number, w: number, color: number, a = 1, on = 6, off = 6): void {
    if (r <= 1) return; const n = Math.max(6, Math.round((Math.PI * 2 * r) / (on + off))), k = on / (on + off);
    if (n > 240) { this.ring(x, y, r, w, color, a * 0.6); return; }
    for (let i = 0; i < n; i++) this.arc(x, y, r, (i / n) * Math.PI * 2, ((i + k) / n) * Math.PI * 2, w, color, a);
  }

  /** Stroke the scratch points from `s`, with mitred joins and bevels where the corner is too sharp. */
  private strokeXY(s: number, count: number, w: number, closed: boolean): void {
    const X = this.X, Y = this.Y; let n = 0;
    for (let i = 0; i < count; i++) { const x = X[s + i]!, y = Y[s + i]!; if (n && Math.abs(x - X[s + n - 1]!) + Math.abs(y - Y[s + n - 1]!) < 1e-3) continue; X[s + n] = x; Y[s + n] = y; n++; }
    if (closed && n > 2 && Math.abs(X[s]! - X[s + n - 1]!) + Math.abs(Y[s]! - Y[s + n - 1]!) < 1e-3) n--;
    if (n < 2) return; if (n < 3) closed = false;
    if (!this.room(n * 9 + 16, n * 21 + 36)) return;
    const px = this.px, thin = w < px, inner = thin ? 0 : (w - px) / 2, outer = thin ? px : (w + px) / 2, keep = this.a; if (thin) this.a *= w / px;
    const sec = (x: number, y: number, nx: number, ny: number, k: number): number => {
      const b = this.nv; this.v(x + nx * outer, y + ny * outer, 0); this.v(x + nx * inner, y + ny * inner, k); this.v(x - nx * inner, y - ny * inner, k); this.v(x - nx * outer, y - ny * outer, 0); return b;
    };
    const link = (b: number, c: number): void => { this.q(b, b + 1, c + 1, c); if (inner > 0) this.q(b + 1, b + 2, c + 2, c + 1); this.q(b + 2, b + 3, c + 3, c + 2); };
    const segs = closed ? n : n - 1; let first = -1, prev = -1;
    const dir = (i: number): [number, number, number] => { const j = (i + 1) % n, dx = X[s + j]! - X[s + i]!, dy = Y[s + j]! - Y[s + i]!, l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l, l]; };
    for (let i = 0; i < segs; i++) {
      const [dx, dy, l] = dir(i), x = X[s + i]!, y = Y[s + i]!, nx = -dy, ny = dx;
      if (i === 0 && !closed) { const f = Math.min(px / 2, l / 2), b0 = sec(x - dx * f, y - dy * f, nx, ny, 0); prev = sec(x + dx * f, y + dy * f, nx, ny, 1); link(b0, prev); }
      else {
        const [ex, ey] = dir((i + n - 1) % n), mx = nx - ey, my = ny + ex, k = 2 / (mx * mx + my * my || 1e-6);
        // A mitre is fine until the corner folds back. Then end one segment square, start the next, and fill the wedge.
        if (k <= 5) { const b = sec(x, y, mx * k, my * k, 1); if (prev >= 0) link(prev, b); else first = b; prev = b; }
        else {
          const b = sec(x, y, -ey, ex, 1), c = sec(x, y, nx, ny, 1); if (prev >= 0) link(prev, b); else first = b;
          if (ex * dy - ey * dx > 0) this.t(b + 2, c + 2, b + 1); else this.t(b + 1, c + 1, b + 2);
          prev = c;
        }
      }
      if (i === segs - 1 && !closed) { const ex = X[s + n - 1]!, ey = Y[s + n - 1]!, f = Math.min(px / 2, l / 2), b = sec(ex - dx * f, ey - dy * f, nx, ny, 1); link(prev, b); link(b, sec(ex + dx * f, ey + dy * f, nx, ny, 0)); }
    }
    if (closed && first >= 0) link(prev, first);
    this.a = keep;
  }

  // ---- marks -----------------------------------------------------------------------------------

  /** Filled arrowhead with its tip at x, y pointing along `dir`. */
  arrow(x: number, y: number, dir: number, size: number, color: number, a = 1): void {
    const c = Math.cos(dir), s = Math.sin(dir), l = size, h = size * 0.42, X = this.X, Y = this.Y;
    X[0] = x; Y[0] = y; X[1] = x - c * l - s * h; Y[1] = y - s * l + c * h; X[2] = x - c * l + s * h; Y[2] = y - s * l - c * h; this.paint(color, a); this.fillXY(3, null);
  }
  chevron(x: number, y: number, dir: number, size: number, w: number, color: number, a = 1): void {
    const c = Math.cos(dir), s = Math.sin(dir), l = size * 0.55, h = size * 0.5, X = this.X, Y = this.Y;
    X[0] = x - c * l - s * h; Y[0] = y - s * l + c * h; X[1] = x; Y[1] = y; X[2] = x - c * l + s * h; Y[2] = y - s * l - c * h; this.paint(color, a); this.strokeXY(0, 3, w, false);
  }

  textWidth(text: string, size = 12, face: Face = 'sans', track = 0): number { return this.atlas.width(face, size, text) + track * text.length; }
  /** Returns the width drawn. */
  text(text: string, x: number, y: number, color: number, o: TextOpts = {}): number {
    const size = o.size ?? 12, face = o.face ?? 'sans', track = o.track ?? 0, w = this.textWidth(text, size, face, track), al = o.align ?? 'l';
    if (!this.room(text.length * 4, text.length * 6)) return w;
    const dx = al === 'c' ? -w / 2 : al === 'r' ? -w : 0, dy = o.base === 'middle' ? size * 0.36 : o.base === 'top' ? size * 0.76 : 0;
    this.paint(color, o.a ?? 1); this.mode = GLYPH; const c = Math.cos(o.angle ?? 0), s = Math.sin(o.angle ?? 0), flat = !o.angle;
    const ox = flat ? this.snap(x + dx) : x, oy = flat ? this.snap(y + dy) : y; let at = flat ? 0 : dx;
    for (const ch of text) {
      const g = this.atlas.glyph(face, size, ch);
      if (ch !== ' ') {
        if (flat) { const x0 = this.snap(ox + at) + g.ox, y0 = oy + g.oy; this.q(this.v(x0, y0, 1, g.u0, g.v0), this.v(x0 + g.w, y0, 1, g.u1, g.v0), this.v(x0 + g.w, y0 + g.h, 1, g.u1, g.v1), this.v(x0, y0 + g.h, 1, g.u0, g.v1)); }
        else { const p = (lx: number, ly: number, u: number, v: number): number => this.v(ox + lx * c - ly * s, oy + lx * s + ly * c, 1, u, v), x0 = at + g.ox, y0 = dy + g.oy; this.q(p(x0, y0, g.u0, g.v0), p(x0 + g.w, y0, g.u1, g.v0), p(x0 + g.w, y0 + g.h, g.u1, g.v1), p(x0, y0 + g.h, g.u0, g.v1)); }
      }
      at += g.adv + track;
    }
    return w;
  }
  /** Text on a plate of table glass, for words that must stay readable over anything. */
  plate(text: string, x: number, y: number, color: number, o: TextOpts & { pad?: number; bg?: number; bgA?: number; edge?: number } = {}): { x: number; y: number; w: number; h: number } {
    const size = o.size ?? 11, pad = o.pad ?? 4, w = this.textWidth(text, size, o.face ?? 'sans', o.track ?? 0) + pad * 2, h = size + pad + 2, al = o.align ?? 'l';
    const x0 = al === 'c' ? x - w / 2 : al === 'r' ? x - w : x, y0 = y - h / 2;
    this.rect(x0, y0, w, h, o.bg ?? C.ground, o.bgA ?? 0.88); if (o.edge !== undefined) this.frame(x0, y0, w, h, 1, o.edge, o.a ?? 1);
    this.text(text, x0 + pad, y, color, { ...o, align: 'l', base: 'middle', size }); return { x: x0, y: y0, w, h };
  }
  dispose(): void { this.geo.dispose(); this.mat.dispose(); }
}
