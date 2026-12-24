import * as THREE from 'three';
import { noiseTexture } from './noise.ts';

export interface SurfaceOpts {
  /** How dirty: 0 = clean, 1 = badly weathered. */
  wear?: number;
  /** Noise scale: repeats per metre. */
  scale?: number;
  /** Rain streaks and rust running down vertical faces. */
  streaks?: number;
  side?: THREE.Side;
  /** Extra vertex shader code after `transformed` is known, plus its declarations. */
  vertexHead?: string; vertexBody?: string; normalBody?: string;
  /** Declarations and an early test for the fragment shader, to leave parts of a surface out. */
  fragHead?: string; fragCut?: string;
  uniforms?: Record<string, THREE.IUniform>;
  transparent?: boolean; opacity?: number;
}
export type SurfaceMaterial = THREE.MeshStandardMaterial & { u: { uGlow: THREE.IUniform<number>; uWet: THREE.IUniform<number> } & Record<string, THREE.IUniform> };

/**
 * Painted steel, rubber, plastic and lamps in one material. Reads colour and `aMat`
 * (roughness, metalness, glow, tag) from the vertices, and dirties everything with shared noise.
 */
export function surfaceMaterial(o: SurfaceOpts = {}): SurfaceMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: o.side ?? THREE.FrontSide, transparent: o.transparent ?? false, opacity: o.opacity ?? 1 }) as unknown as SurfaceMaterial;
  m.u = { uGlow: { value: 1 }, uWet: { value: 0 }, ...(o.uniforms ?? {}) };
  const u = m.u, wear = (o.wear ?? 0.5).toFixed(3), sc = (o.scale ?? 0.35).toFixed(4), st = (o.streaks ?? 0).toFixed(3);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, { uNoise: { value: noiseTexture() } });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 aMat; varying vec4 vMat; varying vec3 vOP; varying vec3 vON; ${o.vertexHead ?? ''}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n vON = normal; ${o.normalBody ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n vMat = aMat; vOP = position; ${o.vertexBody ?? ''}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D uNoise; uniform float uGlow; uniform float uWet; varying vec4 vMat; varying vec3 vOP; varying vec3 vON; float gDirt; float gFine; ${o.fragHead ?? ''}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n ${o.fragCut ?? ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 an = abs(vON); vec2 nuv = an.y > max(an.x, an.z) ? vOP.xz : (an.x > an.z ? vOP.zy : vOP.xy);
      gDirt = texture2D(uNoise, nuv * ${sc}).r; gFine = texture2D(uNoise, nuv * ${sc} * 5.3).g;
      float keep = 1.0 - clamp(vMat.z, 0.0, 1.0);
      diffuseColor.rgb *= 1.0 + keep * ${wear} * ((gDirt - 0.5) * 0.9 + (gFine - 0.5) * 0.35);
      ${o.streaks ? `float strk = texture2D(uNoise, vec2(nuv.x * 0.21, nuv.y * 0.018)).b * (1.0 - an.y) * ${st};
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.52, 0.43), clamp(strk * 1.3 - 0.12, 0.0, 0.8));` : ''}
      diffuseColor.rgb *= 1.0 - 0.38 * uWet * step(0.3, vON.y);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vMat.x + (gDirt - 0.5) * 0.35 * ' + wear + ' - uWet * 0.45 * step(0.3, vON.y), 0.05, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vMat.y;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vColor.rgb * vMat.z * uGlow;');
  };
  m.customProgramCacheKey = () => ['surface', wear, sc, st, o.vertexHead, o.vertexBody, o.normalBody, o.fragCut].join('|');
  return m;
}
