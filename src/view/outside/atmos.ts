import * as THREE from 'three';
import type { EnvState } from '../../sim/types.ts';
import { clamp, smooth01 } from '../app/frames.ts';
import { noiseTexture } from '../models/noise.ts';

const DEG = Math.PI / 180;
const C = (r: number, g: number, b: number): THREE.Color => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);
const mix3 = (out: THREE.Color, a: THREE.Color, b: THREE.Color, t: number): THREE.Color => out.copy(a).lerp(b, clamp(t, 0, 1));
const DAY = { zen: C(0.105, 0.19, 0.31), hor: C(0.47, 0.56, 0.61) }, GREY = { zen: C(0.27, 0.31, 0.34), hor: C(0.45, 0.5, 0.525) }, NIGHT = { zen: C(0.0035, 0.006, 0.011), hor: C(0.010, 0.015, 0.021) };
const DUSK = C(0.62, 0.34, 0.17), SUN_HIGH = C(1, 0.94, 0.85), SUN_LOW = C(1, 0.52, 0.24), MOON = C(0.42, 0.52, 0.66);

/** Everything the light depends on, worked out once a frame from the weather and the clock. */
export class Atmos {
  sunDir = new THREE.Vector3(0.4, 0.6, 0.2); sunColor = new THREE.Color(); sunPower = 1; zenith = new THREE.Color(); horizon = new THREE.Color(); ambient = 1;
  /** 1 = full day, 0 = night. */
  day = 1; cover = 0.5; fogDensity = 1e-4;
  readonly u = {
    uSun: { value: this.sunDir }, uSunCol: { value: this.sunColor }, uZen: { value: this.zenith }, uHor: { value: this.horizon }, uDusk: { value: new THREE.Color() }, uCover: { value: 0.5 }, uFogD: { value: 1e-4 },
    uCloud: { value: new THREE.Vector2() }, uDay: { value: 1 }, uNoise: { value: noiseTexture() as THREE.Texture },
  };
  private tmpA = new THREE.Color(); private tmpB = new THREE.Color();

  update(env: Readonly<EnvState>, time: number): void {
    const a = ((env.hour - 6) / 12) * Math.PI, el = 46 * DEG * Math.sin(a), az = 90 * DEG + (env.hour - 6) * 15 * DEG, e = el / DEG;
    const day = smooth01((e + 7) / 17), low = Math.exp(-Math.pow((e - 1) / 7, 2)), rain = clamp(env.rain, 0, 1), fog = clamp(env.fog, 0, 1);
    this.day = day; this.cover = clamp(0.31 + env.seaState * 0.085 + rain * 0.55 + fog * 0.4, 0.28, 1);
    const grey = smooth01((this.cover - 0.45) / 0.45);
    // At night the light comes from a high moon.
    if (e > -4) this.sunDir.set(Math.cos(el) * Math.sin(az), Math.max(0.03, Math.sin(el)), -Math.cos(el) * Math.cos(az)).normalize(); else this.sunDir.set(-0.45, 0.62, 0.64).normalize();
    mix3(this.sunColor, SUN_LOW, SUN_HIGH, (e - 2) / 22); if (e <= -4) this.sunColor.copy(MOON);
    this.sunPower = (e > -4 ? 3.1 * smooth01((e + 3) / 14) : 0.07) * (1 - 0.88 * grey);
    mix3(this.tmpA, DAY.zen, GREY.zen, grey); mix3(this.zenith, NIGHT.zen, this.tmpA, day); mix3(this.tmpB, DAY.hor, GREY.hor, grey); this.tmpB.multiplyScalar(1 - 0.28 * rain); mix3(this.horizon, NIGHT.hor, this.tmpB, day);
    this.u.uDusk.value.copy(DUSK).multiplyScalar(low * (1 - 0.8 * grey) * 0.9); this.horizon.lerp(DUSK, low * 0.18 * (1 - grey));
    this.ambient = 0.02 + 0.98 * day * (1 - 0.25 * rain);
    const vis = 1 / (1 / 26000 + (rain * rain) / 5200 + Math.pow(fog, 1.6) / 520); this.fogDensity = 2.6 / vis;
    this.u.uCover.value = this.cover; this.u.uFogD.value = this.fogDensity; this.u.uDay.value = day;
    const w = env.windFrom + Math.PI, k = time * env.windSpeed * 0.000016; this.u.uCloud.value.set((Math.sin(w) * k) % 1, (-Math.cos(w) * k) % 1);
  }
}

/** Shared by sky and sea, so the water reflects the sky that is really there. */
export const SKY_GLSL = /* glsl */ `
  uniform vec3 uSun, uSunCol, uZen, uHor, uDusk; uniform float uCover, uFogD, uDay; uniform vec2 uCloud; uniform sampler2D uNoise;
  vec3 skyBase(vec3 d) {
    float h = max(d.y, 0.0); vec3 c = mix(uHor, uZen, 1.0 - exp(-h * 3.4));
    float s = max(dot(normalize(vec3(d.x, 0.0, d.z) + 1e-5), normalize(vec3(uSun.x, 0.0, uSun.z) + 1e-5)), 0.0);
    return c + uDusk * exp(-h * 9.0) * (0.25 + 0.9 * s * s * s);
  }
  vec4 clouds(vec3 d) {
    vec2 p = d.xz / (max(d.y, 0.0) + 0.11); float a = texture2D(uNoise, p * 0.021 + uCloud).r * 0.62 + texture2D(uNoise, p * 0.067 + uCloud * 1.7 + 0.3).r * 0.28 + texture2D(uNoise, p * 0.19 + uCloud * 2.3).r * 0.1;
    float lo = mix(0.64, 0.2, uCover), m = smoothstep(lo, lo + 0.16, a); float thick = smoothstep(lo + 0.03, lo + 0.34, a);
    float glow = pow(max(dot(d, uSun), 0.0), 6.0); vec3 lit = mix(uHor * 1.42 + uSunCol * uDay * 0.10 * (1.1 - uCover), uZen * 0.5 + uHor * 0.34, thick) + uSunCol * uDay * (0.10 + 0.35 * glow) * (1.0 - thick * 0.75) * (1.1 - uCover);
    return vec4(lit, m * smoothstep(0.0, 0.05, d.y));
  }
`;

/** The dome: gradient, layered stratus, sun or moon. */
export function buildSky(atmos: Atmos): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: atmos.u, side: THREE.BackSide, depthWrite: false, depthTest: false,
    vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 vD; ${SKY_GLSL}
      void main(){
        vec3 d = normalize(vD); vec3 c = skyBase(d); vec4 k = clouds(d); float s = max(dot(d, uSun), 0.0);
        c += uSunCol * (smoothstep(0.99985, 0.99994, s) * 14.0 * uDay + pow(s, 900.0) * 0.8 + pow(s, 24.0) * 0.10) * mix(1.0, 0.0, k.a);
        c = mix(c, k.rgb, k.a * 0.92);
        // Haze closes the gap between sea and sky.
        c = mix(uHor, c, smoothstep(0.0, clamp(uFogD * 300.0, 0.02, 1.0), max(d.y, 0.0) + 0.004));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 4), mat); m.frustumCulled = false; m.renderOrder = -10; m.name = 'sky'; return m;
}
