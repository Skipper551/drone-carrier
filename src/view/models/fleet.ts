import * as THREE from 'three';
import type { DroneTypeId } from '../../sim/types.ts';
import { airframeGeometry, DRONE_TYPES, HINGE } from './airframes.ts';
import { surfaceMaterial, type SurfaceMaterial } from './surface.ts';

const HEAD = `attribute vec4 aInst; attribute vec2 aInst2; uniform vec2 uHinge;
  float foldA() { return abs(aMat.w) > 0.5 && abs(aMat.w) < 1.5 ? aMat.w * aInst.x * 1.92 : 0.0; }`;
const NORMAL = 'float fa = foldA(); if (fa != 0.0) { float c = cos(fa), s = sin(fa); objectNormal.yz = vec2(c * objectNormal.y + s * objectNormal.z, -s * objectNormal.y + c * objectNormal.z); }';
const BODY = `float fb = foldA(); if (fb != 0.0) { float c = cos(fb), s = sin(fb), side = sign(aMat.w); vec2 q = vec2(transformed.y - uHinge.x, transformed.z - side * uHinge.y); transformed.y = uHinge.x + c * q.x + s * q.y; transformed.z = side * uHinge.y - s * q.x + c * q.y; }
  if (aMat.w > 3.5 && aMat.w < 4.5) transformed.y += (1.0 - aInst.z) * 0.95; if (aMat.w > 4.5 && aMat.w < 5.5) transformed.y += (1.0 - aInst.w) * 0.8; if (aMat.w > 5.5 && aMat.w < 6.5 && aInst2.x < 0.5) transformed *= 0.0; if (aMat.w > 19.5 && aMat.w - 19.5 > aInst2.y) transformed *= 0.0;`;

export interface FleetItem { matrix: THREE.Matrix4; fold: number; lamps: number; hook: number; gear: number; stores: boolean; units: number }

/** All airframes of one kind of world in at most eight draw calls. Also used for single models: add one item. */
export class Fleet {
  readonly group = new THREE.Group(); private kinds = new Map<DroneTypeId, { mesh: THREE.InstancedMesh; a: THREE.InstancedBufferAttribute; b: THREE.InstancedBufferAttribute; mat: SurfaceMaterial; n: number }>();
  constructor(private max = 24) {}
  private kind(type: DroneTypeId): { mesh: THREE.InstancedMesh; a: THREE.InstancedBufferAttribute; b: THREE.InstancedBufferAttribute; mat: SurfaceMaterial; n: number } {
    let k = this.kinds.get(type); if (k) return k; const h = HINGE[type], uHinge = { value: new THREE.Vector2(h.y, h.z) }, g = airframeGeometry(type).clone(), a = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 4), 4), b = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 2), 2); g.setAttribute('aInst', a); g.setAttribute('aInst2', b);
    const mat = surfaceMaterial({ wear: 0.45, scale: 0.16, streaks: 0, uniforms: { uHinge }, vertexHead: HEAD, normalBody: NORMAL, vertexBody: BODY + 'if (aMat.w > 2.5 && aMat.w < 3.5) vMat.z *= aInst.y;' });
    const depth = new THREE.MeshDepthMaterial(); depth.onBeforeCompile = (s) => { s.uniforms['uHinge'] = uHinge; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n attribute vec4 aMat; ' + HEAD).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + BODY); };
    const mesh = new THREE.InstancedMesh(g, mat, this.max); mesh.customDepthMaterial = depth; mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.count = 0; mesh.name = type; this.group.add(mesh); k = { mesh, a, b, mat, n: 0 }; this.kinds.set(type, k); return k;
  }
  /** Build every type now, so no shader is compiled in the middle of play. */
  prepare(): void { for (const t of DRONE_TYPES) this.kind(t); }
  begin(): void { for (const k of this.kinds.values()) k.n = 0; }
  add(type: DroneTypeId, i: FleetItem): void { const k = this.kind(type); if (k.n >= this.max) return; k.mesh.setMatrixAt(k.n, i.matrix); k.a.setXYZW(k.n, i.fold, i.lamps, i.hook, i.gear); k.b.setXY(k.n, i.stores ? 1 : 0, i.units); k.n++; }
  end(wet = 0): void { for (const k of this.kinds.values()) { k.mesh.count = k.n; k.mesh.visible = k.n > 0; if (k.n) { k.mesh.instanceMatrix.needsUpdate = true; k.a.needsUpdate = true; k.b.needsUpdate = true; } k.mat.u.uWet.value = wet; } }
}
