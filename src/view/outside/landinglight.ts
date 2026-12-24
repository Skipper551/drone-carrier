import * as THREE from 'three';

const MAX = 128;
/**
 * Lamps on aircraft. The one in a lander's nose is the drone when it is far out: a steady point that
 * never shrinks below what the eye would pick out against a grey sky. Wing and tail lamps are small.
 * Straight to the screen, so haze and exposure do not eat them.
 */
export class LandingLight {
  readonly points: THREE.Points; private pos = new THREE.BufferAttribute(new Float32Array(MAX * 3), 3); private col = new THREE.BufferAttribute(new Float32Array(MAX * 4), 4); private n = 0;
  private u = { uH: { value: 900 }, uHaze: { value: 0 } }; private size = new THREE.Vector2();
  constructor() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', this.pos); g.setAttribute('aLamp', this.col); g.setDrawRange(0, 0);
    // Fog spreads the light: the lamp itself weakens, the glow round it grows.
    const mat = new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      vertexShader: 'attribute vec4 aLamp; uniform float uH, uHaze; varying vec4 vL; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; float big = step(1.5, aLamp.a), far = max(1.0, -p.z), r = max(0.015, 2.2 / far); vL = vec4(aLamp.rgb, big); gl_PointSize = big > 0.5 ? clamp(uH * projectionMatrix[1][1] * r * (1.0 + 1.6 * uHaze), 10.0, 260.0) : clamp(uH * projectionMatrix[1][1] * 0.34 / far, 3.5, 26.0); }',
      fragmentShader: 'uniform float uHaze; varying vec4 vL; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard; float tight = vL.a > 0.5 ? 55.0 * (1.0 + 2.2 * uHaze) : 9.0, core = exp(-r * r * tight), halo = vL.a > 0.5 ? exp(-r * 4.6) * (1.0 - r) : 0.0; gl_FragColor = vec4(vL.rgb * (core * 2.4 + halo * (0.95 + 0.35 * uHaze)), 1.0); }' });
    this.points = new THREE.Points(g, mat); this.points.frustumCulled = false; this.points.renderOrder = 6; this.points.name = 'landing light';
    this.points.onBeforeRender = (r) => { this.u.uH.value = r.getDrawingBufferSize(this.size).y; };
  }
  begin(haze = 0): void { this.n = 0; this.u.uHaze.value = haze; }
  private put(p: THREE.Vector3, r: number, g: number, b: number, kind: number): void { if (this.n >= MAX) return; this.pos.setXYZ(this.n, p.x, p.y, p.z); this.col.setXYZW(this.n, r, g, b, kind); this.n++; }
  /** The landing light. */
  add(p: THREE.Vector3, power: number): void { if (power > 0.01) this.put(p, power, 0.95 * power, 0.84 * power, 2); }
  /** Red to port, green to starboard, white at the tail. */
  nav(p: THREE.Vector3, which: 'port' | 'starboard' | 'tail' | 'white', power: number): void { if (power > 0.02) { if (which === 'port') this.put(p, power, 0.1 * power, 0.06 * power, 1); else if (which === 'starboard') this.put(p, 0.12 * power, 0.9 * power, 0.42 * power, 1); else this.put(p, 0.8 * power, 0.8 * power, 0.74 * power, 1); } }
  end(): void { this.points.geometry.setDrawRange(0, this.n); this.points.visible = this.n > 0; if (this.n) { this.pos.needsUpdate = true; this.col.needsUpdate = true; } }
}
