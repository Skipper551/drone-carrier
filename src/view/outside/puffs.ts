import * as THREE from 'three';
import { noiseTexture } from '../models/noise.ts';

interface Puff { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; r0: number; r1: number; shade: number; a: number; seed: number }
/** Steam, tyre smoke and fire smoke as soft billboards in ship axes. One draw call. Looks only. */
export class Puffs {
  readonly mesh: THREE.Mesh; private list: Puff[] = []; private pos: THREE.InstancedBufferAttribute; private look: THREE.InstancedBufferAttribute; private geo = new THREE.InstancedBufferGeometry(); readonly u = { uNoise: { value: noiseTexture() }, uLight: { value: new THREE.Color(1, 1, 1) }, uFire: { value: 0 } }; private n = 0;
  constructor(private max = 260) {
    const q = new THREE.PlaneGeometry(2, 2); this.geo.setAttribute('position', q.getAttribute('position')); this.geo.setIndex(q.getIndex()); this.pos = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); this.look = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3); this.geo.setAttribute('aPos', this.pos); this.geo.setAttribute('aLook', this.look); this.geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, vertexShader: 'attribute vec4 aPos; attribute vec3 aLook; varying vec2 vQ; varying vec3 vL; void main(){ vQ = position.xy; vL = aLook; vec4 p = modelViewMatrix * vec4(aPos.xyz, 1.0); p.xy += position.xy * aPos.w; gl_Position = projectionMatrix * p; }',
      fragmentShader: 'varying vec2 vQ; varying vec3 vL; uniform sampler2D uNoise; uniform vec3 uLight; void main(){ float r = length(vQ); if (r > 1.0) discard; float n = texture2D(uNoise, vQ * 0.16 + vL.z).r * 0.7 + texture2D(uNoise, vQ * 0.4 + vL.z * 1.7).r * 0.3; float a = vL.y * smoothstep(1.0, 0.15, r + (n - 0.5) * 0.9); gl_FragColor = vec4(uLight * vL.x * (0.8 + 0.4 * n), a);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' });
    this.mesh = new THREE.Mesh(this.geo, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 4; this.mesh.name = 'puffs';
  }
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, r0: number, r1: number, shade: number, a: number): void { if (this.list.length >= this.max) this.list.shift(); this.list.push({ x, y, z, vx, vy, vz, age: 0, life, r0, r1, shade, a, seed: (this.n = (this.n + 0.618) % 1) }); }
  /** `wx, wz` = wind over the deck in ship axes. */
  update(dt: number, wx: number, wz: number, light: THREE.Color): void {
    this.u.uLight.value.copy(light); const k = 1 - Math.exp(-dt * 1.4); let i = 0;
    for (const p of this.list) { p.age += dt; if (p.age >= p.life) continue; p.vx += (wx - p.vx) * k; p.vz += (wz - p.vz) * k; p.vy *= 1 - Math.min(1, dt * 0.5); p.x += p.vx * dt; p.y = Math.max(0.1, p.y + p.vy * dt); p.z += p.vz * dt; const t = p.age / p.life; this.pos.setXYZW(i, p.x, p.y, p.z, p.r0 + (p.r1 - p.r0) * Math.sqrt(t)); this.look.setXYZ(i, p.shade, p.a * Math.min(1, t * 9) * (1 - t) * (1 - t), p.seed); i++; }
    this.list = this.list.filter((p) => p.age < p.life); this.geo.instanceCount = i; this.mesh.visible = i > 0; if (i) { this.pos.needsUpdate = true; this.look.needsUpdate = true; }
  }
}
