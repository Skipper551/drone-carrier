import * as THREE from 'three';

/**
 * The lamp in a lander's nose. From far out it is the drone: a steady point that never shrinks below
 * what the eye would pick out against a grey sky. Straight to the screen, so haze and exposure do not eat it.
 */
export class LandingLight {
  readonly points: THREE.Points; private pos = new THREE.BufferAttribute(new Float32Array(4 * 3), 3); private power = new THREE.BufferAttribute(new Float32Array(4), 1); private n = 0;
  private u = { uH: { value: 900 } }; private size = new THREE.Vector2();
  constructor() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', this.pos); g.setAttribute('aPower', this.power); g.setDrawRange(0, 0);
    const mat = new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      vertexShader: 'attribute float aPower; uniform float uH; varying float vP; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; float r = max(0.015, 2.2 / max(1.0, -p.z)); vP = aPower; gl_PointSize = clamp(uH * projectionMatrix[1][1] * r, 10.0, 220.0); }',
      fragmentShader: 'varying float vP; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard; float core = exp(-r * r * 55.0), halo = exp(-r * 4.6) * (1.0 - r); gl_FragColor = vec4(vec3(1.0, 0.95, 0.84) * (core * 2.4 + halo * 0.95) * vP, 1.0); }' });
    this.points = new THREE.Points(g, mat); this.points.frustumCulled = false; this.points.renderOrder = 6; this.points.name = 'landing light';
    this.points.onBeforeRender = (r) => { this.u.uH.value = r.getDrawingBufferSize(this.size).y; };
  }
  begin(): void { this.n = 0; }
  add(p: THREE.Vector3, power: number): void { if (this.n >= 4 || power <= 0.01) return; this.pos.setXYZ(this.n, p.x, p.y, p.z); this.power.setX(this.n, power); this.n++; }
  end(): void { this.points.geometry.setDrawRange(0, this.n); this.points.visible = this.n > 0; if (this.n) { this.pos.needsUpdate = true; this.power.needsUpdate = true; } }
}
