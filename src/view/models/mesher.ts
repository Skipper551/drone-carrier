import * as THREE from 'three';

/** What a surface is made of. Colour is sRGB hex, `glow` multiplies the colour as emitted light. */
export interface Paint { color: number; rough?: number; metal?: number; glow?: number; tag?: number }

type V3 = [number, number, number];
const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Color();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

/**
 * Builds one merged BufferGeometry out of many simple solids, so a whole room or a whole ship is
 * one draw call. Every vertex carries colour, roughness, metalness and glow (attribute `aMat`,
 * read by surfaceMaterial), plus a free `tag` number for animated parts.
 */
export class Mesher {
  private pos: number[] = []; private nor: number[] = []; private col: number[] = []; private mat: number[] = []; private uvs: number[] = [];
  private stack: THREE.Matrix4[] = []; private m = new THREE.Matrix4(); private nm = new THREE.Matrix3(); private flip = false;
  private r = 1; private g = 1; private b = 1; private rough = 0.8; private metal = 0; private glow = 0; private tag = 0;

  get triangles(): number { return this.pos.length / 9; }

  paint(p: Paint): this {
    _c.set(p.color); this.r = _c.r; this.g = _c.g; this.b = _c.b;
    this.rough = p.rough ?? 0.8; this.metal = p.metal ?? 0; this.glow = p.glow ?? 0; this.tag = p.tag ?? 0; return this;
  }
  private carry: ((x: number, y: number, z: number) => [number, number]) | null = null;
  /** While drawing `fn`, every corner takes two numbers of its own along in `uv`: the axle a rotor turns about, or how far behind its hinge a flap reaches. */
  moving(carry: (x: number, y: number, z: number) => [number, number], fn: () => void): this { this.carry = carry; fn(); this.carry = null; return this; }
  private refresh(): void { this.nm.getNormalMatrix(this.m); this.flip = this.m.determinant() < 0; }
  /** Draw `fn` in a moved, turned (Euler XYZ, radians) and scaled frame. */
  at(x: number, y: number, z: number, fn: () => void, rx = 0, ry = 0, rz = 0, s: number | V3 = 1): this {
    this.stack.push(this.m.clone());
    _s.set(typeof s === 'number' ? s : s[0], typeof s === 'number' ? s : s[1], typeof s === 'number' ? s : s[2]);
    _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s);
    this.m.multiply(_m); this.refresh(); fn(); this.m = this.stack.pop()!; this.refresh(); return this;
  }
  private vert(p: V3, n: THREE.Vector3, u = 0, v = 0): void {
    _v.set(p[0], p[1], p[2]).applyMatrix4(this.m); this.pos.push(_v.x, _v.y, _v.z); if (this.carry) [u, v] = this.carry(_v.x, _v.y, _v.z);
    _v.copy(n).applyMatrix3(this.nm).normalize(); this.nor.push(_v.x, _v.y, _v.z);
    this.col.push(this.r, this.g, this.b); this.mat.push(this.rough, this.metal, this.glow, this.tag); this.uvs.push(u, v);
  }
  /** Counter-clockwise seen from outside. */
  tri(a: V3, b: V3, c: V3, n?: V3, uv: [number, number, number, number, number, number] = [0, 0, 1, 0, 1, 1]): this {
    let nn: THREE.Vector3;
    if (n) nn = new THREE.Vector3(n[0], n[1], n[2]);
    else { _a.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); _b.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]); nn = new THREE.Vector3().crossVectors(_a, _b).normalize(); }
    if (!this.flip) { this.vert(a, nn, uv[0], uv[1]); this.vert(b, nn, uv[2], uv[3]); this.vert(c, nn, uv[4], uv[5]); }
    else { this.vert(a, nn, uv[0], uv[1]); this.vert(c, nn, uv[4], uv[5]); this.vert(b, nn, uv[2], uv[3]); }
    return this;
  }
  /** Triangle with its own normal at each corner, for smooth shapes. */
  triN(a: V3, b: V3, c: V3, na: V3, nb: V3, nc: V3): this {
    const A = new THREE.Vector3(...na), B = new THREE.Vector3(...nb), C = new THREE.Vector3(...nc);
    if (!this.flip) { this.vert(a, A); this.vert(b, B); this.vert(c, C); } else { this.vert(a, A); this.vert(c, C); this.vert(b, B); }
    return this;
  }
  quad(a: V3, b: V3, c: V3, d: V3, n?: V3): this { this.tri(a, b, c, n, [0, 0, 1, 0, 1, 1]); return this.tri(a, c, d, n, [0, 0, 1, 1, 0, 1]); }

  /** Box centred on the current origin. `bevel` chamfers the edges, which is what catches the light. */
  box(w: number, h: number, d: number, bevel = 0): this {
    const x = w / 2, y = h / 2, z = d / 2, b = Math.min(bevel, x * 0.9, y * 0.9, z * 0.9);
    if (b <= 0) {
      this.quad([-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]); this.quad([x, -y, -z], [-x, -y, -z], [-x, y, -z], [x, y, -z]);
      this.quad([x, -y, z], [x, -y, -z], [x, y, -z], [x, y, z]); this.quad([-x, -y, -z], [-x, -y, z], [-x, y, z], [-x, y, -z]);
      this.quad([-x, y, z], [x, y, z], [x, y, -z], [-x, y, -z]); this.quad([-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z]);
      return this;
    }
    const X = x - b, Y = y - b, Z = z - b;
    this.quad([-X, -Y, z], [X, -Y, z], [X, Y, z], [-X, Y, z]); this.quad([X, -Y, -z], [-X, -Y, -z], [-X, Y, -z], [X, Y, -z]);
    this.quad([x, -Y, Z], [x, -Y, -Z], [x, Y, -Z], [x, Y, Z]); this.quad([-x, -Y, -Z], [-x, -Y, Z], [-x, Y, Z], [-x, Y, -Z]);
    this.quad([-X, y, Z], [X, y, Z], [X, y, -Z], [-X, y, -Z]); this.quad([-X, -y, -Z], [X, -y, -Z], [X, -y, Z], [-X, -y, Z]);
    // Twelve edges.
    this.quad([-X, Y, z], [X, Y, z], [X, y, Z], [-X, y, Z]); this.quad([X, Y, -z], [-X, Y, -z], [-X, y, -Z], [X, y, -Z]);
    this.quad([-X, -y, Z], [X, -y, Z], [X, -Y, z], [-X, -Y, z]); this.quad([X, -y, -Z], [-X, -y, -Z], [-X, -Y, -z], [X, -Y, -z]);
    this.quad([x, Y, Z], [x, Y, -Z], [X, y, -Z], [X, y, Z]); this.quad([-x, Y, -Z], [-x, Y, Z], [-X, y, Z], [-X, y, -Z]);
    this.quad([X, -y, Z], [X, -y, -Z], [x, -Y, -Z], [x, -Y, Z]); this.quad([-X, -y, -Z], [-X, -y, Z], [-x, -Y, Z], [-x, -Y, -Z]);
    this.quad([X, -Y, z], [x, -Y, Z], [x, Y, Z], [X, Y, z]); this.quad([-x, -Y, Z], [-X, -Y, z], [-X, Y, z], [-x, Y, Z]);
    this.quad([x, -Y, -Z], [X, -Y, -z], [X, Y, -z], [x, Y, -Z]); this.quad([-X, -Y, -z], [-x, -Y, -Z], [-x, Y, -Z], [-X, Y, -z]);
    for (const sx of [1, -1]) for (const sy of [1, -1]) for (const sz of [1, -1]) {
      const a: V3 = [sx * x, sy * Y, sz * Z], bb: V3 = [sx * X, sy * y, sz * Z], c: V3 = [sx * X, sy * Y, sz * z];
      if (sx * sy * sz > 0) this.tri(a, bb, c); else this.tri(a, c, bb);
    }
    return this;
  }
  /** Box given by its corner and size, handy for architecture. */
  slab(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, bevel = 0): this {
    return this.at((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, () => this.box(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), bevel));
  }
  /** Cylinder or cone along +y, standing on the origin. */
  cyl(r0: number, r1: number, h: number, seg = 12, caps = true): this {
    const sl = (r0 - r1) / h;
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2, b = ((i + 1) / seg) * Math.PI * 2, ca = Math.cos(a), sa = -Math.sin(a), cb = Math.cos(b), sb = -Math.sin(b);
      const na: V3 = [ca, sl, sa], nb: V3 = [cb, sl, sb], p0: V3 = [r0 * ca, 0, r0 * sa], p1: V3 = [r0 * cb, 0, r0 * sb], q0: V3 = [r1 * ca, h, r1 * sa], q1: V3 = [r1 * cb, h, r1 * sb];
      if (r0 > 0) this.triN(p0, p1, q1, na, nb, nb); if (r1 > 0) this.triN(p0, q1, q0, na, nb, na);
      if (caps && r0 > 0) this.tri([0, 0, 0], p1, p0, [0, -1, 0]); if (caps && r1 > 0) this.tri([0, h, 0], q0, q1, [0, 1, 0]);
    }
    return this;
  }
  /** Round bar from one point to another. */
  bar(a: V3, b: V3, r: number, seg = 6, r1 = r): this {
    const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = dir.length(); if (len < 1e-6) return this;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.divideScalar(len)), e = new THREE.Euler().setFromQuaternion(q);
    return this.at(a[0], a[1], a[2], () => this.cyl(r, r1, len, seg), e.x, e.y, e.z);
  }
  /** Pipe through several points. */
  pipe(pts: V3[], r: number, seg = 6): this {
    for (let i = 1; i < pts.length; i++) this.bar(pts[i - 1]!, pts[i]!, r, seg);
    for (let i = 1; i < pts.length - 1; i++) this.at(...pts[i]!, () => this.ball(r * 1.02, seg, 4));
    return this;
  }
  ball(r: number, seg = 10, rings = 6, sy = 1, sz = 1): this {
    const P = (i: number, j: number): V3 => { const t = (j / rings) * Math.PI, f = (i / seg) * Math.PI * 2; return [Math.sin(t) * Math.cos(f), Math.cos(t), -Math.sin(t) * Math.sin(f)]; };
    const S = (p: V3): V3 => [p[0] * r, p[1] * r * sy, p[2] * r * sz], N = (p: V3): V3 => [p[0], p[1] / sy, p[2] / sz];
    for (let i = 0; i < seg; i++) for (let j = 0; j < rings; j++) {
      const a = P(i, j), b = P(i, j + 1), c = P(i + 1, j + 1), d = P(i + 1, j);
      if (j < rings - 1) this.triN(S(a), S(b), S(c), N(a), N(b), N(c)); if (j > 0) this.triN(S(a), S(c), S(d), N(a), N(c), N(d));
    }
    return this;
  }
  /** Flat polygon (x, z pairs, clockwise seen from above) pulled up from y0 to y1. */
  prism(poly: readonly (readonly [number, number])[], y0: number, y1: number, top = true, bottom = true, inset = 0): this {
    const n = poly.length, cx = poly.reduce((s, p) => s + p[0], 0) / n, cz = poly.reduce((s, p) => s + p[1], 0) / n;
    let area = 0; for (let i = 0; i < n; i++) { const a = poly[i]!, b = poly[(i + 1) % n]!; area += a[0] * b[1] - b[0] * a[1]; }
    // Positive area here means clockwise seen from above in (x, z).
    const ring = area > 0 ? poly : [...poly].reverse();
    const T = (p: readonly [number, number]): V3 => [p[0] + (cx - p[0]) * inset, y1, p[1] + (cz - p[1]) * inset];
    for (let i = 0; i < n; i++) { const a = ring[i]!, b = ring[(i + 1) % n]!; this.quad([b[0], y0, b[1]], [a[0], y0, a[1]], T(a), T(b)); }
    if (top || bottom) {
      const tris = THREE.ShapeUtils.triangulateShape(ring.map((p) => new THREE.Vector2(p[0], p[1])), []);
      for (const [i, j, k] of tris as [number, number, number][]) {
        const a = ring[i]!, b = ring[j]!, c = ring[k]!;
        if (top) this.triUp(T(a), T(b), T(c), 1); if (bottom) this.triUp([a[0], y0, a[1]], [b[0], y0, b[1]], [c[0], y0, c[1]], -1);
      }
    }
    return this;
  }
  /** Triangle forced to face up (1) or down (-1). */
  triUp(a: V3, b: V3, c: V3, up: 1 | -1): this {
    const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    return ny * up > 0 ? this.tri(a, b, c) : this.tri(a, c, b);
  }
  /** Skin over a row of closed rings with the same number of points. `smooth` averages normals around the ring. */
  loft(rings: V3[][], opts: { smooth?: boolean; caps?: boolean; closed?: boolean } = {}): this {
    const closed = opts.closed ?? true, n = rings[0]!.length, last = closed ? n : n - 1;
    const nrm: V3[][] | null = opts.smooth ? rings.map((ring, i) => ring.map((_, j) => {
      const u0 = rings[Math.max(0, i - 1)]![j]!, u1 = rings[Math.min(rings.length - 1, i + 1)]![j]!;
      const v0 = ring[closed ? (j + n - 1) % n : Math.max(0, j - 1)]!, v1 = ring[closed ? (j + 1) % n : Math.min(n - 1, j + 1)]!;
      _a.set(u1[0] - u0[0], u1[1] - u0[1], u1[2] - u0[2]); _b.set(v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]);
      const c = new THREE.Vector3().crossVectors(_b, _a).normalize(); return [c.x, c.y, c.z] as V3;
    })) : null;
    for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < last; j++) {
      const k = (j + 1) % n, a = rings[i]![j]!, b = rings[i]![k]!, c = rings[i + 1]![k]!, d = rings[i + 1]![j]!;
      if (nrm) { this.triN(a, b, c, nrm[i]![j]!, nrm[i]![k]!, nrm[i + 1]![k]!); this.triN(a, c, d, nrm[i]![j]!, nrm[i + 1]![k]!, nrm[i + 1]![j]!); }
      else this.quad(a, b, c, d);
    }
    if (opts.caps ?? true) for (const [ring, dir] of [[rings[0]!, -1], [rings[rings.length - 1]!, 1]] as const) {
      const c: V3 = [0, 0, 0]; for (const p of ring) { c[0] += p[0] / n; c[1] += p[1] / n; c[2] += p[2] / n; }
      for (let j = 0; j < last; j++) { const a = ring[j]!, b = ring[(j + 1) % n]!; if (dir > 0) this.tri(c, a, b); else this.tri(c, b, a); }
    }
    return this;
  }

  build(withUv = false): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('aMat', new THREE.BufferAttribute(new Float32Array(this.mat), 4));
    if (withUv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uvs), 2));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}
