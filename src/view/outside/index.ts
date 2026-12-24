import * as THREE from 'three';
import type { Game } from '../../game/game.ts';
import { DT } from '../../sim/index.ts';
import { worldToShip } from '../../sim/core/math.ts';
import { DECK } from '../../sim/data/layout.ts';
import type { LiftId } from '../../sim/types.ts';
import { lerp, placeShip, poseNow, shipNow, type ShipNow } from '../app/frames.ts';
import { HANGAR_DROP, LAYER_ISLAND } from '../bridge/plan.ts';
import type { Frame, OutsideView } from '../contracts.ts';
import { Atmos, buildSky } from './atmos.ts';
import { Damage } from './damage.ts';
import { DeckLights } from './decklights.ts';
import { Life } from './life.ts';
import { Rain } from './rain.ts';
import { Sea } from './sea.ts';
import { buildShip, type ShipModel } from './shipmodel.ts';

/**
 * The real world around the ship, drawn relative to her position. It draws truth (`actors`), not
 * the picture, because this is what is really out there.
 */
export class Outside implements OutsideView {
  readonly scene = new THREE.Scene(); readonly atmos = new Atmos();
  /** Everything in ship axes hangs here: heading, pitch, roll and heave. */
  readonly ship = new THREE.Group(); readonly now: ShipNow = { x: 0, y: 0, heading: 0, speed: 0, yawRate: 0, roll: 0, pitch: 0, heave: 0 };
  readonly model: ShipModel; readonly life: Life; readonly damage = new Damage(); readonly lights = new DeckLights(); readonly rain: Rain; readonly sea: Sea; readonly sun = new THREE.DirectionalLight(0xffffff, 3); private sky: THREE.Mesh; private hemi = new THREE.HemisphereLight(0xffffff, 0x223036, 1); private fog = new THREE.FogExp2(0x9aa4a8, 1e-4);
  private low: boolean;

  constructor(readonly game: Game, maxTex: number) {
    this.low = game.settings.quality === 'low'; this.sky = buildSky(this.atmos); this.sea = new Sea(this.atmos); this.model = buildShip(this.low, maxTex, this.atmos); this.life = new Life(this.model); this.rain = new Rain(this.low); this.ship.add(this.model.group, this.life.deck, this.damage.group, this.lights.group, this.rain.mesh); this.scene.add(this.life.world);
    this.scene.add(this.sky, this.sea.mesh, this.ship, this.hemi, this.sun, this.sun.target); this.scene.fog = this.fog;
    const c = this.sun.shadow.camera; c.left = c.bottom = -DECK.x1 - 12; c.right = c.top = DECK.x1 + 12; c.near = 10; c.far = 420; c.layers.enable(LAYER_ISLAND); this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.05; this.setQuality(this.low);
  }
  setQuality(low: boolean): void { this.low = low; this.sun.castShadow = !low; this.sea.quality(low); }
  resize(): void { /* cameras belong to the app */ }

  /** Weather and light, needed by the room even when no window is in view. */
  prepare(f: Frame): void {
    const s = f.game.state, a = f.game.paused ? 1 : f.alpha; shipNow(s, a, this.now); placeShip(this.ship, this.now); this.ship.updateMatrixWorld(); this.atmos.update(s.env, s.time);
  }
  private eye = new THREE.Vector3(); private inv = new THREE.Matrix4(); private pose = { x: 0, y: 0, z: 0, h: 0 };
  update(f: Frame, eye: THREE.Camera): void {
    const s = f.game.state, a = f.game.paused ? 1 : f.alpha, A = this.atmos, lead = (a - 1) * DT;
    this.sea.update(s.env, this.now, s.ship.swell, s.time + lead, lead, A, f.dt, this.life.wakes);
    this.sun.color.copy(A.sunColor); this.sun.intensity = A.sunPower; this.sun.target.position.set(0, 10, 0); this.sun.position.copy(A.sunDir).multiplyScalar(210).add(this.sun.target.position);
    this.hemi.color.copy(A.zenith).lerp(A.horizon, 0.55); this.hemi.groundColor.copy(A.horizon).multiplyScalar(0.28); this.hemi.intensity = 3.4; this.fog.color.copy(A.horizon); this.fog.density = A.fogDensity * 0.85;
    const wet = Math.min(1, s.env.rain * 1.6); this.model.metal.u.uWet.value = wet; this.model.deckMaterial.u.uWet.value = wet;
    for (const l of s.deck.lifts) this.model.lifts[l.id as LiftId].position.y = -lerp(l.ppos, l.pos, a) * HANGAR_DROP;
    const dt = f.game.paused ? 0 : f.dt, d = s.drones.find((x) => x.phase === 'final' || x.phase === 'rollout'), p = d ? poseNow(d.pose, a, this.pose) : null, L = p && d ? (d.frame === 'ship' ? { x: p.x, y: p.y, h: p.h, up: p.z } : { ...worldToShip(p.x, p.y, s.ship.x, s.ship.y, s.ship.heading), h: p.h - s.ship.heading, up: p.z }) : null; this.lights.update(s, dt, A, f.now, L);
    this.life.update(f, a, this.now, this.ship.matrixWorld, A, this.lights.level); this.damage.update(s, a, f.game.paused ? 0 : f.dt, this.now, this.ship.matrixWorld, this.eye.setFromMatrixPosition(eye.matrixWorld), A);
    if (dt) for (const b of s.drones) if ((b.phase === 'bolter' || b.phase === 'rollout') && b.leg === 0 && b.type !== 'lifter') { const q = poseNow(b.pose, a, this.pose), h = b.frame === 'ship' ? { x: q.x, y: q.y, h: q.h } : { ...worldToShip(q.x, q.y, s.ship.x, s.ship.y, s.ship.heading), h: q.h - s.ship.heading }; this.damage.hook(h.x - Math.cos(h.h) * 3.6, 0, h.y - Math.sin(h.h) * 3.6, h.h, b.speed, dt); }
    this.rain.update(s.env.rain, dt, this.eye.applyMatrix4(this.inv.copy(this.ship.matrixWorld).invert()), -s.ship.wod.cat.head, -s.ship.wod.cat.cross, this.damage.light, (1 - A.day) * this.lights.level);
  }
}
