import type * as THREE from 'three';
import type { Game } from '../game/game.ts';

/**
 * THE SHEET. The glass of the command table is a flat sheet measured in CSS pixels: x right,
 * y down, origin top left, the same size as the browser window. In table view the camera looks
 * straight at it so that sheet pixels and screen pixels coincide. Everything on the table, both
 * the drawn plan and the DOM panels, is laid out in sheet pixels. The app places the sheet in the
 * room and keeps the DOM layer glued to it as the camera moves, so table code never thinks in 3D.
 */
export interface SheetPointer {
  kind: 'down' | 'move' | 'up' | 'cancel' | 'wheel' | 'double' | 'context' | 'leave';
  x: number; y: number; button: number; shift: boolean; alt: boolean; ctrl: boolean;
  delta: number; touch: boolean;
}

export interface Frame {
  game: Game;
  /** Real seconds since the last frame and since start. */
  dt: number; now: number;
  /** Interpolation between the previous step's pose and this one's. */
  alpha: number;
  /** 0 = at the table, 1 = fully looking up. */
  lookUp: number;
  /** 0 = on the bridge, 1 = the eye is out over the deck, following something. */
  outdoors?: number;
}

export interface TableView {
  /** Added to the sheet group: one unit is one sheet pixel, y down is already handled by the group. */
  object: THREE.Object3D;
  /** Covers the sheet, laid out in sheet pixels. */
  dom: HTMLElement;
  resize(width: number, height: number): void;
  update(f: Frame): void;
  /** True when handled. */
  pointer(e: SheetPointer, f: Frame): boolean;
  key(e: KeyboardEvent, f: Frame): boolean;
  /** CSS cursor wanted right now. */
  cursor: string;
}

export interface OutsideView { scene: THREE.Scene; resize(w: number, h: number): void; update(f: Frame, eye: THREE.Camera): void }
export interface BridgeView { scene: THREE.Scene; sheet: THREE.Group; update(f: Frame): void; pointer?(ray: THREE.Raycaster, kind: 'down' | 'up' | 'move', f: Frame): boolean }
export interface AudioView { update(f: Frame): void; unlock(): void }
