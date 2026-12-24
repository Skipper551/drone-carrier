import * as THREE from 'three';
import { TABLE } from '../bridge/plan.ts';

/**
 * The glass of the table as a sheet of CSS pixels. Places the drawn plan in the room, keeps the DOM
 * panels glued to it as the camera moves, and turns screen positions into sheet positions.
 */
export class Sheet {
  /** Children are laid out in sheet pixels: x right, y down, z out of the glass. */
  readonly group = new THREE.Group();
  readonly layer: HTMLDivElement;
  width = 1; height = 1; private k = 1;
  private m = new THREE.Matrix4(); private clip = new THREE.Matrix4(); private last = '';
  private ray = new THREE.Raycaster(); private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -TABLE.y); private hit = new THREE.Vector3();

  constructor(parent: HTMLElement) {
    this.group.matrixAutoUpdate = false;
    this.layer = document.createElement('div'); this.layer.className = 'sheet';
    this.layer.style.cssText = 'position:absolute;left:0;top:0;transform-origin:0 0;pointer-events:none;overflow:hidden';
    parent.appendChild(this.layer);
  }
  resize(w: number, h: number): void {
    this.width = w; this.height = h; this.k = Math.min(TABLE.w / w, TABLE.d / h);
    // Columns: sheet x to the bow, sheet y to starboard, sheet z up.
    const k = this.k; this.group.matrix.set(k, 0, 0, (-w / 2) * k, 0, 0, k, TABLE.y, 0, k, 0, (-h / 2) * k, 0, 0, 0, 1);
    this.group.matrixWorldNeedsUpdate = true; this.layer.style.width = w + 'px'; this.layer.style.height = h + 'px'; this.last = '';
  }
  /** Glue the DOM layer to the glass for this camera. `flat` = table view, where no transform is needed. */
  place(cam: THREE.PerspectiveCamera, flat: boolean): void {
    let css = 'none';
    if (!flat) {
      const w = this.width, h = this.height;
      this.clip.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).multiply(this.group.matrix);
      // Clip space to screen pixels, before the divide by w, which CSS does by itself.
      this.m.set(w / 2, 0, 0, w / 2, 0, -h / 2, 0, h / 2, 0, 0, 0, 0, 0, 0, 0, 1).multiply(this.clip);
      const e = this.m.elements; e[2] = 0; e[6] = 0; e[8] = 0; e[9] = 0; e[10] = 1; e[11] = 0; e[14] = 0;
      css = 'matrix3d(' + e.map((x) => +x.toPrecision(9)).join(',') + ')';
    }
    if (css !== this.last) { this.layer.style.transform = css; this.last = css; }
  }
  /** Screen pixels to sheet pixels, or null when the glass is not under the point. */
  at(x: number, y: number, cam: THREE.PerspectiveCamera, flat: boolean): { x: number; y: number } | null {
    if (flat) return { x, y };
    this.ray.setFromCamera(new THREE.Vector2((x / this.width) * 2 - 1, 1 - (y / this.height) * 2), cam);
    const p = this.ray.ray.intersectPlane(this.plane, this.hit); if (!p) return null;
    const sx = p.x / this.k + this.width / 2, sy = p.z / this.k + this.height / 2;
    return sx < 0 || sy < 0 || sx > this.width || sy > this.height ? null : { x: sx, y: sy };
  }
}
