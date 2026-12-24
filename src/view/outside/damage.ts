import * as THREE from 'three';
import { DECK, LIFTS } from '../../sim/data/layout.ts';
import { compDef, DT } from '../../sim/index.ts';
import type { CompState, SimEvent, SimState } from '../../sim/types.ts';
import { worldToShip } from '../../sim/core/math.ts';
import { clamp, type ShipNow } from '../app/frames.ts';
import type { Atmos } from './atmos.ts';
import { Crowd } from './crowd.ts';
import { Marks } from './marks.ts';
import { FLAME, Plume, SMOKE, SPARK, SPRAY } from './plume.ts';

const R = Math.random, spread = (r: number): number => (R() - 0.5) * 2 * r;
/** Half the beam at a station, so smoke from below comes out of the ship's side and not out of thin air. */
const beam = (x: number): number => (x > 88 ? 27 - ((x - 88) / 22) * 12 : 27);

/** Where a room below lets its smoke out: an open lift well above it, or the vents under the deck edge on the lee side. */
export function ventOf(s: Readonly<SimState>, id: string): { x: number; y: number; z: number; out: number } {
  const c = compDef(id), at = s.comps.find((k) => k.id === id)!.seat, inside = at.x >= c.x0 && at.x <= c.x1 && (at.x !== 0 || at.y !== 0), x = clamp(inside ? at.x : (c.x0 + c.x1) / 2, c.x0 + 2, c.x1 - 2);
  if (c.level === 1) for (const l of s.deck.lifts) { const L = LIFTS[l.id]; if (l.pos > 0.5 && L.x > c.x0 && L.x < c.x1) return { x: L.x, y: L.y, z: -3, out: 0 }; }
  const mid = (c.y0 + c.y1) / 2, side = Math.abs(mid) > 4 ? Math.sign(mid) : s.ship.wod.cat.cross > 0 ? -1 : 1; return { x, y: side * (beam(x) + 0.6), z: c.level === 1 ? -4 : -8, out: side };
}

/** What damage looks like from outside: fire, smoke, water, blasts, scorched paint, and the people dealing with it. */
export class Damage {
  readonly group = new THREE.Group(); readonly plume = new Plume(); readonly marks = new Marks(); readonly crowd = new Crowd();
  /** Fire light on the steel. Always there, usually dark, so that no shader has to be rebuilt when something catches fire. */
  readonly glow = new THREE.PointLight(0xff8a3c, 0, 140, 2);
  /** Light of a blast on the windows, gone in a blink. */
  flash = 0; private flashAt = new THREE.Vector3(); private owed = new Map<string, number>(); private seen = -1; private time = -1; private eye = new THREE.Vector3(); private inv = new THREE.Matrix4(); readonly light = new THREE.Color();

  /** A hook dragged over bare steel. `h` = the way it is going, ship axes. */
  hook(x: number, y: number, z: number, h: number, speed: number, dt: number): void { for (let n = this.due('hook', speed * 2.2, dt); n > 0; n--) this.plume.add({ what: SPARK, x, y: y + 0.1, z, vx: Math.cos(h) * speed * 0.55 + spread(3), vy: 0.8 + Math.random() * 2.6, vz: Math.sin(h) * speed * 0.55 + spread(3), life: 0.2 + Math.random() * 0.4, r0: 0.07, r1: 0.03, shade: 1, a: 1 }); }
  constructor() { this.group.add(this.marks.mesh, this.plume.mesh, this.crowd.group, this.glow); this.glow.position.set(0, 4, 0); }

  /** How many of something are due after `dt` at this rate, carrying the fraction. */
  private due(key: string, rate: number, dt: number): number { const v = (this.owed.get(key) ?? R()) + rate * dt, n = Math.floor(v); this.owed.set(key, v - n); return n; }

  private burn(key: string, x: number, y: number, z: number, fire: number, dt: number, dark = 0.045): void {
    const P = this.plume, r = 0.8 + 5.5 * fire, room = P.room;
    for (let n = this.due(key + 'f', (14 + 60 * fire) * room, dt); n > 0; n--) { const a = R() * 6.28, d = Math.sqrt(R()) * r, s = 0.95 + 2.6 * fire + R() * (0.8 + 1.4 * fire); P.add({ what: FLAME, x: x + Math.cos(a) * d, y: z + 0.1, z: y + Math.sin(a) * d, vx: 0, vy: 2.2 + 3.5 * fire + R() * 2, vz: 0, life: 0.45 + R() * 0.55, r0: s * (1.15 - 0.5 * (d / r)), r1: s * 0.35, shade: 1, a: 0.85 }); }
    for (let n = this.due(key + 's', (6 + 10 * fire) * room, dt); n > 0; n--) P.add({ what: SMOKE, x: x + spread(r * 0.6), y: z + 1.4 + fire * 2.5, z: y + spread(r * 0.6), vx: 0, vy: 3.2 + 3.2 * fire + R() * 1.6, vz: 0, life: 6 + R() * 4.5, r0: 1.5 + 2 * fire, r1: 8 + 10 * fire + R() * 4, shade: dark + R() * 0.07, a: 0.72 + 0.28 * fire, heat: 0.12 + 0.4 * fire });
    for (let n = this.due(key + 'k', 5 * fire * room, dt); n > 0; n--) P.add({ what: SPARK, x: x + spread(r * 0.5), y: z + 1, z: y + spread(r * 0.5), vx: spread(2.5), vy: 6 + R() * 6, vz: spread(2.5), life: 0.8 + R(), r0: 0.07, r1: 0.04, shade: 1, a: 1 });
  }
  /** A room below: smoke squeezed out of the ship's side, thicker and blacker with the fire behind it. */
  private vent(s: Readonly<SimState>, c: CompState, dt: number): void {
    const thick = clamp(c.smoke * 0.8 + c.fire * 0.9, 0, 1.3); if (thick < 0.05) return; const v = ventOf(s, c.id), P = this.plume;
    for (let n = this.due(c.id + 'v', (1.2 + 7.5 * thick) * P.room, dt); n > 0; n--) P.add({ what: SMOKE, x: v.x + spread(v.out ? 3.5 : 5), y: v.z, z: v.y + spread(v.out ? 0.4 : 5), vx: spread(1), vy: 3.4 + 2.6 * c.fire + R() * 1.5, vz: v.out * (2.2 + R() * 1.5), life: 5.5 + R() * 4, r0: 0.9 + thick, r1: 5 + 7 * thick, shade: 0.27 - 0.19 * Math.min(1, c.fire * 1.6) + R() * 0.07, a: 0.32 + 0.42 * Math.min(1, thick), heat: c.fire * 0.35 });
    if (c.fire > 0.55 && v.out) this.burn(c.id + 'x', v.x, v.y, v.z, (c.fire - 0.5) * 0.35, dt, 0.12);
  }
  /** Something went off. `size` 1 is a missile, 5 a magazine. */
  private blast(x: number, y: number, z: number, size: number): void {
    const P = this.plume, k = Math.sqrt(size), side = Math.sign(y) || 1;
    if (z < -12 && size < 4) {
      // Below the waterline: a wall of white water beside the ship, then the dirty smoke.
      const e = side * (beam(x) + 5); for (let i = 0; i < 30; i++) P.add({ what: SPRAY, x: x + spread(5 * k), y: -DECK.height + 1, z: e + spread(3), vx: spread(3), vy: 12 + R() * 15 * k, vz: side * R() * 4, life: 2.2 + R() * 1.4, r0: 1.6, r1: 4.5 + R() * 4 * k, shade: 0.95, a: 0.75 });
      for (let i = 0; i < 10; i++) P.add({ what: SMOKE, x: x + spread(4), y: -6, z: e, vx: spread(2), vy: 5 + R() * 5, vz: side * 2, life: 5 + R() * 3, r0: 2, r1: 9 * k, shade: 0.2, a: 0.6 }); return;
    }
    const up = z > -2 || size >= 4 ? Math.max(z, 0.3) : z, dz = z > -2 || size >= 4 ? 0 : side, oy = dz ? side * (beam(x) + 0.5) : y;
    for (let i = 0; i < 15 * k; i++) P.add({ what: FLAME, x: x + spread(2.2 * k), y: up + R() * 2.5 * k, z: oy + spread(2.2 * k), vx: spread(9 * k), vy: 3 + R() * 9 * k, vz: spread(9 * k) + dz * 9, life: 0.35 + R() * 0.5 * k, r0: 1.6 * k, r1: 4.2 * k, shade: 1, a: 1 });
    for (let i = 0; i < 30 * k; i++) P.add({ what: SPARK, x, y: up + 0.6, z: oy, vx: spread(17 * k), vy: 5 + R() * 17 * k, vz: spread(17 * k) + dz * 8, life: 0.9 + R() * 1.6, r0: 0.12, r1: 0.05, shade: 1, a: 1 });
    for (let i = 0; i < 16 * k; i++) P.add({ what: SMOKE, x: x + spread(3 * k), y: up + R() * 3 * k, z: oy + spread(3 * k), vx: spread(6), vy: 4 + R() * 8 * k, vz: spread(6) + dz * 5, life: 5 + R() * 4 * k, r0: 2 * k, r1: 8 * k + R() * 5, shade: 0.05 + R() * 0.07, a: 0.9, heat: 1 });
    // Dust thrown flat along the deck.
    if (!dz) for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.28; P.add({ what: SMOKE, x: x + Math.cos(a) * 2, y: 0.5, z: oy + Math.sin(a) * 2, vx: Math.cos(a) * 24 * k, vy: 0.6, vz: Math.sin(a) * 24 * k, life: 1.6 + R(), r0: 1.2, r1: 4.5 * k, shade: 0.5, a: 0.4 }); }
    this.flash = Math.max(this.flash, Math.min(1.6, 0.8 * k)); this.flashAt.set(x, up + 3, oy);
  }
  private event(e: SimEvent, ship: ShipNow, live: boolean): void {
    let { x, y, z } = e; if (e.frame === 'world') { const p = worldToShip(x, y, ship.x, ship.y, ship.heading); x = p.x; y = p.y; z -= DECK.height; } const aboard = Math.abs(x) < 112 && Math.abs(y) < 29;
    if (e.frame === 'ship' && z > -2 && aboard) { if (e.kind === 'shipHit' || e.kind === 'explosion') this.marks.put('scorch', x, y, 4.5 * Math.sqrt(clamp(e.mag, 0.2, 4)), 0.95); else if (e.kind === 'crash') this.marks.put('scorch', x, y, 4, 0.7); }
    if (!live) return;
    if (e.kind === 'shipHit' || e.kind === 'explosion') this.blast(x, y, z, clamp(e.mag, 0.15, 5)); else if (e.kind === 'crash' && aboard) this.blast(x, y, 0.4, 0.5);
    else if (e.kind === 'ditch') for (let i = 0; i < 16; i++) this.plume.add({ what: SPRAY, x: x + spread(2), y: -DECK.height + 0.5, z: y + spread(2), vx: spread(4), vy: 7 + R() * 9, vz: spread(4), life: 1.5 + R(), r0: 0.9, r1: 3.5, shade: 0.95, a: 0.7 });
    else if (e.kind === 'fireOut' && z > -2) for (let i = 0; i < 12; i++) this.plume.add({ what: SMOKE, x: x + spread(4), y: 0.4, z: y + spread(4), vx: 0, vy: 2 + R() * 2, vz: 0, life: 4 + R() * 3, r0: 1, r1: 6, shade: 0.8, a: 0.4 });
  }

  /** Everything that gives off smoke, for one stretch of time. */
  private feed(s: Readonly<SimState>, dt: number): void {
    const P = this.plume;
    for (const c of s.comps) {
      if (!c.id.startsWith('FD')) { if (c.fire > 0 || c.smoke > 0.06) this.vent(s, c, dt); continue; }
      if (c.fire > 0) { this.burn(c.id, c.seat.x, c.seat.y, 0, c.fire, dt); this.marks.put('scorch', c.seat.x, c.seat.y, 3 + 6.5 * c.fire, 0.55 + 0.4 * c.fire); }
      else if (c.heat > 0.12) for (let n = this.due(c.id + 'h', 2.5 * c.heat, dt); n > 0; n--) P.add({ what: SMOKE, x: c.seat.x + spread(3), y: 0.3, z: c.seat.y + spread(3), vx: 0, vy: 1.2 + R(), vz: 0, life: 3.5 + R() * 2, r0: 0.5, r1: 3.2, shade: 0.55, a: 0.28 });
    }
    for (const d of s.drones) if (d.frame === 'ship' && d.level === 0) {
      if (d.place.kind === 'wreck' && d.hotUntil > s.time) this.burn('w' + d.id, d.pose.x, d.pose.y, 0.8, 0.07 + 0.12 * clamp((d.hotUntil - s.time) / 60, 0, 1), dt, 0.3);
      else if (d.cookoff !== null) for (let n = this.due('c' + d.id, 7, dt); n > 0; n--) P.add({ what: R() < 0.4 ? SPARK : SMOKE, x: d.pose.x + spread(1.5), y: 1.2, z: d.pose.y + spread(1.5), vx: spread(2), vy: 2.5 + R() * 3, vz: spread(2), life: 1 + R(), r0: 0.12, r1: 2, shade: 0.8, a: 0.6 });
    }
    // The hose: a hard jet that breaks up over the fire, steam where it lands, foam left on the steel.
    for (const z of this.crowd.nozzles) {
      const dx = z.tx - z.x, dy = z.ty - z.y, far = Math.hypot(dx, dy) || 1, t = far / 17; for (let n = this.due(`j${z.x.toFixed(0)}`, 34, dt); n > 0; n--) { const w = 0.9 + R() * 0.2; P.add({ what: SPRAY, x: z.x, y: 1.25, z: z.y, vx: (dx / t) * w + spread(0.7), vy: 0.5 * 7.4 * t + spread(0.5), vz: (dy / t) * w + spread(0.7), life: t * 1.15, r0: 0.09, r1: 1.0, shade: 0.95, a: 0.6 }); }
      for (let n = this.due('m' + z.x.toFixed(0), 3 + 4 * z.fire, dt); n > 0; n--) P.add({ what: SMOKE, x: z.tx + spread(2.5), y: 0.6, z: z.ty + spread(2.5), vx: 0, vy: 3 + R() * 2, vz: 0, life: 2.5 + R() * 2, r0: 0.9, r1: 5, shade: 0.85, a: 0.34 });
      if (this.due('o' + z.x.toFixed(0), 0.4, dt)) this.marks.put('foam', z.tx + dx * 0.05 + spread(5), z.ty + dy * 0.05 + spread(5), 2 + R() * 2.5, 0.55);
    }
  }

  update(s: Readonly<SimState>, a: number, dt: number, ship: ShipNow, shipM: THREE.Matrix4, eye: THREE.Vector3, A: Atmos): void {
    const wx = -s.ship.wod.cat.head, wz = -s.ship.wod.cat.cross, back = s.time < this.time - 0.01, jump = this.time < 0 || back || s.time - this.time > 3; this.time = s.time;
    const sun = A.sunPower * 0.12; this.light.copy(A.horizon).multiplyScalar(1.25); this.light.r += A.sunColor.r * sun; this.light.g += A.sunColor.g * sun; this.light.b += A.sunColor.b * sun;
    if (back) { this.marks.clear(); this.seen = -1; } if (this.seen < 0) { this.seen = s.events.length ? s.events[0]!.n - 1 : s.eventSeq; for (const c of s.comps) if (c.id.startsWith('FD') && c.worst < 0.97 && (c.seat.x || c.seat.y)) this.marks.put('scorch', c.seat.x, c.seat.y, 3 + 7 * (1 - c.worst), 0.9); }
    for (const e of s.events) if (e.n > this.seen) { this.seen = e.n; this.event(e, ship, !jump && s.tick - e.tick < 1.5 / DT); }
    this.crowd.update(s, a, dt, Math.min(1, s.env.rain * 1.6));
    // After a jump in time the smoke is already in the air.
    if (jump) { this.plume.clear(); this.flash = 0; for (let i = 0; i < 40; i++) { this.feed(s, 0.22); this.plume.move(0.22, wx, wz); } } else if (dt > 0) { this.feed(s, dt); this.plume.move(dt, wx, wz); }
    this.marks.update(dt, this.light); // Eyes open up at night (see the exposure in the app), so the same fire needs less of its own light.
    this.plume.u.uGlow.value = (1 - 0.72 * A.day) / (1 + 1.1 * (1 - A.day)); this.plume.draw(this.light, this.eye.copy(eye).applyMatrix4(this.inv.copy(shipM).invert()), s.time);
    // One light for the worst fire on deck, or for a blast while it lasts.
    this.flash *= Math.exp(-dt / 0.13); let worst: CompState | null = null; for (const c of s.comps) if (c.id.startsWith('FD') && c.fire > (worst?.fire ?? 0)) worst = c; const f = s.time;
    const fire = worst ? (90 + 620 * worst.fire) * (0.86 + 0.09 * Math.sin(f * 11.3) + 0.08 * Math.sin(f * 17.9 + 1)) : 0, bang = this.flash > 0.02 ? 9000 * this.flash : 0; this.glow.intensity = Math.max(fire, bang); if (bang > fire) this.glow.position.copy(this.flashAt); else if (worst) this.glow.position.set(worst.seat.x, 2.6 + 3 * worst.fire, worst.seat.y);
  }
}
