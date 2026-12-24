import * as THREE from 'three';
import { noiseTexture } from '../models/noise.ts';
import type { Atmos } from './atmos.ts';

/**
 * The painted deck texture is five centimetres to the pixel, fine from the bridge and mush from the
 * glass. Close up the shader adds what the eye expects there: grit in the paint, recessed tie-down
 * points, rubbed steel, and water that stands in the low places and mirrors the sky.
 */
export function deckSurface(tex: THREE.Texture, atmos: Atmos): THREE.MeshStandardMaterial & { u: { uWet: THREE.IUniform<number> } } {
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.93, metalness: 0.02 }) as THREE.MeshStandardMaterial & { u: { uWet: THREE.IUniform<number> } }; m.u = { uWet: { value: 0 } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, m.u, { uNoise: { value: noiseTexture() }, uHor: atmos.u.uHor, uZen: atmos.u.uZen });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n varying vec2 vDk; varying vec3 vDw;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vDk = position.xz; vDw = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n varying vec2 vDk; varying vec3 vDw; uniform sampler2D uNoise; uniform float uWet; uniform vec3 uHor, uZen; float gPool, gPad;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float dkFar = length(cameraPosition - vDw), near = 1.0 - smoothstep(30.0, 95.0, dkFar); vec4 n1 = texture2D(uNoise, vDk / 23.0), n2 = texture2D(uNoise, vDk / 3.1), n3 = texture2D(uNoise, vDk / 0.71);
        // Broad stains first, then the grit.
        diffuseColor.rgb *= 0.80 + 0.40 * n1.r; diffuseColor.rgb *= 1.0 + near * ((n2.r - 0.5) * 0.30 + (n3.g - 0.5) * 0.42 * (1.0 - smoothstep(12.0, 40.0, dkFar)));
        // Where wheels and boots have gone for years the grit is worn to the steel.
        float worn = smoothstep(0.60, 0.80, n1.g * 0.6 + n2.r * 0.4); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.060, 0.066, 0.068), worn * 0.28);
        // Tie-down points: a dished cup with a cross bar, every two and a half metres.
        vec2 c = (fract(vDk / 2.5) - 0.5) * 2.5; float r = length(c), cup = 1.0 - smoothstep(0.08, 0.105, r), rim = (1.0 - smoothstep(0.012, 0.025, abs(r - 0.11))) * 0.4, bar = cup * (1.0 - smoothstep(0.014, 0.022, min(abs(c.x), abs(c.y)))); float show = 1.0 - smoothstep(14.0, 48.0, dkFar); gPad = show * max(cup, rim);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012), cup * show * 0.7); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.075, 0.08, 0.08), max(bar, rim) * show * 0.7);
        gPool = uWet * smoothstep(0.60 - 0.06 * uWet, 0.70, n1.r * 0.7 + texture2D(uNoise, vDk / 9.0).r * 0.3); diffuseColor.rgb *= 1.0 - 0.42 * uWet - 0.25 * gPool;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(roughness, 0.45, uWet), 0.10, gPool);')
      .replace('#include <emissivemap_fragment>', `{ vec3 vv = normalize(cameraPosition - vDw); float nv = clamp(vv.y, 0.0, 1.0), fr = 0.02 + 0.98 * pow(1.0 - nv, 5.0); vec3 rs = mix(uHor, uZen, 1.0 - exp(-nv * 3.4)); totalEmissiveRadiance += rs * fr * mix(0.10 + 0.22 * uWet, 0.42, gPool); }`);
  }; m.customProgramCacheKey = () => 'deck'; return m;
}
