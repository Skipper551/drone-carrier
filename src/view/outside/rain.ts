import * as THREE from 'three';

/** The air around the eye that holds rain: wide enough to fill a window, small enough to be thick with drops. */
const BOX = new THREE.Vector3(44, 26, 44), FALL = 8.5;

/**
 * Falling rain. A box of streaks travels with the eye and wraps round, so a fixed number of drops
 * always fills the view. They lean with the wind over the deck, like the smoke does. One draw call.
 */
export class Rain {
  readonly mesh: THREE.Mesh; private off = new THREE.Vector3(); private geo = new THREE.InstancedBufferGeometry(); private max: number;
  private u = { uOff: { value: this.off }, uEye: { value: new THREE.Vector3() }, uVel: { value: new THREE.Vector3(0, -FALL, 0) }, uLight: { value: new THREE.Color() }, uLamp: { value: 0 }, uAmount: { value: 0 }, uH: { value: 900 } }; private size = new THREE.Vector2();
  constructor(low: boolean) {
    this.max = low ? 1200 : 3200; const g = this.geo; g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const seed = new Float32Array(this.max * 4); for (let i = 0; i < seed.length; i++) seed[i] = Math.random(); g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4)); g.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `attribute vec4 aSeed; uniform vec3 uOff, uEye, uVel; uniform float uH, uAmount; varying float vA; varying vec2 vQ; varying float vLamp;
        void main(){
          vec3 box = vec3(${BOX.x.toFixed(1)}, ${BOX.y.toFixed(1)}, ${BOX.z.toFixed(1)}), p = mod(aSeed.xyz * box + uOff - uEye, box) - box * 0.5 + uEye;
          vec3 v = uVel * (0.85 + 0.3 * aSeed.w); vec4 a = modelViewMatrix * vec4(p, 1.0), b = modelViewMatrix * vec4(p + v * 0.032, 1.0); float far = length(p - uEye);
          // Never thinner than a pixel, fainter instead.
          float px = -a.z * 2.0 / (uH * projectionMatrix[1][1]), w = 0.0022 + 0.0016 * aSeed.w, wide = max(w, px * 0.62); vec2 along = normalize(b.xy / max(0.1, -b.z) - a.xy / max(0.1, -a.z) + 1e-6);
          vec4 q = mix(a, b, position.y); q.xy += vec2(-along.y, along.x) * position.x * wide; gl_Position = projectionMatrix * q;
          vQ = position.xy; vA = min(1.0, w / wide * 1.5) * smoothstep(2.6, 5.5, far) * (1.0 - smoothstep(15.0, 22.0, far)); if (a.z > -0.4) vA = 0.0;
          // The floodlights on the island catch what falls past them.
          vLamp = exp(-length(p - vec3(14.0, 14.0, 6.0)) / 22.0);
        }`,
      fragmentShader: 'uniform vec3 uLight; uniform float uLamp; varying float vA; varying vec2 vQ; varying float vLamp; void main(){ float a = vA * (1.0 - vQ.x * vQ.x) * smoothstep(0.0, 0.3, vQ.y) * smoothstep(1.0, 0.75, vQ.y) * 0.9; if (a < 0.004) discard; gl_FragColor = vec4(uLight * 1.55 + 0.02 + vec3(1.0, 0.86, 0.68) * uLamp * vLamp, a);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' });
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 7; this.mesh.name = 'rain'; this.mesh.onBeforeRender = (r) => { this.u.uH.value = r.getDrawingBufferSize(this.size).y; };
  }
  /** `eye` and the wind in ship axes. `lamp` = floodlights on, 0 to 1. */
  update(rain: number, dt: number, eye: THREE.Vector3, wx: number, wz: number, light: THREE.Color, lamp: number): void {
    const on = rain > 0.03; this.mesh.visible = on; if (!on) return; this.geo.instanceCount = Math.round(this.max * Math.min(1, 0.15 + rain * 0.85)); this.u.uVel.value.set(wx * 0.8, -FALL, wz * 0.8); this.off.addScaledVector(this.u.uVel.value, dt);
    for (const k of ['x', 'y', 'z'] as const) this.off[k] = ((this.off[k] % BOX[k]) + BOX[k]) % BOX[k]; this.u.uEye.value.copy(eye); this.u.uLight.value.copy(light); this.u.uLamp.value = lamp * 0.5;
  }
}
