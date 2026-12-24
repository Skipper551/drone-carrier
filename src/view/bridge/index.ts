import * as THREE from 'three';
import type { Alarm } from '../../game/alarm.ts';
import type { Game } from '../../game/game.ts';
import { q, type SimEvent, type SimState } from '../../sim/index.ts';
import { cue } from '../ui/cue.ts';
import type { BridgeView, Frame } from '../contracts.ts';
import type { Outside } from '../outside/index.ts';
import { clamp, ease, lerp } from '../app/frames.ts';
import { Crew } from './crew.ts';
import { Loose } from './loose.ts';
import { BOARD, ROOM, TABLE } from './plan.ts';
import { buildRoom, type Room } from './room.ts';
import { buildDesks, Stations } from './stations.ts';

/** What the room feels like right now, all from the state. */
interface Mood {
  /** Something is burning or flooding: lamps half down so eyes adapt, amber along the floor. */ trouble: number;
  /** Missiles on the way: battle light. */ raid: number;
  power: number; dark: boolean;
}
function moodOf(s: Readonly<SimState>, alarm: Alarm): Mood {
  const l = alarm.lamps, dark = s.power.available <= 0 || q.bridgeDark(s as SimState) !== null; return { trouble: l.fire || l.flood || l.magazine || l.power ? 1 : 0, raid: l.raid ? 1 : 0, power: dark ? 0.12 : s.power.got.life === 1 ? 0.6 : 1, dark };
}

/** The room around the table, in room axes. Its light comes from the table, the windows and a few lamps. */
export class Bridge implements BridgeView {
  readonly scene = new THREE.Scene(); readonly room: Room; readonly stations: Stations; readonly crew = new Crew(); readonly frustum = new THREE.Frustum();
  private window = new THREE.DirectionalLight(0xffffff, 1); private hemi = new THREE.HemisphereLight(0xffffff, 0x0a0c0d, 0.3); private glow = new THREE.SpotLight(0xcfe0e4, 6, 9, 1.42, 0.85, 1.5); private lamps: THREE.PointLight[] = []; private desks: THREE.PointLight[] = []; private alarm = new THREE.PointLight(0xff3a22, 0, 9, 1.4);
  readonly loose: Loose; private trouble = 0; private raid = 0; private dark = 0; private jolt = 0; private rang = false; private warm = new THREE.Color(0xffdfbb); private red = new THREE.Color(0xff3218); private cold = new THREE.Color(0xcfe2ff); private power = 1; private dip = 0; private seen = -1; private pressed = false;

  constructor(readonly game: Game, readonly sheet: THREE.Group, private world: Outside) {
    this.room = buildRoom(buildDesks); this.stations = new Stations(game); this.loose = new Loose(this.room.material); this.scene.add(this.loose.group, this.room.group, this.stations.group, this.crew.mesh, sheet, this.hemi, this.window, this.window.target, this.glow, this.glow.target, this.alarm);
    this.window.position.set(0.8, 2.4, -5); this.window.target.position.set(0, 0.2, 0.6); this.glow.position.set(0, TABLE.y + 0.015, 0); this.glow.target.position.set(0, 4, 0); this.alarm.position.set(-4.6, 1.5, -0.4);
    for (const x of [-3.3, 3.3]) { const l = new THREE.PointLight(0xffdfbb, 1, 7.5, 1.7); l.position.set(x, ROOM.ceiling - 0.25, 0.1); this.lamps.push(l); this.scene.add(l); }
    // Light thrown back by the displays on the faces and desks in front of them.
    for (const [x, y, z] of [[-4.7, 0.45, -0.3], [-2.5, 0.45, -2.25], [2.5, 0.45, -2.25], [4.7, 0.45, -0.3]] as const) { const l = new THREE.PointLight(0xc4d6da, 0.32, 2.6, 1.8); l.position.set(x, y, z); this.desks.push(l); this.scene.add(l); }
  }
  /** Hide everything but the glass when the player's nose is over the table. */
  showRoom(on: boolean): void { this.room.group.visible = this.stations.group.visible = this.crew.mesh.visible = this.loose.group.visible = on; for (const l of [...this.lamps, ...this.desks, this.alarm]) l.visible = on; }

  /** Presses on the helm dial and on the warning panel. The other stations only show. */
  pointer(ray: THREE.Raycaster, kind: 'down' | 'up' | 'move', _f: Frame): boolean {
    if (kind === 'up') { const was = this.pressed; this.pressed = false; return was; } if (kind === 'move' && !this.pressed) return false;
    if (kind === 'down' && this.game.alarm.open && ray.intersectObject(this.stations.warn, false).length) { this.game.alarm.hush(); cue('press'); return true; }
    const hit = ray.intersectObject(this.stations.helm, false)[0]; if (!hit?.uv) return this.pressed; const o = this.stations.press(hit.uv); if (!o) return this.pressed; if (kind === 'move') return true;
    this.pressed = true; this.game.order({ type: 'helm', heading: o.heading, speed: o.speed }, { kind: 'ship', id: 0 }); return true;
  }
  /** True when the cursor is over something that can be pressed. */
  hot(ray: THREE.Raycaster): boolean { if (this.game.alarm.open && ray.intersectObject(this.stations.warn, false).length) return true; const h = ray.intersectObject(this.stations.helm, false)[0]; return !!h?.uv && this.stations.press(h.uv) !== null; }

  /** How far the player has walked to the glass, 0 to 1. */ atGlass = 0;
  /** `eye` = where the player's head is, room axes. */
  update(f: Frame, eye?: { x: number; z: number }): void {
    const A = this.world.atmos, n = this.world.now, g = f.game, s = g.state, dt = Math.min(f.dt, 0.1), move = g.paused ? 0 : dt, alarm = g.alarm, mood = moodOf(s, alarm); if (this.seen < 0 || this.seen > s.eventSeq) this.seen = s.eventSeq; this.jolt = 0;
    for (const e of s.events) if (e.n > this.seen) { this.seen = e.n; this.happened(e, f.now); }
    // The plot is where the news is: heads go there once when the bell starts.
    if (alarm.ringing && !this.rang && mood.trouble) this.crew.glance(Math.atan2(BOARD.x, -(BOARD.z - 0.3)), f.now); this.rang = alarm.ringing;
    this.trouble = lerp(this.trouble, mood.trouble, ease(dt, 0.9)); this.raid = lerp(this.raid, mood.raid, ease(dt, 0.8)); this.dark = lerp(this.dark, mood.dark ? 1 : 0, ease(dt, mood.dark ? 0.15 : 0.6)); this.power = lerp(this.power, mood.power, ease(dt, mood.power < this.power ? 0.25 : 1.2)); this.dip *= Math.exp(-dt / 0.5);
    const c = this.window.color.copy(A.horizon).lerp(A.zenith, 0.3), peak = Math.max(c.r, c.g, c.b, 1e-4); c.multiplyScalar(1 / peak); this.window.intensity = 2.3 * peak; this.hemi.color.copy(c); this.hemi.intensity = 0.14 + 0.8 * peak;
    // A blast outside throws its light through every window at once.
    const flash = this.world.damage.flash; if (flash > 0.02) { this.window.color.lerp(this.warm, Math.min(1, flash * 2)); this.window.intensity += flash * 9; }
    const sag = this.power < 0.9 ? 0.9 + 0.1 * Math.sin(f.now * 13) * Math.sin(f.now * 7.3) : 1, calm = Math.min(lerp(1, 0.55, this.trouble), lerp(1, 0.28, this.raid)), lamp = calm * clamp((this.power - 0.12) / 0.88, 0, 1) * sag * (1 - this.dip * 0.75); const night = Math.pow(1 - A.day, 1.5); /* Red light keeps eyes fit for the dark outside. */ this.room.lampLevel.value = 1.5 * lamp * (1 - 0.93 * night);
    // Without power two battery lanterns and the strips along the floor are left.
    for (const l of this.lamps) { l.intensity = 0.95 * lamp * (1 + 0.9 * night) + 0.3 * this.dark; l.color.copy(this.warm).lerp(this.red, night).lerp(this.cold, this.dark); } this.room.batteryLevel.value = 0.03 + 1.6 * this.dark; this.room.stripLevel.value = Math.max(1.6 * this.raid, 0.75 * this.trouble, 1.8 * this.dark, 0.6 * night); this.stations.level.value = clamp(mood.dark ? 0 : 0.35 + this.power * 0.75, 0, 1) * (1 - 0.5 * night); for (const l of this.desks) l.intensity = 0.34 * this.stations.level.value;
    // One slow sweep of red from the engineering side, only while the bell rings. After that the lamps on the panel say it.
    const sweep = alarm.ringing ? Math.pow(Math.max(0, Math.sin(f.now * 3.2)), 1.6) * 8 : 0; if (sweep > 0 || this.dark < 0.05) { this.alarm.position.set(-4.6, 1.5, -0.4); this.alarm.intensity = sweep; } else { this.alarm.position.set(0, -0.35, -1.7); this.alarm.intensity = 0.9 * this.dark; }
    this.glow.intensity = 5.2 * (1 - 0.35 * this.dark) * (1 - 0.45 * night); const u = (this.room.glass.material as THREE.ShaderMaterial).uniforms; u['uTime']!.value = f.now % 1000; u['uRain']!.value = s.env.rain; u['uTint']!.value = lerp(0.24, 0.05, this.atGlass); u['uGlow']!.value = 1 - 0.7 * this.atGlass; (u['uOut']!.value as THREE.Color).copy(A.horizon); this.crew.update(f.now, move, s.comps.some((k) => k.fire > 0.03 || k.breach > 0.0008), eye); if (this.room.group.visible) this.stations.update(f.now, this.frustum);
    this.loose.update(n.roll, n.pitch, move, this.jolt);
  }
  private happened(e: SimEvent, now: number): void {
    if (e.kind === 'catTension' || e.kind === 'catFire') { this.crew.glance(0.85, now); this.dip = 0.19; } else if (e.kind === 'touch' || e.kind === 'ball') this.crew.glance(-1.15, now);
    else if ((e.kind === 'shipHit' || e.kind === 'explosion' || e.kind === 'crash') && e.frame === 'ship') { const dx = e.x - ROOM.at.x, dz = e.y - ROOM.at.z, far = Math.hypot(dx, dz) || 1, k = Math.min(1.6, 0.35 + e.mag * 0.5) / (1 + far / 150); this.jolt = Math.max(this.jolt, k); this.crew.shove((-dx / far) * 3.4 * k, (-dz / far) * 3.4 * k); this.dip = Math.min(1.2, 0.5 + k * 0.6); if (e.z > -2) this.crew.glance(clamp(Math.atan2(dx, -dz), -1.6, 1.6), now); }
  }
}
