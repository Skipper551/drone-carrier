import * as THREE from 'three';
import type { Game } from '../../game/game.ts';
import type { BridgeView, Frame } from '../contracts.ts';
import type { Outside } from '../outside/index.ts';
import { ease, lerp } from '../app/frames.ts';
import { ROOM, TABLE } from './plan.ts';
import { buildRoom, type Room } from './room.ts';

/** The room around the table, in room axes. Its light comes from the table, the windows and a few lamps. */
export class Bridge implements BridgeView {
  readonly scene = new THREE.Scene(); readonly room: Room;
  private window = new THREE.DirectionalLight(0xffffff, 1); private hemi = new THREE.HemisphereLight(0xffffff, 0x0a0c0d, 0.3); private glow = new THREE.SpotLight(0xcfe0e4, 6, 9, 1.38, 0.9, 1.6); private lamps: THREE.PointLight[] = [];
  private mugX = 0; private mugV = 0;

  constructor(readonly game: Game, readonly sheet: THREE.Group, private world: Outside) {
    this.room = buildRoom(); this.scene.add(this.room.group, sheet, this.hemi, this.window, this.window.target, this.glow, this.glow.target);
    this.window.position.set(0.6, 1.9, -5); this.window.target.position.set(0, 0.4, 0.4); this.glow.position.set(0, TABLE.y + 0.02, 0); this.glow.target.position.set(0, 4, 0);
    for (const x of [-3.3, 3.3]) { const l = new THREE.PointLight(0xffe2c0, 1, 7, 1.7); l.position.set(x, ROOM.ceiling - 0.25, -0.2); this.lamps.push(l); this.scene.add(l); }
  }
  pointer(_ray: THREE.Raycaster, _kind: "down" | "up" | "move", _f: Frame): boolean { return false; }
  /** Hide everything but the glass when the player's nose is over the table. */
  showRoom(on: boolean): void { this.room.group.visible = on; for (const l of this.lamps) l.visible = on; }

  update(f: Frame): void {
    const A = this.world.atmos, n = this.world.now, s = f.game.state;
    this.window.color.copy(A.horizon).lerp(A.zenith, 0.3); const c = this.window.color, peak = Math.max(c.r, c.g, c.b, 1e-4); c.multiplyScalar(1 / peak); this.window.intensity = 1.15 * peak * 1.6;
    this.hemi.color.copy(c); this.hemi.intensity = 0.16 + 0.42 * peak; const lamp = 0.35 + 0.65 * (s.power.got.life > 0 ? 1 : 0); this.room.lampLevel.value = lerp(this.room.lampLevel.value, 1.5 * lamp, ease(f.dt, 0.3)); for (const l of this.lamps) l.intensity = 0.55 * this.room.lampLevel.value;
    this.glow.intensity = 5; const g = (this.room.glass.material as THREE.ShaderMaterial).uniforms; g['uTime']!.value = f.now; g['uRain']!.value = s.env.rain;
    // The mug slides along the far rim when she heels or pitches enough to beat friction.
    const pull = Math.sin(n.pitch) * -9.81, grip = 0.55; if (Math.abs(pull) > grip || Math.abs(this.mugV) > 0.004) this.mugV += (pull - Math.sign(this.mugV || pull) * grip) * Math.min(f.dt, 0.05); else this.mugV = 0;
    this.mugX += this.mugV * Math.min(f.dt, 0.05); if (this.mugX < -0.6 || this.mugX > 0.25) { this.mugX = Math.max(-0.6, Math.min(0.25, this.mugX)); this.mugV *= -0.2; } this.room.mug.position.x = 0.86 + this.mugX;
  }
}
