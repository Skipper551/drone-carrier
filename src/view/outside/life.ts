import * as THREE from 'three';
import { AIR } from '../../sim/data/flight.ts';
import { AIRFRAMES } from '../../sim/data/airframes.ts';
import { CATS, LIFTS, STRIP } from '../../sim/data/layout.ts';
import { DT } from '../../sim/index.ts';
import type { Actor, Drone, SimState } from '../../sim/types.ts';
import { worldToShip } from '../../sim/core/math.ts';
import { clamp, ease, lerp, poseNow, smooth01, worldPoint, type PoseNow, type ShipNow } from '../app/frames.ts';
import type { Frame } from '../contracts.ts';
import { towRobot } from '../models/airframes.ts';
import { Fleet } from '../models/fleet.ts';
import { surfaceMaterial } from '../models/surface.ts';
import { HULL, isAir, LAMPS, vesselGeometry } from '../models/vessels.ts';
import type { Atmos } from './atmos.ts';
import { LandingLight } from './landinglight.ts';
import { Puffs } from './puffs.ts';
import { PLATE, type ShipModel } from './shipmodel.ts';

const SL = Math.hypot(STRIP.to.x - STRIP.from.x, STRIP.to.y - STRIP.from.y), UX = (STRIP.to.x - STRIP.from.x) / SL, UY = (STRIP.to.y - STRIP.from.y) / SL, NW = 4, SEG = 10;
const onStrip = (a: number, o: number): [number, number] => [STRIP.from.x + UX * a - UY * o, STRIP.from.y + UY * a + UX * o];
/** Distance along the strip of each arresting wire, as on the table. */
export const wireAt = (n: number): number => AIR.wires[n - 1] ?? STRIP.touchdown;

/** Airframes, tow robots, wires, shuttles, steam and other traffic: everything that moves, straight from the state. */
export class Life {
  readonly deck = new THREE.Group(); readonly world = new THREE.Group(); readonly puffs = new Puffs(); readonly beam = new LandingLight();
  private aboard = new Fleet(24); private air = new Fleet(24); private bots: THREE.InstancedMesh; private wires: THREE.Mesh; private wirePos: THREE.BufferAttribute; private twang: { n: number; t: number } | null = null; private shuttle = [CATS.C1.from.x, CATS.C2.from.x];
  private traffic = new Map<number, THREE.Mesh>(); private trafficMat = surfaceMaterial({ wear: 0.3, scale: 0.05 }); private seen = -1; private rotor = new Map<number, { a: number; v: number; p: number; r: number }>(); private bank = new Map<number, number>();
  private p: PoseNow = { x: 0, y: 0, z: 0, h: 0 }; private v = new THREE.Vector3(); private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, 'YZX'); private one = new THREE.Vector3(1, 1, 1); private scale = new THREE.Vector3(); private nose = new THREE.Vector3(); private haze = 0; private lit = 0; private trail = [Infinity, Infinity]; private plate = { C1: 0, C2: 0 }; private light = new THREE.Color(); private owed = 0;

  constructor(readonly model: ShipModel) {
    this.aboard.prepare(); this.air.prepare(); this.deck.add(this.aboard.group, this.puffs.mesh); this.world.add(this.air.group, this.beam.points); this.bots = new THREE.InstancedMesh(towRobot(), model.metal, 8); this.bots.castShadow = true; this.bots.frustumCulled = false; this.deck.add(this.bots);
    const g = new THREE.BufferGeometry(), idx: number[] = []; this.wirePos = new THREE.BufferAttribute(new Float32Array(NW * (SEG + 1) * 2 * 3), 3); for (let w = 0; w < NW; w++) for (let i = 0; i < SEG; i++) { const a = (w * (SEG + 1) + i) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } g.setAttribute('position', this.wirePos); g.setIndex(idx);
    this.wires = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x17191a, side: THREE.DoubleSide })); this.wires.frustumCulled = false; this.deck.add(this.wires);
  }

  /** Rotors run up and down, and the surfaces work: hard over when it is slow, close and being thrown about. */
  private moving(d: Drone, dt: number): { spin: number; rev: number; pitch: number; roll: number } {
    let m = this.rotor.get(d.id); if (!m) this.rotor.set(d.id, (m = { a: d.id, v: 0, p: 0, r: 0 })); const f = d.phase, up = d.place.kind === 'air' || f === 'launch' || (f === 'rollout' && d.leg < 2), want = !up ? 0 : f === 'launch' && d.frame === 'ship' ? 1 : f === 'final' ? 0.75 : 0.9; m.v += (want - m.v) * ease(dt, want > m.v ? 0.9 : 2.2); if (m.v < 0.004) m.v = 0; m.a = (m.a + m.v * 31 * dt) % (Math.PI * 2);
    const near = f === 'final' || f === 'bolter' || f === 'waveOff', bank = this.bank.get(d.id) ?? 0, t = d.phaseT + d.id, gust = near ? 1 : 0.25, pitch = f === 'launch' ? (d.leg === 0 ? Math.sin(d.phaseT * 3.2) * 0.42 * clamp(3 - d.phaseT, 0, 1) : 0.3) : f === 'bolter' || f === 'waveOff' ? 0.34 : near ? 0.14 + Math.sin(t * 2.3) * 0.07 + Math.sin(t * 5.1) * 0.04 : 0, roll = f === 'launch' && d.leg === 0 ? Math.sin(d.phaseT * 4.1 + 1) * 0.35 * clamp(3 - d.phaseT, 0, 1) : up ? clamp(-bank * 0.25, -0.2, 0.2) + Math.sin(t * 3.7) * 0.09 * gust : 0;
    m.p += (pitch - m.p) * ease(dt, 0.12); m.r += (roll - m.r) * ease(dt, 0.12); return { spin: m.a, rev: m.v, pitch: m.p, roll: m.r };
  }
  /** Below decks nothing is seen from outside, except what stands in an open lift well. */
  private hidden(d: Drone): boolean { return d.level === 1 && !Object.values(LIFTS).some((L) => Math.abs(d.pose.x - L.x) < L.l / 2 && Math.abs(d.pose.y - L.y) < L.w / 2); }
  private drone(s: Readonly<SimState>, d: Drone, a: number, ship: ShipNow, shipM: THREE.Matrix4, now: number, dt: number): void {
    if (d.place.kind === 'gone') { this.bank.delete(d.id); this.rotor.delete(d.id); return; } const p = poseNow(d.pose, a, this.p), run = d.phase === 'rollout' || d.phase === 'final' || d.phase === 'bolter' || d.phase === 'waveOff', flying = d.place.kind === 'air', near = d.phase === 'launch' || run || d.phase === 'hover';
    const item = { matrix: this.m, fold: smooth01(d.fold), lamps: flying || near ? (Math.sin(now * 5 + d.id) > 0.8 ? 1.6 : 0.8) : 0, hook: run ? 1 : 0, gear: !flying || near ? 1 : 0, stores: Object.values(d.stores).some((n) => n > 0) || d.type === 'subhunter', units: d.units, ...this.moving(d, dt) };
    if (d.frame === 'ship') {
      if (this.hidden(d)) return; const slump = d.place.kind === 'wreck' ? 0.16 : 0; this.e.set(slump, -p.h, slump * 0.5); this.m.compose(this.v.set(p.x, p.z - slump * 2.5, p.y), this.q.setFromEuler(this.e), this.one); this.aboard.add(d.type, item); if (near) { this.nav(d, 1); if (d.phase === 'rollout') this.beam.add(this.nose.set(5.4, 1.2, 0).applyMatrix4(this.m), 0.25 + 0.45 * this.lit); } return;
    }
    const rate = (d.pose.h - d.pose.ph + Math.PI * 3) % (Math.PI * 2) - Math.PI, goal = clamp(Math.atan((d.speed * rate) / DT / 9.81), -1, 1), b0 = this.bank.get(d.id) ?? 0, bank = b0 + (goal - b0) * ease(dt, 0.35); this.bank.set(d.id, bank);
    const climb = d.phase === 'launch' && d.leg === 2 && d.type !== 'lifter' ? Math.max(0.13, Math.atan((d.pose.z - d.pose.pz) / DT / d.speed)) /* Nose up and hanging on its propeller, even while it sinks off the bow. */ : d.speed > 5 && d.type !== 'lifter' ? Math.atan((d.pose.z - d.pose.pz) / DT / d.speed) : -Math.min(0.2, d.speed * 0.003); worldPoint(ship, p.x, p.y, p.z, this.v);
    // The simulation flies to a level deck. Close in, ride with the real one so wheels meet steel.
    const far = Math.hypot(this.v.x, this.v.z), k = near ? 1 - smooth01((far - 90) / 200) : 0; if (k > 0) { const l = Math.cos(Math.PI / 2 - ship.heading), n = Math.sin(Math.PI / 2 - ship.heading), sx = l * this.v.x - n * this.v.z, sz = n * this.v.x + l * this.v.z, y = shipM.elements[1]! * sx + shipM.elements[9]! * sz + ship.heave; this.v.y += y * k; }
    // Far out on final it is drawn up to twice its size, as an eye that is watching for it would see it.
    const big = d.phase === 'final' ? 1 + smooth01((far - 150) / 750) : 1; this.e.set(bank, Math.PI / 2 - p.h, climb + (d.phase === 'final' ? 0.07 : 0)); this.m.compose(this.v, this.q.setFromEuler(this.e), this.scale.setScalar(big)); this.air.add(d.type, item);
    // Lit from the ball until it is down, steady, and shining at the ship.
    if (d.phase === 'final') this.beam.add(this.nose.set(5.4, 1.2, 0).applyMatrix4(this.m), smooth01(d.phaseT / 0.5) * this.clear(far)); this.nav(d, this.clear(far));
  }

  /** Wing and tail lamps, for whatever is moving under its own power, once it is dark or thick. */
  private nav(d: Drone, clear: number): void { const k = this.lit * clear * 0.9; if (k < 0.03) return; const w = AIRFRAMES[d.type].span / 2; this.beam.nav(this.nose.set(-0.6, 0.9, -w).applyMatrix4(this.m), 'port', k); this.beam.nav(this.nose.set(-0.6, 0.9, w).applyMatrix4(this.m), 'starboard', k); this.beam.nav(this.nose.set(-4.6, 1.1, 0).applyMatrix4(this.m), 'tail', k * 0.8); }
  /** Share of the lamp that gets through the haze: a landing light beats fog better than an airframe does. */
  private clear(far: number): number { return Math.exp(-far * this.haze * 0.45); }
  private cables(s: Readonly<SimState>, a: number, dt: number): void {
    const lander = s.drones.find((d) => d.phase === 'rollout' && d.landing && d.landing.wire > 0) ?? null, held = lander && lander.leg >= 1 && lander.leg < 2 ? lander : null; let tail: [number, number] | null = null; if (held) { const p = poseNow(held.pose, a, this.p); tail = [p.x - Math.cos(p.h) * 3.4, p.y - Math.sin(p.h) * 3.4]; this.twang = { n: held.landing!.wire, t: 0 }; } else if (this.twang) { this.twang.t += dt; if (this.twang.t > 2.2) this.twang = null; }
    const P = this.wirePos, r = 0.035; for (let w = 0; w < NW; w++) for (let i = 0; i <= SEG; i++) {
      const o = (i / SEG - 0.5) * (STRIP.width + 2), at = wireAt(w + 1); let [x, y] = onStrip(at, o), lift = 0.09; if (tail && held!.landing!.wire === w + 1) { const t = i / SEG, [ax, ay] = onStrip(at, -STRIP.width / 2 - 1), [bx, by] = onStrip(at, STRIP.width / 2 + 1); if (t < 0.5) { x = lerp(ax, tail[0], t * 2); y = lerp(ay, tail[1], t * 2); } else { x = lerp(tail[0], bx, t * 2 - 1); y = lerp(tail[1], by, t * 2 - 1); } lift = 0.09 + 0.25 * (1 - Math.abs(t - 0.5) * 2); }
      else if (this.twang && this.twang.n === w + 1) { const q = Math.exp(-this.twang.t * 2.4) * Math.cos(this.twang.t * 34) * Math.sin((i / SEG) * Math.PI) * 1.6; x += UX * q; y += UY * q; lift += Math.abs(q) * 0.12; }
      const k = (w * (SEG + 1) + i) * 2; P.setXYZ(k, x - UX * r, lift, y - UY * r); P.setXYZ(k + 1, x + UX * r, lift + 0.03, y + UY * r);
    } P.needsUpdate = true;
  }
  private smoke(s: Readonly<SimState>, dt: number): void {
    if (this.seen < 0 || this.seen > s.eventSeq) this.seen = s.eventSeq; const P = this.puffs, R = Math.random;
    for (const e of s.events) if (e.n > this.seen) { this.seen = e.n; if (e.kind !== 'touch') continue;
      // A bolter touches too, but by then the simulation has it in world axes again.
      const at = e.frame === 'ship' ? e : worldToShip(e.x, e.y, s.ship.x, s.ship.y, s.ship.heading); for (let i = 0; i < 16; i++) P.add(at.x - 0.8 + i * 0.45, 0.2, at.y + (i % 2 ? 1 : -1) * 1.1, 9 + R() * 6, 0.7 + R() * 0.7, (R() - 0.5) * 2, 0.8 + R() * 0.9, 0.25, 1.5 + R(), 0.7, 0.42 * Math.min(1.5, e.mag || 1)); }
    // The stroke is electric, so no wall of steam: a thin veil torn out of the damp slot, close behind the shuttle.
    for (const [i, id] of (['C1', 'C2'] as const).entries()) { const x = this.shuttle[i]!, was = this.trail[i]!; this.trail[i] = x; if (s.deck.cats.find((c) => c.id === id)?.phase !== 'firing' || x <= was) continue; const n = Math.min(24, Math.ceil((x - was) / 0.45)); for (let q = 0; q < n; q++) P.add(was + ((x - was) * (q + R())) / n, 0.15, CATS[id].from.y + (R() - 0.5) * 0.4, 5 + R() * 9, 0.5 + R() * 0.9, (R() - 0.5) * 1.2, 0.9 + R() * 1.3, 0.35, 1.5 + R() * 1.4, 1.3, 0.24); }
    // Thin steam from the catapult slots, thick while one is under tension.
    this.owed += dt; if (this.owed < 0.09) return; this.owed = 0; for (const c of s.deck.cats) { const k = CATS[c.id], hot = c.phase !== 'idle'; if (R() < (hot ? 0.95 : 0.16)) P.add(k.from.x + R() * (hot ? 14 : 48), 0.15, k.from.y + (R() - 0.5) * 0.3, 0, 0.5 + R() * 0.5, 0, 1.4 + R(), 0.2, hot ? 1.5 : 0.9, 1.1, hot ? 0.3 : 0.14); }
  }
  private others(s: Readonly<SimState>, a: number, ship: ShipNow, now: number): void {
    this.wakes.length = 0; const live = new Set<number>(); for (const o of s.actors as Actor[]) { if (o.dead && o.kind !== 'wreck') continue; live.add(o.id); let m = this.traffic.get(o.id); if (!m) { m = new THREE.Mesh(vesselGeometry(o.kind), this.trafficMat); m.rotation.order = 'YZX'; m.name = o.kind; this.traffic.set(o.id, m); this.world.add(m); } const p = poseNow(o.pose, a, this.p), up = isAir(o.kind) ? p.z : o.kind === 'submarine' && p.z < -5 ? -60 : Math.sin(now * 0.55 + o.id) * s.env.seaState * 0.22; worldPoint(ship, p.x, p.y, up, m.position); m.rotation.set(Math.sin(now * 0.43 + o.id) * 0.012 * s.env.seaState, Math.PI / 2 - p.h, Math.sin(now * 0.6 + o.id * 2) * 0.007 * s.env.seaState); const H = HULL[o.kind]; if (H && o.speed > 0.8 && !o.dead) this.wakes.push({ x: m.position.x, z: m.position.z, h: Math.PI / 2 - p.h, l: H[0], b: H[1], v: o.speed }); if (!o.dead) this.shipLamps(o, m, now); }
    for (const [id, m] of this.traffic) if (!live.has(id)) { this.world.remove(m); this.traffic.delete(id); }
    this.wakes.sort((x, y) => x.x * x.x + x.z * x.z - y.x * y.x - y.z * y.z); this.trafficMat.u.uGlow.value = this.model.metal.u.uGlow.value = this.lit;
  }
  /** The nearest ships under way, for the sea: place, course, half length, half beam, speed. */
  readonly wakes: { x: number; z: number; h: number; l: number; b: number; v: number }[] = [];
  /** Running lights with their proper arcs, so at night a red lamp left of a green one means she is coming at you. Those who mean harm show none. */
  private shipLamps(o: Actor, m: THREE.Mesh, now: number): void {
    const far = m.position.length(), k = this.lit * this.clear(far) * 1.1; if (k < 0.03) return; m.updateMatrixWorld(); const put = (x: number, y: number, z: number, which: 'port' | 'starboard' | 'white', p = k): void => this.beam.nav(this.nose.set(x, y, z).applyMatrix4(m.matrixWorld), which, p);
    if (o.kind === 'survivors') { if ((now * 0.9) % 1 < 0.14) put(0, 1.8, 0, 'white', k * 1.4); return; } if (o.side === 'hostile') return; const L = LAMPS[o.kind]; if (!L) { if (o.kind === 'airliner') { put(0, 0, -26, 'port'); put(0, 0, 26, 'starboard'); if (now % 1.2 < 0.1) put(-28, 3, 0, 'white', k * 1.5); } return; }
    // Bearing of our own ship from her bow, positive to starboard.
    const to = this.nose.copy(m.position).negate().applyQuaternion(this.q.copy(m.quaternion).invert()), a = Math.atan2(to.z, to.x), ARC = (112.5 * Math.PI) / 180, [sx, sy, sz] = L.side; if (Math.abs(a) < ARC) for (const [x, y] of L.mast) put(x, y, 0, 'white'); else put(L.stern[0], L.stern[1], 0, 'white', k * 0.8); if (a > -0.02 && a < ARC) put(sx, sy, sz, 'starboard'); if (a < 0.02 && a > -ARC) put(sx, sy, -sz, 'port');
  }

  update(f: Frame, a: number, ship: ShipNow, shipM: THREE.Matrix4, A: Atmos, lit = 0): void {
    this.lit = lit;
    const s = f.game.state, dt = f.game.paused ? 0 : f.dt, wet = Math.min(1, s.env.rain * 1.6); this.haze = A.fogDensity; this.aboard.begin(); this.air.begin(); this.beam.begin(Math.min(1, s.env.fog * 1.25 + s.env.rain * 0.35)); for (const d of s.drones) this.drone(s, d, a, ship, shipM, s.time, dt); this.aboard.end(wet); this.air.end(0); this.others(s, a, ship, s.time); this.beam.end();
    let n = 0; for (const b of s.deck.bots) { if (b.level !== 0) continue; const p = poseNow(b.pose, a, this.p); this.m.compose(this.v.set(p.x, 0, p.y), this.q.setFromEuler(this.e.set(0, -p.h, 0)), this.one); this.bots.setMatrixAt(n++, this.m); } this.bots.count = n; this.bots.instanceMatrix.needsUpdate = true;
    s.deck.cats.forEach((c, i) => { const k = CATS[c.id], d = s.drones.find((x) => x.phase === 'launch' && x.frame === 'ship' && Math.abs(x.pose.y - k.from.y) < 1 && x.leg === 1); if (d) this.shuttle[i] = Math.min(k.to.x, poseNow(d.pose, a, this.p).x + 2.6); else if (c.phase !== 'firing') this.shuttle[i] = Math.max(k.from.x + 2.6, this.shuttle[i]! - 11 * dt); this.model.shuttles.setMatrixAt(i, this.m.makeTranslation(this.shuttle[i]!, 0, k.from.y)); }); this.model.shuttles.instanceMatrix.needsUpdate = true;
    // The blast plate stands up as the shuttle takes the strain, unless something is parked or towed over it.
    for (const c of s.deck.cats) { const id = c.id as 'C1' | 'C2', want = c.phase === 'tension' || c.phase === 'firing', x = PLATE.x(id) - PLATE.l / 2, y = CATS[id].from.y, over = want && s.drones.some((d) => d.frame === 'ship' && d.level === 0 && d.place.kind !== 'gone' && Math.abs(d.pose.x - x) < 7.2 && Math.abs(d.pose.y - y) < 8), to = want && !over ? 0.92 : 0; this.plate[id] += clamp(to - this.plate[id], -dt * 0.75, dt * 1.1); this.model.plates[id].rotation.z = -this.plate[id]; }
    this.cables(s, a, dt); this.smoke(s, dt); const sun = A.sunPower * 0.12; this.light.copy(A.horizon).multiplyScalar(1.25); this.light.r += A.sunColor.r * sun; this.light.g += A.sunColor.g * sun; this.light.b += A.sunColor.b * sun;
    this.puffs.update(dt, -s.ship.wod.cat.head, -s.ship.wod.cat.cross, this.light);
  }
}
