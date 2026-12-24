import * as THREE from 'three';
import { SHIP } from '../../sim/data/ship.ts';
import type { EnvState } from '../../sim/types.ts';
import { clamp, type ShipNow } from '../app/frames.ts';
import { SKY_GLSL, type Atmos } from './atmos.ts';

const G = 9.81, TAU = Math.PI * 2;

/** Slopes of a patch of small waves that repeats: red and green = slope, blue = foam pattern. */
function rippleTexture(): THREE.DataTexture {
  const N = 256, sx = new Float32Array(N * N), sy = new Float32Array(N * N); let seed = 7; const rnd = (): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) / 16777216; };
  for (let w = 0; w < 46; w++) {
    const ang = (rnd() - 0.5) * 2.5, n = 2 + Math.floor(Math.pow(rnd(), 1.6) * 26), kx = Math.round(Math.cos(ang) * n), ky = Math.round(Math.sin(ang) * n), k = Math.hypot(kx, ky) || 1, ph = rnd() * TAU, a = Math.pow(k, -0.55);
    // One row and column of phases is enough: sin(a+b) is built from them.
    const cx = new Float32Array(N), sxx = new Float32Array(N), cy = new Float32Array(N), syy = new Float32Array(N);
    for (let i = 0; i < N; i++) { cx[i] = Math.cos((TAU * kx * i) / N + ph); sxx[i] = Math.sin((TAU * kx * i) / N + ph); cy[i] = Math.cos((TAU * ky * i) / N); syy[i] = Math.sin((TAU * ky * i) / N); }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const c = cx[x]! * cy[y]! - sxx[x]! * syy[y]!, q = y * N + x; sx[q]! += (kx / k) * a * c; sy[q]! += (ky / k) * a * c; }
  }
  const d = new Uint8Array(N * N * 4); for (let i = 0; i < N * N; i++) { d[i * 4] = clamp(128 + sx[i]! * 52, 0, 255); d[i * 4 + 1] = clamp(128 + sy[i]! * 52, 0, 255); d[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}

function discGeometry(sectors: number, rings: number): THREE.BufferGeometry {
  const pos: number[] = [0, 0, 0], idx: number[] = [], r0 = 5, r1 = 32000, g = Math.pow(r1 / r0, 1 / (rings - 1));
  for (let j = 0; j < rings; j++) { const r = r0 * Math.pow(g, j); for (let i = 0; i < sectors; i++) { const a = ((i + (j % 2) * 0.5) / sectors) * TAU; pos.push(Math.cos(a) * r, 0, Math.sin(a) * r); } }
  for (let i = 0; i < sectors; i++) idx.push(0, 1 + ((i + 1) % sectors), 1 + i);
  for (let j = 0; j < rings - 1; j++) for (let i = 0; i < sectors; i++) { const a = 1 + j * sectors + i, b = 1 + j * sectors + ((i + 1) % sectors), c = a + sectors, d = b + sectors; idx.push(a, b, c, b, d, c); }
  const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setIndex(idx); return q;
}

/**
 * The sea around the ship. The three long swells use the very phases the ship is riding in the
 * simulation, so when the bow lifts there is a wave under it. Small waves are a scrolling texture
 * anchored to the world. Foam, bow wave and wake are painted in the shader in ship axes.
 */
export class Sea {
  readonly mesh: THREE.Mesh; private hi: THREE.BufferGeometry; private lo: THREE.BufferGeometry; private turn = 0;
  readonly u;
  constructor(atmos: Atmos) {
    this.u = {
      ...atmos.u, uRipple: { value: rippleTexture() as THREE.Texture }, uWave: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] }, uOrigin: { value: [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()] },
      uShip: { value: new THREE.Vector4(1, 0, 0, 0) }, uThem: { value: [0, 1, 2].map(() => new THREE.Vector4(0, 0, 1, 0)) }, uThemB: { value: [0, 1, 2].map(() => new THREE.Vector3()) }, uChop: { value: 0.3 }, uCaps: { value: 0 }, uAmb: { value: 1 }, uSunPow: { value: 1 }, uBow: { value: 0 }, uWind: { value: new THREE.Vector2(1, 0) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u,
      vertexShader: `varying vec3 vP; varying float vH; varying vec2 vS; uniform vec4 uWave[3];
        void main(){
          vec3 p = position; float r = length(p.xz), fade = 1.0 - smoothstep(1500.0, 6000.0, r); vH = 0.0; vS = vec2(0.0);
          for (int i = 0; i < 3; i++) { vec2 k = uWave[i].xy; float ph = dot(k, p.xz) + uWave[i].w, a = uWave[i].z * fade; vH += a * sin(ph); vS += k * a * cos(ph); }
          p.y += vH; vP = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `varying vec3 vP; varying float vH; varying vec2 vS; uniform sampler2D uRipple; uniform vec2 uOrigin[4]; uniform vec4 uShip; uniform vec4 uThem[3]; uniform vec3 uThemB[3]; uniform float uChop, uCaps, uAmb, uSunPow, uBow; uniform vec2 uWind;
        ${SKY_GLSL}
        void main(){
          vec3 toEye = cameraPosition - vP; float dist = length(toEye); vec3 V = toEye / dist;
          vec2 s1 = texture2D(uRipple, vP.xz / 61.0 + uOrigin[0]).rg - 0.502, s2 = texture2D(uRipple, vP.zx / 17.3 + uOrigin[1]).gr - 0.502, s3 = texture2D(uRipple, vP.xz / 233.0 + uOrigin[2]).rg - 0.502;
          float big = texture2D(uNoise, vP.xz / 1900.0 + uOrigin[3]).r; float gust = 0.55 + 0.9 * big;
          vec2 sl = vS + (s1 * 0.9 + s2 * 0.55 + s3 * 0.8) * uChop * gust;
          // Ship axes: x to the bow, z to starboard. uShip = cos, sin of the group's turn, speed, path curvature.
          vec2 q = vec2(uShip.x * vP.x - uShip.y * vP.z, uShip.y * vP.x + uShip.x * vP.z); float spd = clamp(uShip.z / 12.0, 0.0, 1.4);
          float aft = -(q.x + 104.0), along = max(aft, 0.0), side = q.y - 0.5 * uShip.w * along * along;
          float wide = 11.0 + along * 0.045, core = smoothstep(wide, wide * 0.45, abs(side)) * step(0.0, aft) * exp(-along / (260.0 + 380.0 * spd));
          float ahead = max((q.x - 34.0) / 75.0, 0.0), quarter = max((-72.0 - q.x) / 38.0, 0.0), hullW = 17.0 * pow(max(0.0, 1.0 - pow(ahead, 2.3)), 0.8) - 3.2 * quarter * quarter, gap = max(abs(q.y) - hullW, 0.0), runs = clamp((108.0 - q.x) / 218.0, 0.0, 1.0);
          // Water thrown aside at the stem, then a torn seam that widens along her side.
          float go = smoothstep(0.3, 7.5, uShip.z), onHull = step(-111.0, q.x) * step(q.x, 113.0), nearHull = exp(-gap / ((0.5 + 5.5 * runs) * (0.45 + 0.8 * spd))) * onHull;
          float bow = exp(-pow((gap - (108.0 - q.x) * 0.30) / (1.0 + (108.0 - q.x) * 0.05), 2.0)) * smoothstep(114.0, 107.0, q.x) * smoothstep(20.0, 100.0, q.x) * (0.5 + 0.9 * spd);
          float arm = 0.0; { float back = 104.0 - q.x; if (back > 0.0) { float w = abs(abs(q.y - 0.5 * uShip.w * along * along) - (3.0 + back * 0.33)); arm = exp(-w / (1.5 + back * 0.02)) * exp(-back / (90.0 + 160.0 * spd)); } }
          // Other ships push water aside too: a seam along the hull, a spreading bow wave, a wake.
          float them = 0.0; for (int i = 0; i < 3; i++) { vec4 T = uThem[i]; vec3 B = uThemB[i]; if (B.z <= 0.0) continue; vec2 p = vP.xz - T.xy; float al = dot(p, T.zw), ac = abs(p.x * T.w - p.y * T.z), k = clamp(B.z / 7.0, 0.0, 1.3); if (ac > B.x * 1.2 || al > B.x + 4.0 || al < -B.x * 9.0) continue;
            float hw = B.y * smoothstep(B.x, B.x * 0.35, al), gone = max(-al - B.x, 0.0); them = max(them, k * max(exp(-max(ac - hw, 0.0) / (0.5 + 1.2 * k)) * step(-B.x, al) * (1.0 - smoothstep(B.x - 2.0, B.x + 0.5, al)), max(smoothstep(B.y * 0.9 + gone * 0.05, B.y * 0.4, ac) * step(al, -B.x) * exp(-gone / (B.x * 2.6)), 0.8 * exp(-abs(ac - (B.x - al) * 0.24) / (0.6 + (B.x - al) * 0.03)) * exp(-(B.x - al) / (B.x * 1.4)) * (1.0 - smoothstep(B.x - 1.5, B.x, al))))); }
          vec2 tear = (s1 + s2) * 0.55; float cells = texture2D(uNoise, vP.xz / 20.333 + uOrigin[0] * 3.0 + tear * 0.35).a, fine = texture2D(uNoise, vP.xz / 8.65 + uOrigin[1].yx * 2.0 + tear * 0.2).r, froth = texture2D(uNoise, vP.xz / 3.05 + uOrigin[0] * 20.0).g;
          float lace = smoothstep(0.55, 0.12, cells) * 0.45 + fine * 0.38 + froth * 0.27;
          float foam = clamp(them + (core * 1.15 + nearHull * 0.95 + bow * 0.9 + arm * 0.45) * go, 0.0, 1.0); foam = clamp(foam * 0.35 + foam * smoothstep(0.75 - foam * 0.7, 1.05 - foam * 0.55, lace), 0.0, 1.0);
          float crest = vH * 0.55 + (s3.x + s3.y) * 2.2 + (big - 0.5) * 1.3; // A breaking crest is a short line across the wind with a torn patch of old foam behind it.
          vec2 wq = vec2(dot(vP.xz + uOrigin[0] * 61.0, uWind), dot(vP.xz + uOrigin[0] * 61.0, vec2(-uWind.y, uWind.x))); float crestN = texture2D(uNoise, vec2(wq.x / 6.7, wq.y / 29.0) + tear * 0.12 + uOrigin[2], -2.0).r * 0.6 + texture2D(uNoise, vec2(wq.x / 19.0, wq.y / 53.0) + 0.37, -2.0).r * 0.4, trail = texture2D(uNoise, vec2(wq.x / 43.0, wq.y / 11.0) + tear * 0.10 + 0.61, -1.0).r * 0.6 + texture2D(uNoise, wq / 97.0).r * 0.4;
          // Cover follows the wind: one crest in three hundred at 7 m/s, a white-streaked sea at 20.
          float gate = clamp(crest * 0.03, -0.05, 0.05) + (big - 0.55) * 0.22, th = mix(0.83, 0.64, min(uCaps, 1.3) / 1.3), caps = smoothstep(th, th + 0.05, crestN + gate + (froth - 0.5) * 0.05) * (0.45 + 0.55 * smoothstep(0.3, 0.6, fine * 0.5 + froth * 0.5)), old = smoothstep(th + 0.02, th + 0.16, trail + gate) * smoothstep(0.45, 0.7, fine * 0.5 + froth * 0.5) * 0.45 * smoothstep(0.2, 0.7, uCaps);
          foam = max(foam, max(caps * 0.85, old) * step(0.02, uCaps) * (1.0 - smoothstep(2500.0, 9000.0, dist)));
          sl *= 1.0 - 0.6 * core * min(spd, 1.0);
          vec3 N = normalize(vec3(-sl.x, 1.0, -sl.y)); float nv = max(dot(N, V), 0.0);
          // Rough water never mirrors fully at a grazing look.
          float F = 0.02 + 0.98 * pow(1.0 - max(nv, 0.05 + 0.22 * uChop), 5.0); vec3 R = reflect(-V, N); R.y = abs(R.y) * 0.9 + 0.06; R = normalize(R);
          vec3 sky = skyBase(R); vec4 cl = clouds(R); sky = mix(sky, cl.rgb, cl.a * 0.75);
          vec3 deep = vec3(0.0065, 0.026, 0.034) * (0.35 + uHor * 1.6) * uAmb * 1.6, lift = vec3(0.018, 0.070, 0.066) * uAmb * clamp(0.35 + vH * 0.22 + (sl.x + sl.y) * 0.25, 0.0, 1.3) * (0.4 + uHor);
          vec3 c = mix(deep + lift * 0.55, sky, F);
          float g = max(dot(R, uSun), 0.0); c += uSunCol * uSunPow * (pow(g, 420.0) * 3.2 + pow(g, 60.0) * 0.10) * F * 5.0;
          c = mix(c, (uHor * 0.75 + uZen * 0.35 + uSunCol * uSunPow * 0.14) * (0.8 + 0.3 * fine), foam * 0.9);
          c = mix(c, uHor, 1.0 - exp(-dist * uFogD));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.hi = discGeometry(144, 120); this.lo = discGeometry(80, 64);
    this.mesh = new THREE.Mesh(this.hi, mat); this.mesh.frustumCulled = false; this.mesh.name = 'sea';
  }
  quality(low: boolean): void { this.mesh.geometry = low ? this.lo : this.hi; }

  update(env: Readonly<EnvState>, ship: ShipNow, swell: readonly number[], time: number, lead: number, atmos: Atmos, dt: number, others: readonly { x: number; z: number; h: number; l: number; b: number; v: number }[] = []): void {
    const u = this.u, sx = Math.sin(env.waveFrom), sz = -Math.cos(env.waveFrom), c = Math.cos(env.waveFrom - ship.heading);
    SHIP.sea.waves.forEach(([w, share], i) => {
      const k = (w * w) / G, ph = (swell[i] ?? 0) + (w + k * ship.speed * c) * lead; u.uWave.value[i]!.set(sx * k, sz * k, env.seaState * 0.62 * share, ph % TAU);
    });
    // Ripples drift down wind and stay put in the world while the ship moves on.
    const wx = -Math.sin(env.windFrom), wz = Math.cos(env.windFrom), sizes = [61, 17.3, 233, 1900], drift = [3.1, 1.6, 6.2, 9];
    sizes.forEach((L, i) => { const x = (ship.x - wx * drift[i]! * time) / L, z = (-ship.y - wz * drift[i]! * time) / L; if (i === 1) u.uOrigin.value[i]!.set(z % 1, x % 1); else u.uOrigin.value[i]!.set(x % 1, z % 1); });
    const curve = ship.speed > 1 ? clamp(ship.yawRate / ship.speed, -0.004, 0.004) : 0; this.turn += (curve - this.turn) * (1 - Math.exp(-dt / 6));
    const a = Math.PI / 2 - ship.heading; u.uShip.value.set(Math.cos(a), Math.sin(a), ship.speed, this.turn);
    for (let i = 0; i < 3; i++) { const o = others[i]; if (o) { u.uThem.value[i]!.set(o.x, o.z, Math.cos(o.h), -Math.sin(o.h)); u.uThemB.value[i]!.set(o.l, o.b, o.v); } else u.uThemB.value[i]!.z = 0; }
    u.uWind.value.set(wx, wz); const wind = env.windSpeed; u.uChop.value = clamp(0.1 + wind * 0.021, 0.12, 0.6); u.uCaps.value = clamp((wind - 5.5) * 0.085, 0, 1.25); u.uAmb.value = atmos.ambient; u.uSunPow.value = atmos.sunPower / 3;
  }
}
