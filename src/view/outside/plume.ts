import * as THREE from 'three';
import { noiseTexture } from '../models/noise.ts';

/** What a particle is made of. Smoke, steam and spray hide what is behind them, flame and sparks only add light. */
export const SMOKE = 0, FLAME = 1, SPRAY = 2, SPARK = 3;
export type Stuff = 0 | 1 | 2 | 3;
export interface Bit {
  what: Stuff; x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number;
  /** Radius at birth and at the end, metres. */
  r0: number; r1: number;
  /** 0 black to 1 white, before the light falls on it. */
  shade: number; a: number;
  /** Lit from below by the fire it came from, 0..1. */
  heat?: number;
}
interface Live extends Bit { age: number; seed: number; far: number; heat: number }

/** Fire, smoke, spray and flying sparks in ship axes (x forward, y up, z starboard). One draw call for all of it. Looks only. */
export class Plume {
  readonly mesh: THREE.Mesh; private list: Live[] = []; private geo = new THREE.InstancedBufferGeometry(); private n = 0;
  private pos: THREE.InstancedBufferAttribute; private look: THREE.InstancedBufferAttribute; private more: THREE.InstancedBufferAttribute;
  readonly u = { uNoise: { value: noiseTexture() }, uLight: { value: new THREE.Color(1, 1, 1) }, uT: { value: 0 }, uGlow: { value: 1 } };
  constructor(readonly max = 460) {
    const q = new THREE.PlaneGeometry(2, 2), at = (n: string, k: number): THREE.InstancedBufferAttribute => { const b = new THREE.InstancedBufferAttribute(new Float32Array(max * k), k); b.setUsage(THREE.DynamicDrawUsage); this.geo.setAttribute(n, b); return b; };
    this.geo.setAttribute('position', q.getAttribute('position')); this.geo.setIndex(q.getIndex()); this.pos = at('aPos', 4); this.look = at('aLook', 4); this.more = at('aMore', 2); this.geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
      vertexShader: `attribute vec4 aPos; attribute vec4 aLook; attribute vec2 aMore; varying vec2 vQ; varying vec4 vL; varying vec2 vM;
        void main(){ vQ = position.xy; vL = aLook; vM = aMore; vec4 p = modelViewMatrix * vec4(aPos.xyz, 1.0); vec2 s = position.xy * aPos.w;
          // Flames stand up, everything else is round.
          if (aLook.x > 0.5 && aLook.x < 1.5) { s.x *= 0.85; s.y = s.y * 1.3 + aPos.w * 0.8; }
          // Smoke in the face of the camera thins out instead of popping.
          vL.z *= smoothstep(2.5, 14.0, -p.z); p.xy += s; gl_Position = projectionMatrix * p; }`,
      fragmentShader: `varying vec2 vQ; varying vec4 vL; varying vec2 vM; uniform sampler2D uNoise; uniform vec3 uLight; uniform float uT, uGlow;
        void main(){
          float r = length(vQ), what = vL.x, cover = 1.0, a; vec3 c; if (r > 1.0) discard;
          if (what < 0.5) {
            float n = texture2D(uNoise, vQ * 0.17 + vM.x).r * 0.62 + texture2D(uNoise, vQ * 0.43 + vM.x * 1.7).r * 0.38; a = vL.z * smoothstep(1.0, 0.2, r + (n - 0.5) * 1.0);
            // A little rounder than flat: brighter on top, in the light, and red underneath near the fire.
            c = uLight * vL.y * (0.72 + 0.5 * n + 0.22 * vQ.y) + vec3(1.0, 0.30, 0.07) * vM.y * uGlow * (0.75 - 0.45 * vQ.y) * (0.4 + n);
          } else if (what < 1.5) {
            float n = texture2D(uNoise, vec2(vQ.x * 0.23 + vM.x, vQ.y * 0.13 - uT * 0.55 + vM.x * 3.1)).r, m = texture2D(uNoise, vec2(vQ.x * 0.5 - vM.x, vQ.y * 0.3 - uT * 0.9)).r;
            float h = vQ.y * 0.5 + 0.5, body = 1.0 - smoothstep(0.08, 0.95, abs(vQ.x) * (0.95 + h * 1.1) + (n - 0.5) * 1.15 + h * h * 0.5 + (m - 0.5) * 0.7); a = body * smoothstep(0.0, 0.16, h) * vL.z;
            c = mix(vec3(0.75, 0.09, 0.01), vec3(1.45, 0.42, 0.04), smoothstep(0.15, 0.8, a)); c = mix(c, vec3(2.1, 1.15, 0.32), smoothstep(0.72, 1.05, a * (1.25 - h * 0.6))); cover = 0.88;
          } else if (what < 2.5) {
            float n = texture2D(uNoise, vQ * 0.6 + vM.x).r; a = vL.z * smoothstep(1.0, 0.1, r + (n - 0.5) * 1.3); c = uLight * vL.y * (0.8 + 0.5 * n);
          } else { a = vL.z * smoothstep(1.0, 0.0, r); c = vec3(2.6, 1.25, 0.4); cover = 0.0; }
          if (a < 0.004) discard; gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * a, a * cover);
        }`,
    });
    this.mesh = new THREE.Mesh(this.geo, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; this.mesh.name = 'fire and smoke';
  }
  get count(): number { return this.list.length; }
  clear(): void { this.list.length = 0; }
  /** Share of the room left, so that many fires at once each give a little less smoke instead of cutting each other off. */
  get room(): number { return Math.min(1, (this.max - this.list.length) / (this.max * 0.35)); }
  add(b: Bit): void { if (this.list.length >= this.max) return; this.list.push({ ...b, heat: b.heat ?? 0, age: 0, far: 0, seed: (this.n = (this.n + 0.618034) % 1) }); }

  /** `wx, wz` = wind over the deck in ship axes. */
  move(dt: number, wx: number, wz: number): void {
    if (dt <= 0) return; let n = 0;
    for (const p of this.list) {
      p.age += dt; if (p.age >= p.life) continue; this.list[n++] = p;
      if (p.what === SPRAY || p.what === SPARK) { p.vy -= 9.81 * (p.what === SPRAY ? 0.75 : 1) * dt; const k = 1 - Math.exp(-dt * 0.35); p.vx += (wx - p.vx) * k; p.vz += (wz - p.vz) * k; if (p.what === SPARK && p.y < 0.12 && p.vy < 0) { p.vy *= -0.35; p.vx *= 0.6; p.vz *= 0.6; } }
      else { const k = 1 - Math.exp(-dt * (p.what === FLAME ? 2.2 : 0.95)), sw = Math.sin(p.seed * 40 + p.age * 1.1) * 1.5; p.vx += (wx * (p.what === FLAME ? 0.45 : 1) - p.vx) * k; p.vz += (wz * (p.what === FLAME ? 0.45 : 1) + sw - p.vz) * k; if (p.what === SMOKE) p.vy *= Math.exp(-dt * 0.13); }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; if (p.what === SPARK) p.y = Math.max(0.05, p.y);
    }
    this.list.length = n;
  }
  /** Hand the particles to the card, furthest first. `eye` in ship axes. */
  draw(light: THREE.Color, eye: THREE.Vector3, now: number): void {
    this.u.uLight.value.copy(light); this.u.uT.value = now % 1000; for (const p of this.list) p.far = (p.x - eye.x) ** 2 + (p.y - eye.y) ** 2 + (p.z - eye.z) ** 2; this.list.sort((a, b) => b.far - a.far); let i = 0;
    for (const p of this.list) {
      const t = p.age / p.life, r = p.r0 + (p.r1 - p.r0) * (p.what === FLAME ? t : Math.sqrt(t)), a = p.what === FLAME ? p.a * Math.min(1, t * 6) * (1 - t * t) : p.what === SPARK ? p.a * (1 - t) : p.a * Math.min(1, t * 8) * (1 - t) ** (p.what === SPRAY ? 1 : 1.5);
      this.pos.setXYZW(i, p.x, p.y, p.z, r); this.look.setXYZW(i, p.what, p.shade, a, 0); this.more.setXY(i, p.seed, p.heat * (1 - t) ** 5); i++;
    }
    this.geo.instanceCount = i; this.mesh.visible = i > 0; if (i) for (const b of [this.pos, this.look, this.more]) { b.clearUpdateRanges(); b.addUpdateRange(0, i * b.itemSize); b.needsUpdate = true; }
  }
}
