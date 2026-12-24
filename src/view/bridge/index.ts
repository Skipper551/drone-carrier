import * as THREE from 'three';
import type { Game } from '../../game/game.ts';
import type { SimState } from '../../sim/index.ts';
import type { BridgeView, Frame } from '../contracts.ts';
import type { Outside } from '../outside/index.ts';
import { clamp, ease, lerp } from '../app/frames.ts';
import { Crew } from './crew.ts';
import { ROOM, TABLE } from './plan.ts';
import { buildRoom, type Room } from './room.ts';
import { buildDesks, Stations } from './stations.ts';

/** What the room feels like right now, all from the state. */
interface Mood { alert: number; damage: number; power: number; dark: number }
function moodOf(s: Readonly<SimState>): Mood {
  const near = s.contacts.some((c) => (c.playerId ?? c.guess) === 'hostile' && Math.hypot(c.x - s.ship.x, c.y - s.ship.y) < (c.domain === 'missile' ? 20000 : 9000)), fire = s.comps.reduce((m, c) => Math.max(m, c.fire, c.breach > 0 ? 0.5 : 0), 0);
  const life = s.power.got.life, dead = s.power.available <= 0 || life <= 0; return { alert: near || fire > 0.15 || s.power.scram > 0 ? 1 : 0, damage: clamp(fire * 1.5, 0, 1), power: dead ? 0.12 : life === 1 ? 0.6 : 1, dark: dead ? 1 : 0 };
}

/** The room around the table, in room axes. Its light comes from the table, the windows and a few lamps. */
export class Bridge implements BridgeView {
  readonly scene = new THREE.Scene(); readonly room: Room; readonly stations: Stations; readonly crew = new Crew(); readonly frustum = new THREE.Frustum();
  private window = new THREE.DirectionalLight(0xffffff, 1); private hemi = new THREE.HemisphereLight(0xffffff, 0x0a0c0d, 0.3); private glow = new THREE.SpotLight(0xcfe0e4, 6, 9, 1.42, 0.85, 1.5); private lamps: THREE.PointLight[] = []; private desks: THREE.PointLight[] = []; private alarm = new THREE.PointLight(0xff3a22, 0, 9, 1.4);
  private mugX = 0; private mugV = 0; private alert = 0; private power = 1; private dip = 0; private seen = -1; private pressed = false;

  constructor(readonly game: Game, readonly sheet: THREE.Group, private world: Outside) {
    this.room = buildRoom(buildDesks); this.stations = new Stations(game); this.scene.add(this.room.group, this.stations.group, this.crew.mesh, sheet, this.hemi, this.window, this.window.target, this.glow, this.glow.target, this.alarm);
    this.window.position.set(0.8, 2.4, -5); this.window.target.position.set(0, 0.2, 0.6); this.glow.position.set(0, TABLE.y + 0.015, 0); this.glow.target.position.set(0, 4, 0); this.alarm.position.set(-4.6, 1.5, -0.4);
    for (const x of [-3.3, 3.3]) { const l = new THREE.PointLight(0xffdfbb, 1, 7.5, 1.7); l.position.set(x, ROOM.ceiling - 0.25, 0.1); this.lamps.push(l); this.scene.add(l); }
    // Light thrown back by the displays on the faces and desks in front of them.
    for (const [x, y, z] of [[-4.7, 0.45, -0.3], [-2.5, 0.45, -2.25], [2.5, 0.45, -2.25], [4.7, 0.45, -0.3]] as const) { const l = new THREE.PointLight(0xc4d6da, 0.32, 2.6, 1.8); l.position.set(x, y, z); this.desks.push(l); this.scene.add(l); }
  }
  /** Hide everything but the glass when the player's nose is over the table. */
  showRoom(on: boolean): void { this.room.group.visible = this.stations.group.visible = this.crew.mesh.visible = on; for (const l of [...this.lamps, ...this.desks, this.alarm]) l.visible = on; }

  /** Presses on the helm dial. The other stations only show. */
  pointer(ray: THREE.Raycaster, kind: 'down' | 'up' | 'move', _f: Frame): boolean {
    if (kind === 'up') { const was = this.pressed; this.pressed = false; return was; } if (kind === 'move' && !this.pressed) return false;
    const hit = ray.intersectObject(this.stations.helm, false)[0]; if (!hit?.uv) return this.pressed; const o = this.stations.press(hit.uv); if (!o) return this.pressed; if (kind === 'move') return true;
    this.pressed = true; this.game.order({ type: 'helm', heading: o.heading, speed: o.speed }, { kind: 'ship', id: 0 }); return true;
  }
  /** True when the cursor is over something that can be pressed. */
  hot(ray: THREE.Raycaster): boolean { const h = ray.intersectObject(this.stations.helm, false)[0]; return !!h?.uv && this.stations.press(h.uv) !== null; }

  update(f: Frame): void {
    const A = this.world.atmos, n = this.world.now, s = f.game.state, dt = Math.min(f.dt, 0.1), mood = moodOf(s); if (this.seen < 0 || this.seen > s.eventSeq) this.seen = s.eventSeq;
    for (const e of s.events) if (e.n > this.seen) { this.seen = e.n; if (e.kind === 'catTension' || e.kind === 'catFire') { this.crew.glance(0.85, f.now); this.dip = 0.35; } else if (e.kind === 'touch' || e.kind === 'ball') this.crew.glance(-1.15, f.now); }
    this.alert = lerp(this.alert, mood.alert, ease(dt, 0.8)); this.power = lerp(this.power, mood.power, ease(dt, mood.power < this.power ? 0.25 : 1.2)); this.dip *= Math.exp(-dt / 0.5);
    const c = this.window.color.copy(A.horizon).lerp(A.zenith, 0.3), peak = Math.max(c.r, c.g, c.b, 1e-4); c.multiplyScalar(1 / peak); this.window.intensity = 2.3 * peak; this.hemi.color.copy(c); this.hemi.intensity = 0.14 + 0.8 * peak;
    const sag = this.power < 0.9 ? 0.9 + 0.1 * Math.sin(f.now * 13) * Math.sin(f.now * 7.3) : 1, lamp = lerp(1, 0.28, this.alert) * clamp((this.power - 0.12) / 0.88, 0, 1) * sag * (1 - this.dip * 0.4); this.room.lampLevel.value = 1.5 * lamp; for (const l of this.lamps) l.intensity = 0.95 * lamp; this.room.stripLevel.value = 1.6 * Math.max(this.alert, clamp((0.5 - this.power) / 0.38, 0, 1)); this.stations.level.value = clamp(0.35 + this.power * 0.75, 0, 1); for (const l of this.desks) l.intensity = 0.34 * this.stations.level.value;
    // One slow sweep from the engineering side while something burns or floods.
    const sweep = Math.pow(Math.max(0, Math.sin(f.now * 1.6)), 1.6); this.alarm.intensity = mood.damage * sweep * 9;
    this.glow.intensity = 5.2; const g = (this.room.glass.material as THREE.ShaderMaterial).uniforms; g['uTime']!.value = f.now % 1000; g['uRain']!.value = s.env.rain; this.crew.update(f.now, dt); if (this.room.group.visible) this.stations.update(f.now, this.frustum);
    // The mug slides along the far rim when she pitches enough to beat friction.
    const pull = Math.sin(n.pitch) * -9.81, grip = 0.5; if (Math.abs(pull) > grip || Math.abs(this.mugV) > 0.004) this.mugV += (pull - Math.sign(this.mugV || pull) * grip) * Math.min(dt, 0.05); else this.mugV = 0;
    this.mugX += this.mugV * dt; if (this.mugX < -0.6 || this.mugX > 0.25) { this.mugX = clamp(this.mugX, -0.6, 0.25); this.mugV *= -0.2; } this.room.mug.position.x = 0.86 + this.mugX;
  }
}
