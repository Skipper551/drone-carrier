import * as THREE from 'three';
import type { DroneTypeId } from '../../sim/types.ts';
import { airframeGeometry, DRONE_TYPES, HINGE } from './airframes.ts';
import { surfaceMaterial, type SurfaceMaterial } from './surface.ts';

const HEAD = `attribute vec4 aInst; attribute vec2 aInst2; attribute vec4 aInst3; uniform vec2 uHinge;
  float foldA() { return abs(aMat.w) > 0.5 && abs(aMat.w) < 1.5 ? aMat.w * aInst.x * 1.92 : 0.0; }`;
const NORMAL = 'float fa = foldA(); if (fa != 0.0) { float c = cos(fa), s = sin(fa); objectNormal.yz = vec2(c * objectNormal.y + s * objectNormal.z, -s * objectNormal.y + c * objectNormal.z); }';
const BODY = `float fb = foldA(); if (fb != 0.0) { float c = cos(fb), s = sin(fb), side = sign(aMat.w); vec2 q = vec2(transformed.y - uHinge.x, transformed.z - side * uHinge.y); transformed.y = uHinge.x + c * q.x + s * q.y; transformed.z = side * uHinge.y - s * q.x + c * q.y; }
  if (aMat.w > 3.5 && aMat.w < 4.5) transformed.y += (1.0 - aInst.z) * 0.95; if (aMat.w > 4.5 && aMat.w < 5.5) transformed.y += (1.0 - aInst.w) * 0.8; if (aMat.w > 5.5 && aMat.w < 6.5 && aInst2.x < 0.5) transformed *= 0.0; if (aMat.w > 19.5 && aMat.w - 19.5 > aInst2.y) transformed *= 0.0;
  if (aMat.w > 6.5 && aMat.w < 7.5) { float c = cos(aInst3.x), s = sin(aInst3.x); vec2 q = transformed.yz - uv; transformed.yz = uv + vec2(c * q.x - s * q.y, s * q.x + c * q.y); }
  if (aMat.w > 7.5 && aMat.w < 8.5) { float c = cos(aInst3.x), s = sin(aInst3.x); vec2 q = transformed.xz - uv; transformed.xz = uv + vec2(c * q.x + s * q.y, -s * q.x + c * q.y); }
  if (aMat.w > 8.5 && aMat.w < 9.5 && aInst3.y < 0.25) transformed *= 0.0;
  if (aMat.w > 9.5 && aMat.w < 10.5) { float d = clamp(aInst3.z + uv.y * aInst3.w, -0.55, 0.55); transformed.y += uv.x * sin(d); transformed.x += uv.x * (1.0 - cos(d)); }`;
/** A rotor at speed is a shimmer: the blades thin out and a disc of scattered dots takes over. Sorting sheer glass by hand is not worth it for this. */
const CUT = 'float gn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); if (vMat.w > 6.5 && vMat.w < 8.5 && gn < vSpin * 0.62) discard; if (vMat.w > 8.5 && vMat.w < 9.5 && gn > vSpin * 0.2) discard;';

export interface FleetItem { matrix: THREE.Matrix4; fold: number; lamps: number; hook: number; gear: number; stores: boolean; units: number; /** Rotor angle and speed 0..1. */ spin?: number; rev?: number; /** Control surfaces, radians, trailing edge up positive: both together, and left against right. */ pitch?: number; roll?: number }

/** All airframes of one kind of world in at most eight draw calls. Also used for single models: add one item. */
export class Fleet {
  readonly group = new THREE.Group(); private kinds = new Map<DroneTypeId, { mesh: THREE.InstancedMesh; a: THREE.InstancedBufferAttribute; b: THREE.InstancedBufferAttribute; c: THREE.InstancedBufferAttribute; mat: SurfaceMaterial; n: number }>();
  constructor(private max = 24) {}
  private kind(type: DroneTypeId): { mesh: THREE.InstancedMesh; a: THREE.InstancedBufferAttribute; b: THREE.InstancedBufferAttribute; c: THREE.InstancedBufferAttribute; mat: SurfaceMaterial; n: number } {
    let k = this.kinds.get(type); if (k) return k; const h = HINGE[type], uHinge = { value: new THREE.Vector2(h.y, h.z) }, g = airframeGeometry(type).clone(), a = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 4), 4), b = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 2), 2); g.setAttribute('aInst', a); g.setAttribute('aInst2', b); const c = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 4), 4); g.setAttribute('aInst3', c);
    const mat = surfaceMaterial({ wear: 0.45, scale: 0.16, streaks: 0, uniforms: { uHinge }, vertexHead: HEAD + ' varying float vSpin;', normalBody: NORMAL, vertexBody: BODY + 'vSpin = aInst3.y; if (aMat.w > 2.5 && aMat.w < 3.5) vMat.z *= aInst.y;', fragHead: 'varying float vSpin;', fragCut: CUT });
    const depth = new THREE.MeshDepthMaterial(); depth.onBeforeCompile = (s) => { s.uniforms['uHinge'] = uHinge; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n attribute vec4 aMat; ' + HEAD).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + BODY + 'if (aMat.w > 8.5 && aMat.w < 9.5) transformed *= 0.0;'); };
    const mesh = new THREE.InstancedMesh(g, mat, this.max); mesh.customDepthMaterial = depth; mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.count = 0; mesh.name = type; this.group.add(mesh); k = { mesh, a, b, c, mat, n: 0 }; this.kinds.set(type, k); return k;
  }
  /** Build every type now, so no shader is compiled in the middle of play. */
  prepare(): void { for (const t of DRONE_TYPES) this.kind(t); }
  begin(): void { for (const k of this.kinds.values()) k.n = 0; }
  add(type: DroneTypeId, i: FleetItem): void { const k = this.kind(type); if (k.n >= this.max) return; k.mesh.setMatrixAt(k.n, i.matrix); k.a.setXYZW(k.n, i.fold, i.lamps, i.hook, i.gear); k.b.setXY(k.n, i.stores ? 1 : 0, i.units); k.c.setXYZW(k.n, i.spin ?? 0, i.rev ?? 0, i.pitch ?? 0, i.roll ?? 0); k.n++; }
  end(wet = 0): void { for (const k of this.kinds.values()) { k.mesh.count = k.n; k.mesh.visible = k.n > 0; if (k.n) { k.mesh.instanceMatrix.needsUpdate = true; k.a.needsUpdate = true; k.b.needsUpdate = true; k.c.needsUpdate = true; } k.mat.u.uWet.value = wet; } }
}
