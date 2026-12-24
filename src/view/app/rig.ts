import * as THREE from 'three';
import type { ViewMode } from '../../game/game.ts';
import { clamp, ease, lerp, lerpAngle, smooth01 } from './frames.ts';
import { EYE, FOV, STEP_EYE, TABLE, WINDOW_EYE } from '../bridge/plan.ts';

const DEG = Math.PI / 180;

/** A number that glides to its goal with no jerk, and can be sent elsewhere halfway without a jolt. */
export class Glide {
  v = 0; private vel = 0; private acc = 0; private t = 1; private T = 1; private c: number[] = []; goal: number;
  constructor(public x: number) { this.goal = x; }
  to(goal: number, seconds: number): void {
    if (goal === this.goal) return; this.goal = goal; this.t = 0; this.T = seconds;
    // Quintic from the present position, speed and acceleration to rest at the goal.
    const T = seconds, d = goal - this.x, v = this.vel, a = this.acc;
    this.c = [this.x, v, a / 2, (20 * d - 12 * v * T - 3 * a * T * T) / (2 * T ** 3), (-30 * d + 16 * v * T + 3 * a * T * T) / (2 * T ** 4), (12 * d - 6 * v * T - a * T * T) / (2 * T ** 5)];
  }
  set(x: number): void { this.x = this.goal = x; this.vel = this.acc = 0; this.t = this.T = 1; }
  get moving(): boolean { return this.t < this.T; }
  step(dt: number): number {
    if (this.t >= this.T) return this.x; this.t = Math.min(this.T, this.t + dt);
    if (this.t >= this.T) { this.x = this.goal; this.vel = this.acc = 0; return this.x; }
    const [a, b, c, d, e, f] = this.c as [number, number, number, number, number, number], t = this.t;
    this.x = clamp(a + t * (b + t * (c + t * (d + t * (e + t * f)))), 0, 1);
    this.vel = b + t * (2 * c + t * (3 * d + t * (4 * e + t * 5 * f))); this.acc = 2 * c + t * (6 * d + t * (12 * e + t * 20 * f)); return this.x;
  }
}

export interface Aim { yaw: number; pitch: number; /** Nothing going on: only a place to rest the eyes. */ idle?: boolean; /** Walk up to the aft pane for this. */ step?: boolean; /** Share of the usual field of view: under 1 looks closer. */ zoom?: number; /** Something that asks for attention, once for each value. */ call?: number }

/**
 * The player's head. Table, bridge and window are one continuous path: `up` runs from the table to
 * standing, `win` from the table side to the glass. Where the head points follows the cursor, with
 * the thing that is happening as its resting place.
 */
export class CameraRig {
  readonly up = new Glide(0); readonly win = new Glide(0);
  readonly camera = new THREE.PerspectiveCamera(FOV.table, 1.6, 0.02, 60);
  mode: ViewMode = 'table'; reduced = false;
  /** Cursor, -1..1 across the window. */
  private cx = 0; private cy = 0; private ox = 0; private oy = 0;
  private yaw = 0; private pitch = 0; private aimYaw = 0.35; private aimPitch = -0.12; private side: 'bow' | 'aft' = 'bow';
  private free = 0; private idle = 0;
  /** The walk to the aft pane and the narrowed eyes, both only while the look is not in the player's hands. */
  private near = new Glide(0); private step = false; private zoom = 1; private zoomTo = 1; private call: number | undefined; private still = 0; private letGo = false;
  /** Set by tests to pin the look direction, degrees. */
  pin: Aim | null = null;
  private shake = 0; private shakeT = 0; private shakeDir = new THREE.Vector3();
  /** Dragged look for touch screens. */
  drag = { yaw: 0, pitch: 0 };

  constructor() { this.camera.rotation.order = 'YXZ'; }

  get lookUp(): number { return this.up.x; }
  get atWindow(): number { return this.win.x; }
  /** Exactly at the table, nothing moving. */
  get settled(): boolean { return this.up.x === 0 && !this.up.moving; }
  /** How far the player has taken the look into their own hands, 0..1. */
  get freeLook(): number { return this.free; }
  get look(): Aim { return { yaw: this.yaw, pitch: this.pitch }; }

  go(mode: ViewMode, instant = false): void {
    if (mode === this.mode && !instant) return;
    if (this.mode === 'table' && mode !== 'table') { this.ox = this.cx; this.oy = this.cy; this.free = 0; this.drag.yaw = this.drag.pitch = 0; this.yaw = this.aimYaw; this.pitch = this.aimPitch; if (this.up.x === 0) { this.near.set(this.step ? 1 : 0); this.zoom = this.zoomTo; } }
    if (mode === 'window') this.side = this.yaw < -0.1 ? 'aft' : 'bow';
    if (mode !== this.mode && this.mode !== 'table') { this.ox = this.cx; this.oy = this.cy; this.free = 0; }
    this.mode = mode; const T = this.reduced ? 0.15 : 0.7, W = this.reduced ? 0.15 : 1.15;
    if (instant) { this.up.set(mode === 'table' ? 0 : 1); this.win.set(mode === 'window' ? 1 : 0); return; }
    this.up.to(mode === 'table' ? 0 : 1, mode === 'table' && this.win.x > 0.3 ? W : T); this.win.to(mode === 'window' ? 1 : 0, W);
  }
  cursor(nx: number, ny: number): void { if (Math.hypot(nx - this.cx, ny - this.cy) > 0.004) { this.still = 0; this.letGo = false; } this.cx = nx; this.cy = ny; }
  /** Where the eye is in the room once it is up. */
  readonly eye = { ...EYE };
  /** Point the head at something. When there is nothing left to watch it lingers, then drifts back. No `dt` = at once. */
  aim(a: Aim, dt = Infinity): void {
    this.step = a.step ?? false; this.zoomTo = a.zoom ?? 1; if (a.call !== undefined && a.call !== this.call && this.still > 1.5) this.letGo = true; if (a.call !== undefined || a.idle) this.call = a.call;
    this.idle = a.idle ? this.idle + dt : 0; if (a.idle && this.idle < 1.2) return;
    const k = a.idle && Number.isFinite(dt) ? ease(dt, 1.1) : 1; this.aimYaw += (a.yaw - this.aimYaw) * k; this.aimPitch += (a.pitch - this.aimPitch) * k;
  }
  /** A blow through the structure. Direction in room axes. */
  kick(size: number, dx: number, dy: number, dz: number): void { this.shake = Math.max(this.shake * Math.exp(-this.shakeT * 9), size); this.shakeT = 0; this.shakeDir.set(dx, dy, dz); }
  /** Damped push, 1 at the blow, back through zero, settled in a fifth of a second. */
  private push(): number { return this.shake * Math.exp(-this.shakeT * 13) * Math.cos(this.shakeT * 26); }
  /** Same blow for the table, in pixels aft and down. */
  kickPx(): { x: number; y: number } { const p = this.reduced ? 0 : this.push(); return Math.abs(p) < 0.02 ? { x: 0, y: 0 } : { x: this.shakeDir.x * p * 3, y: this.shakeDir.y * -p * 3 }; }

  /** Flat in the middle, then steeper towards the edges. */
  private static curve(c: number, reach: number): number { const a = Math.abs(c), f = 0.15; return a <= f ? 0 : Math.sign(c) * reach * Math.pow((a - f) / (1 - f), 1.25); }

  update(dt: number, width: number, height: number): void {
    const u = this.up.step(dt), w = this.win.step(dt); this.shakeT += dt;
    // The further the cursor has moved since looking up, the more it steers, until it steers alone.
    const moved = Math.hypot(this.cx - this.ox, (this.cy - this.oy) * 0.7);
    this.free = Math.max(this.free, smooth01((moved - 0.12) / 0.55)); this.still += dt;
    // A hand that has been resting gives the look back when a drone calls the ball.
    if (this.letGo) { this.free = Math.max(0, this.free - dt / 0.9); this.ox = this.cx; this.oy = this.cy; if (this.free === 0) this.letGo = false; }
    const watching = this.free < 0.45, step = this.step && watching; this.near.to(step ? 1 : 0, this.reduced ? 0.15 : 1.5); this.zoom += ((watching ? this.zoomTo : 1) - this.zoom) * ease(dt, 0.45);
    const n = this.near.step(dt), ex = lerp(EYE.x, STEP_EYE.x, n), ey = lerp(EYE.y, STEP_EYE.y, n), ez = lerp(EYE.z, STEP_EYE.z, n);
    const baseYaw = w > 0.5 ? (this.side === 'bow' ? 58 : -58) * DEG : 0;
    // Along the glass, not back through the room.
    const seen = w > 0.5 ? (this.side === 'bow' ? Math.max(this.aimYaw, -20 * DEG) : Math.min(this.aimYaw, 20 * DEG)) : this.aimYaw; let yaw = lerpAngle(seen, baseYaw + CameraRig.curve(this.cx, (w > 0.5 ? 72 : 80) * DEG), this.free);
    let pitch = lerp(this.aimPitch, (w > 0.5 ? -13 : -7) * DEG - CameraRig.curve(this.cy, (w > 0.5 ? 34 : 25) * DEG), this.free);
    yaw += this.drag.yaw; pitch += this.drag.pitch;
    if (this.pin) { yaw = this.pin.yaw; pitch = this.pin.pitch; }
    const k = ease(dt, this.free > 0.5 ? 0.12 : 0.28); this.yaw += (clamp(yaw, -2.35, 2.35) - this.yaw) * k; this.pitch += (clamp(pitch, -0.95, 0.6) - this.pitch) * k;

    const aspect = width / Math.max(1, height), cam = this.camera;
    // Table: straight above the glass, at the height where the sheet fills the view exactly.
    const sheetH = Math.min(TABLE.d, TABLE.w / aspect), yT = TABLE.y + sheetH / 2 / Math.tan((FOV.table * DEG) / 2);
    const wEye = WINDOW_EYE[this.side], sx = this.side === 'bow' ? 1 : -1;
    // Bridge to window goes round the end of the table, not over it.
    const q = 1 - w, bx = q * q * ex + 2 * q * w * 2.5 * sx + w * w * wEye.x, by = q * q * ey + 2 * q * w * 1.6 + w * w * wEye.y, bz = q * q * ez + 2 * q * w * 0.95 + w * w * wEye.z;
    this.eye.x = bx; this.eye.y = by; this.eye.z = bz; cam.position.set(bx * u, lerp(yT, by, u), bz * u);
    // A person raises the chin first and turns while rising.
    const turn = u * u * (3 - 2 * u); cam.rotation.set(lerp(-Math.PI / 2, this.pitch, u), -this.yaw * turn, 0);
    if (u > 0 && !this.reduced) { const p = this.push() * 0.012 * u; if (Math.abs(p) > 1e-5) { cam.position.addScaledVector(this.shakeDir, p); cam.rotation.x += p * 0.35; } }
    const wide = 2 * Math.atan(Math.tan((78 * DEG) / 2) / aspect) / DEG, standing = Math.max(lerp(FOV.bridge, FOV.window, w), Math.min(82, wide * 0.8));
    cam.fov = lerp(FOV.table, standing * this.zoom, u); cam.aspect = aspect; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  }
}
