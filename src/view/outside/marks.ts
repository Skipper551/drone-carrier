import * as THREE from 'three';
import { noiseTexture } from '../models/noise.ts';

/** Scorch stays for the rest of the watch. Foam dries. */
export type MarkKind = 'scorch' | 'foam';
interface Mark { kind: MarkKind; x: number; z: number; r: number; a: number; turn: number; dry: number }
const MAX = 40;

/** Stains on the deck: burnt paint where it was hit, and foam where the hose has been. One draw call, flat on the steel. */
export class Marks {
  readonly mesh: THREE.InstancedMesh; readonly list: Mark[] = []; private look = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3); private u = { uNoise: { value: noiseTexture() }, uLight: { value: new THREE.Color(1, 1, 1) } }; private m = new THREE.Matrix4(); private dirty = true;
  constructor() {
    const g = new THREE.PlaneGeometry(2, 2); g.rotateX(-Math.PI / 2); g.setAttribute('aLook', this.look);
    const mat = new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: 'attribute vec3 aLook; varying vec2 vQ; varying vec3 vL; void main(){ vQ = position.xz; vL = aLook; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vQ; varying vec3 vL; uniform sampler2D uNoise; uniform vec3 uLight;
        void main(){ float r = length(vQ); if (r > 1.0) discard; float n = texture2D(uNoise, vQ * 0.13 + vL.z).r, f = texture2D(uNoise, vQ * 0.55 + vL.z * 2.0).r; float a; vec3 c;
          if (vL.x < 0.5) { float ray = texture2D(uNoise, vec2(atan(vQ.y, vQ.x) * 0.35 + vL.z, r * 0.05)).r; a = smoothstep(1.0, 0.12, r + (n - 0.5) * 0.9 + (ray - 0.5) * 0.7 * r) * (0.75 + 0.35 * f); c = mix(vec3(0.012, 0.011, 0.010), vec3(0.075, 0.062, 0.052), smoothstep(0.35, 0.0, r) * f) * uLight * 1.4; }
          else { a = smoothstep(0.40, 0.78, n * 0.55 + f * 0.45 + (1.0 - r) * 0.55 - 0.18) * 0.75; c = uLight * (0.34 + 0.3 * f); }
          a *= vL.y; if (a < 0.01) discard; gl_FragColor = vec4(c, min(a, 0.95));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
    this.mesh = new THREE.InstancedMesh(g, mat, MAX); this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; this.mesh.name = 'marks';
  }
  clear(): void { this.list.length = 0; this.dirty = true; }
  /** Burn or foam this spot. An old mark near by grows instead of a new one lying on top of it. */
  put(kind: MarkKind, x: number, z: number, r: number, a: number): void {
    const near = this.list.find((m) => m.kind === kind && Math.hypot(m.x - x, m.z - z) < Math.max(m.r, r) * 0.45); if (near) { if (r > near.r + 0.05 || a > near.a + 0.02) { near.r = Math.max(near.r, r); near.a = Math.max(near.a, a); this.dirty = true; } near.dry = 0; return; }
    if (this.list.length >= MAX) { const i = this.list.findIndex((m) => m.kind === 'foam'); this.list.splice(i < 0 ? 0 : i, 1); } this.list.push({ kind, x, z, r, a, turn: (x * 7.3 + z * 3.1) % 6.28, dry: 0 }); this.dirty = true;
  }
  update(dt: number, light: THREE.Color): void {
    this.u.uLight.value.copy(light); for (const m of this.list) if (m.kind === 'foam' && dt > 0) { m.dry += dt; if (m.dry > 45) { m.a -= dt / 60; this.dirty = true; } } if (!this.dirty) return; this.dirty = false;
    for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i]!.a <= 0) this.list.splice(i, 1); let n = 0; this.list.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'scorch' ? -1 : 1));
    for (const m of this.list) { const c = Math.cos(m.turn) * m.r, s = Math.sin(m.turn) * m.r; this.m.set(c, 0, s, m.x, 0, 1, 0, 0.025, -s, 0, c, m.z, 0, 0, 0, 1); this.mesh.setMatrixAt(n, this.m); this.look.setXYZ(n, m.kind === 'scorch' ? 0 : 1, m.a, (m.turn * 0.37) % 1); n++; }
    this.mesh.count = n; this.mesh.visible = n > 0; this.mesh.instanceMatrix.needsUpdate = true; this.look.needsUpdate = true;
  }
}
