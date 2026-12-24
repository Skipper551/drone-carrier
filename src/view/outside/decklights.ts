import * as THREE from 'three';
import type { SimState } from '../../sim/index.ts';
import { CATS, DECK, LIFTS, STRIP } from '../../sim/data/layout.ts';
import type { Atmos } from './atmos.ts';

const L = Math.hypot(STRIP.to.x - STRIP.from.x, STRIP.to.y - STRIP.from.y), UX = (STRIP.to.x - STRIP.from.x) / L, UY = (STRIP.to.y - STRIP.from.y) / L, HW = STRIP.width / 2;
const strip = (a: number, o: number): [number, number] => [STRIP.from.x + UX * a - UY * o, STRIP.from.y + UY * a + UX * o];
/** What a lamp belongs to. Each group has its own switch. */
const G = { strip: 0, ends: 1, C1: 2, C2: 3, edge: 4, L1: 5, L2: 6 } as const, GROUPS = 7;
const WHITE = [1, 0.92, 0.78] as const, GREEN = [0.25, 1, 0.5] as const, RED = [1, 0.16, 0.08] as const, BLUE = [0.2, 0.42, 1] as const, AMBER = [1, 0.6, 0.18] as const;
interface Lamp { x: number; y: number; c: readonly [number, number, number]; size: number; pool: number; g: number }

/** Every lamp set into the flight deck, from the layout data. */
export function deckLamps(): Lamp[] {
  const out: Lamp[] = [], put = (p: [number, number], c: Lamp['c'], size: number, pool: number, g: number): void => { out.push({ x: p[0], y: p[1], c, size, pool, g }); };
  for (let a = 5; a < L - 4; a += 9.4) for (const e of [-1, 1]) put(strip(a, e * (HW + 0.35)), WHITE, 1, 2.6, G.strip);
  for (let a = 12; a < L - 6; a += 11) put(strip(a, 0), WHITE, 0.62, 1.5, G.strip);
  // The place to aim for: a short bar out from each edge.
  for (const e of [-1, 1]) for (const k of [1.4, 2.6, 3.8]) put(strip(STRIP.touchdown, e * (HW + k)), WHITE, 1, 1.6, G.strip);
  for (let i = -4; i <= 4; i++) put(strip(1.2, i * 1.72), GREEN, 0.95, 1.7, G.ends); for (let i = -3; i <= 3; i++) put(strip(L - 1.2, i * 2.2), RED, 0.85, 1.5, G.ends);
  for (const id of ['C1', 'C2'] as const) { const k = CATS[id]; for (let x = k.from.x; x <= k.to.x; x += 8.5) for (const e of [-1, 1]) put([x, k.from.y + e * 1.5], WHITE, 0.6, 1.3, G[id]); }
  const o = DECK.outline; for (let i = 0; i < o.length; i++) { const a = o[i]!, b = o[(i + 1) % o.length]!, d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(d / 11)); for (let j = 0; j < n; j++) { const t = j / n; put([(a[0] + (b[0] - a[0]) * t) * 0.995, (a[1] + (b[1] - a[1]) * t) * 0.985], BLUE, 0.6, 1.1, G.edge); } }
  for (const id of ['L1', 'L2'] as const) { const l = LIFTS[id]; for (const sx of [-1, 1]) for (const sy of [-1, 1]) put([l.x + sx * (l.l / 2 + 0.5), l.y + sy * (l.w / 2 + 0.5)], AMBER, 0.85, 1.7, G[id]); }
  return out;
}
/** How much the deck needs its lamps: full at night, on in fog and rain by day, off on a clear one. */
export function lampsWanted(day: number, rain: number, fog: number): number { return Math.min(1, Math.max(0, 1 - day * 1.15, Math.min(1, fog * 1.7) * 0.95, rain > 0.25 ? 0.7 * rain : 0)); }

const GLSL_GROUP = `uniform float uG[${GROUPS}]; uniform float uWave; float on(float g){ return uG[int(g + 0.5)]; }`;
/** Flush lamps on the deck, the light they throw on it, and the floodlight on the island. Three draw calls at most, one light. */
export class DeckLights {
  readonly group = new THREE.Group(); readonly flood = new THREE.PointLight(0xffdcb0, 0, 190, 2); /** 0 to 1, also used by the rain and by lamps in the air. */ level = 0;
  private u = { uG: { value: new Array<number>(GROUPS).fill(0) }, uWave: { value: 0 }, uH: { value: 900 }, uHaze: { value: 0 }, uPool: { value: 0 } }; private size = new THREE.Vector2(); private pools: THREE.Mesh; private points: THREE.Points; private lampPool: THREE.Mesh; private lamp = { uK: { value: 0 } }; private fade = 0;
  constructor() {
    const lamps = deckLamps(), pos: number[] = [], col: number[] = [], inf: number[] = [], qp: number[] = [], qc: number[] = [], qi: number[] = [], idx: number[] = [];
    lamps.forEach((l, i) => { pos.push(l.x, 0.16, l.y); col.push(...l.c); inf.push(l.size, l.g); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) { qp.push(l.x + a * l.pool, 0.05, l.y + b * l.pool); qc.push(...l.c); qi.push(a, b, l.g); } const k = i * 4; idx.push(k, k + 2, k + 1, k, k + 3, k + 2); });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aInfo', new THREE.Float32BufferAttribute(inf, 2));
    // A lamp keeps a least size on the screen: that is what makes a row of them readable from far away.
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      vertexShader: `attribute vec3 aCol; attribute vec2 aInfo; uniform float uH, uHaze; varying vec3 vC; varying float vHalo; ${GLSL_GROUP} void main(){ vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; float d = max(1.0, -p.z), k = on(aInfo.y); vHalo = clamp(uHaze * 1.0, 0.0, 1.0); vec3 c = mix(aCol, vec3(1.0, 0.1, 0.05), aInfo.y < 1.5 ? uWave : 0.0); vC = c * k * exp(-d * uHaze * 0.0035); gl_PointSize = k < 0.01 ? 0.0 : clamp(uH * projectionMatrix[1][1] * (0.16 + 0.55 * vHalo) * aInfo.x / d, 4.0 + 5.0 * vHalo, 90.0); }`,
      fragmentShader: 'varying vec3 vC; varying float vHalo; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard; float core = exp(-r * r * mix(7.0, 38.0, vHalo)), halo = exp(-r * 3.6) * (1.0 - r) * vHalo * 0.55; gl_FragColor = vec4((vC * 0.9 + 0.35 * core * dot(vC, vec3(0.33))) * core * 1.25 + vC * halo, 1.0); }' }));
    this.points.frustumCulled = false; this.points.renderOrder = 6; this.points.name = 'deck lamps'; this.points.onBeforeRender = (r) => { this.u.uH.value = r.getDrawingBufferSize(this.size).y; };
    const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(qp, 3)); q.setAttribute('aCol', new THREE.Float32BufferAttribute(qc, 3)); q.setAttribute('aQ', new THREE.Float32BufferAttribute(qi, 3)); q.setIndex(idx); const flat = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
    this.pools = new THREE.Mesh(q, new THREE.ShaderMaterial({ ...flat, uniforms: this.u, vertexShader: `attribute vec3 aCol, aQ; uniform float uPool; varying vec3 vC; varying vec2 vQ; ${GLSL_GROUP} void main(){ vQ = aQ.xy; vC = mix(aCol, vec3(1.0, 0.1, 0.05), aQ.z < 1.5 ? uWave : 0.0) * on(aQ.z) * uPool; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: 'varying vec3 vC; varying vec2 vQ; void main(){ float r = dot(vQ, vQ); if (r > 1.0) discard; gl_FragColor = vec4(vC * (1.0 - r) * (1.0 - r) / (1.0 + 14.0 * r), 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' })); this.pools.frustumCulled = false; this.pools.renderOrder = 3; this.pools.name = 'lamp pools';
    // What the lander's nose lamp throws on the deck ahead of it.
    this.lampPool = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ ...flat, uniforms: this.lamp, vertexShader: 'varying vec2 vQ; void main(){ vQ = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'uniform float uK; varying vec2 vQ; void main(){ float r = dot(vQ, vQ); if (r > 1.0) discard; float k = (1.0 - r) * (1.0 - r); gl_FragColor = vec4(vec3(1.0, 0.93, 0.8) * k * k * uK, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' })); this.lampPool.frustumCulled = false; this.lampPool.renderOrder = 3; this.lampPool.visible = false;
    this.flood.position.set(10, 31, 10); this.group.add(this.pools, this.points, this.lampPool, this.flood);
  }
  update(s: Readonly<SimState>, dt: number, A: Atmos, now: number, lander: { x: number; y: number; h: number; up: number } | null): void {
    // Lamps need power like everything else.
    const shown = s.ship.lights, want = s.power.available > 0 ? lampsWanted(A.day, s.env.rain, s.env.fog) * (shown === 'dark' ? A.day : 1) : 0; this.level += (want - this.level) * (dt > 0 ? 1 - Math.exp(-dt / 0.5) : 1); const k = this.level, g = this.u.uG.value, night = 1 - A.day; const wave = s.drones.some((d) => d.phase === 'waveOff'); this.fade += ((wave ? 1 : 0) - this.fade) * (1 - Math.exp(-dt / 0.1)); this.u.uWave.value = this.fade * (now % 0.7 < 0.4 ? 1 : 0.35);
    g[G.strip] = k; g[G.ends] = k; g[G.edge] = 0.6 * k * Math.min(1, night + 0.35); for (const c of s.deck.cats) g[G[c.id]] = k * (c.phase === 'tension' || c.phase === 'firing' ? 1.3 : 0.38); for (const l of s.deck.lifts) if (l.id === 'L1' || l.id === 'L2') g[G[l.id]] = l.pos > 0.02 ? Math.max(k, 0.5) * (now % 1.1 < 0.6 ? 1.2 : 0.35) : 0.4 * k;
    const haze = Math.min(1, s.env.fog * 1.25 + s.env.rain * 0.35); this.u.uHaze.value = haze; this.u.uPool.value = 0.16 * night * (1 + 0.8 * Math.min(1, s.env.rain * 1.6)); this.pools.visible = night > 0.05 && k > 0.02; this.points.visible = k > 0.02 || s.deck.lifts.some((l) => l.pos > 0.02); const flood = (s.power.available > 0 ? { dark: 0, landing: 420, flood: 2600 }[shown] : 0) * night * night; this.flood.intensity += (flood - this.flood.intensity) * (dt > 0 ? 1 - Math.exp(-dt / 0.35) : 1);
    const p = this.lampPool, on = lander !== null && lander.up < 22 && night > 0.05; p.visible = on; if (on) { const ahead = 11 + lander.up * 1.7, r = 5 + lander.up * 0.5; p.position.set(lander.x + Math.cos(lander.h) * ahead, 0.06, lander.y + Math.sin(lander.h) * ahead); p.rotation.y = -lander.h; p.scale.set(r * 2.1, 1, r); this.lamp.uK.value = 0.34 * night * (1 - lander.up / 22) * (p.position.x > DECK.x0 ? 1 : 0); }
  }
}
