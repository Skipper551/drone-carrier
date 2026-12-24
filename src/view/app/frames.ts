import * as THREE from 'three';
import { DECK } from '../../sim/data/layout.ts';
import type { Pose, SimState } from '../../sim/types.ts';

/**
 * Frames, pinned once. Ship (x fwd, y stbd, z up) is three (x, z, y). World (x east, y north, z up)
 * is three (x, z, -y), and the outside scene is drawn relative to the ship's position so numbers
 * stay small. A ship group with rotation order YZX carries heading, pitch and roll.
 */
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * t;
}
export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
export const smooth01 = (t: number): number => { const c = clamp(t, 0, 1); return c * c * (3 - 2 * c); };
export const smoother = (t: number): number => { const c = clamp(t, 0, 1); return c * c * c * (c * (c * 6 - 15) + 10); };
/** Frame-rate independent approach: the fraction to move this frame for a time constant. */
export const ease = (dt: number, tau: number): number => 1 - Math.exp(-dt / Math.max(1e-4, tau));

/** Metres she settles deeper per share of the space below the waterline that is under water. */
const DRAUGHT = 7;
/** The ship as drawn this frame, between two simulation steps. */
export interface ShipNow { x: number; y: number; heading: number; speed: number; yawRate: number; roll: number; pitch: number; heave: number }
export function shipNow(s: Readonly<SimState>, a: number, out: ShipNow): ShipNow {
  const S = s.ship;
  out.x = lerp(S.px, S.x, a); out.y = lerp(S.py, S.y, a); out.heading = lerpAngle(S.pheading, S.heading, a);
  out.roll = lerp(S.proll, S.roll, a); out.pitch = lerp(S.ppitch, S.pitch, a); out.heave = lerp(S.pheave, S.heave, a) - DRAUGHT * s.damage.sunk;
  out.speed = S.speed; out.yawRate = S.yawRate; return out;
}
/** Put a group at the ship: origin amidships on the flight deck. */
export function placeShip(g: THREE.Object3D, n: ShipNow): void {
  g.rotation.order = 'YZX'; g.rotation.set(n.roll, Math.PI / 2 - n.heading, n.pitch); g.position.set(0, DECK.height + n.heave, 0);
}
/** World position (metres, z above the sea) into the ship-relative outside scene. */
export function worldPoint(n: ShipNow, x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 { return out.set(x - n.x, z, -(y - n.y)); }
export function shipPoint(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 { return out.set(x, z, y); }

export interface PoseNow { x: number; y: number; z: number; h: number }
export function poseNow(p: Pose, a: number, out: PoseNow): PoseNow {
  out.x = lerp(p.px, p.x, a); out.y = lerp(p.py, p.y, a); out.z = lerp(p.pz, p.z, a); out.h = lerpAngle(p.ph, p.h, a); return out;
}
