import type { SimState } from '../../sim/index.ts';
import { worldToShip } from '../../sim/core/math.ts';
import { AIRFRAMES } from '../../sim/data/airframes.ts';
import { CATS, DECK, LIFTS } from '../../sim/data/layout.ts';
import type { Drone, LiftId } from '../../sim/types.ts';
import { clamp, poseNow, type ShipNow } from './frames.ts';

const DEG = Math.PI / 180, H = DECK.height;
/** What the camera is watching. `drone` was picked by the player, everything else is what matters now. */
export type Subject = { kind: 'drone' | 'flight' | 'tow'; id: number } | { kind: 'lift'; id: LiftId } | { kind: 'fire'; id: string } | { kind: 'ship'; id: 0 };
/** A place to stand and a thing to look at. Ship axes that turn with her but do not roll: x to the bow, y up from the sea, z to starboard. */
export interface Shot { eye: [number, number, number]; at: [number, number, number]; /** Field of view, degrees. */ fov: number; label: string }
export const subjectKey = (s: Subject): string => s.kind + s.id;

const p = { x: 0, y: 0, z: 0, h: 0 };
export function whereIs(d: Drone, ship: ShipNow, a: number): [number, number, number] { poseNow(d.pose, a, p); if (d.frame === 'ship') return [p.x, H + p.z + 1.3, p.y]; const q = worldToShip(p.x, p.y, ship.x, ship.y, ship.heading); return [q.x, p.z + 0.6, q.y]; }

const RANK: Record<string, number> = { rollout: 9, bolter: 8, final: 7, launch: 6, hover: 6, waveOff: 5 };
/** Everything worth watching, best first. The ship herself is always last on the list. */
export function matters(s: Readonly<SimState>): { subject: Subject; rank: number }[] {
  const out: { subject: Subject; rank: number }[] = [];
  for (const d of s.drones) { if (d.place.kind === 'gone') continue; let r = RANK[d.phase] ?? 0; if (d.phase === 'launch' && d.phaseT > 9) r = 0; if (d.phase === 'hover' && d.type !== 'lifter' && d.frame === 'world') r = 4; if (!r && d.place.kind === 'strip') r = 7.5; if (r) out.push({ subject: { kind: 'flight', id: d.id }, rank: r }); }
  for (const c of s.comps) if (c.fire > 0.05 && c.id.startsWith('FD')) out.push({ subject: { kind: 'fire', id: c.id }, rank: 4 + c.fire });
  for (const l of s.deck.lifts) if (Math.abs(l.pos - l.ppos) > 1e-6) out.push({ subject: { kind: 'lift', id: l.id }, rank: 3 });
  for (const d of s.drones) if (d.level === 0 && d.place.kind === 'tow') out.push({ subject: { kind: 'tow', id: d.id }, rank: 2 });
  out.sort((a, b) => b.rank - a.rank); out.push({ subject: { kind: 'ship', id: 0 }, rank: 0 }); return out;
}

/** Lens that shows something of this size at this distance with room around it. */
const lens = (size: number, far: number, lo: number, hi: number): number => clamp((2 * Math.atan((size * 2.1) / Math.max(1, far))) / DEG, lo, hi);
const dist = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
/** From the masthead, for anything in the air away from the deck: clear of the island on every side. */
const LOOKOUT: [number, number, number] = [14, 50, 6];

/** Where to stand for this subject. Always over the port side or high up: nothing flies, rolls or is built there. */
export function shotOf(s: Readonly<SimState>, sub: Subject, ship: ShipNow, a: number, t: number): Shot {
  if (sub.kind === 'lift') { const L = LIFTS[sub.id], l = s.deck.lifts.find((x) => x.id === sub.id)!, up = l.pos < l.ppos; return { eye: [L.x + 17, H + 13, -30], at: [L.x, H + 0.5 - l.pos * 3, L.y], fov: L.big ? 31 : 27, label: `${L.name} ${Math.abs(l.pos - l.ppos) < 1e-6 ? (l.pos > 0.5 ? 'at the hangar' : 'at the deck') : up ? 'coming up' : 'going down'}` }; }
  if (sub.kind === 'fire') { const c = s.comps.find((x) => x.id === sub.id)!; return { eye: [clamp(c.seat.x + 34, -100, 100), H + 15, -50], at: [c.seat.x, H + 5, c.seat.y], fov: 40, label: c.fire > 0.03 ? 'Fire on deck' : 'Fire is out' }; }
  const d = sub.kind === 'ship' ? undefined : s.drones.find((x) => x.id === sub.id);
  if (!d || d.place.kind === 'gone') { const w = -52 * DEG + Math.sin(t * 0.018) * 26 * DEG; return { eye: [10 + Math.cos(w) * 215, 34, Math.sin(w) * 175], at: [20, 14, 0], fov: 44, label: 'Halcyon' }; }
  const at = whereIs(d, ship, a), size = AIRFRAMES[d.type].span * 0.5 + 5, T = d.tail, tell = (eye: [number, number, number], fov: number, label: string): Shot => ({ eye, at, fov, label });
  if (d.level === 1 && !Object.values(LIFTS).some((L) => Math.abs(at[0] - L.x) < L.l / 2 && Math.abs(at[2] - L.y) < L.w / 2)) { const q = shotOf(s, { kind: 'ship', id: 0 }, ship, a, t); return { ...q, label: `${T} is in the hangar` }; }
  const landing: [number, number, number] = [-26, H + 6.5, -45];
  switch (d.phase) {
    case 'final': return tell(landing, lens(size, dist(landing, at), 15, 46), `${T} on final`);
    case 'rollout': return tell(landing, 42, `${T} in the wire`);
    case 'bolter': return tell(landing, 48, `${T} missed the wires, going round`);
    case 'waveOff': return tell(landing, lens(size, dist(landing, at), 18, 48), `${T} waved off`);
    case 'launch': { const c = Object.entries(CATS).find(([, k]) => Math.abs(k.from.y - at[2]) < 4) ?? null, x = c ? c[1].from.x : clamp(at[0], 0, 70), eye: [number, number, number] = d.type === 'lifter' ? [36, H + 11, -40] : [x - 15, H + 7.5, -38]; return tell(eye, lens(size, dist(eye, at), 16, 44), d.frame === 'ship' ? `${T} on ${c ? (c[0] === 'C1' ? 'catapult 1' : 'catapult 2') : 'the pad'}` : `${T} away`); }
    case 'hover': if (Math.hypot(at[0] - 64, at[2] - 5) < 90) { const eye: [number, number, number] = [34, H + 12, -42]; return tell(eye, lens(size + 3, dist(eye, at), 18, 46), `${T} over the pad`); } break;
    default:
  }
  if (d.frame === 'ship') { const tow = d.place.kind === 'tow', on = d.place.kind === 'strip', eye: [number, number, number] = tow || on ? [clamp(at[0] - 20, -96, 84), H + 12, -38] : [clamp(at[0] + 13, -104, 104), H + 9, at[2] - 19]; return tell(eye, tow || on ? lens(size, dist(eye, at), 16, 44) : 38, tow ? `${T} under tow` : on ? `${T} on the strip` : `${T}${d.place.kind === 'spot' ? ', ' + d.place.spot : ''}`); }
  // Nobody aboard knows where a drone without a link is, so the camera must not know either.
  if (d.link === 'lost') { const q = shotOf(s, { kind: 'ship', id: 0 }, ship, a, t); return { ...q, label: `${T}: no link` }; }
  const far = dist(LOOKOUT, at); return tell(LOOKOUT, lens(size, far, 5, 46), `${T}, ${far < 950 ? Math.round(far / 50) * 50 + ' m' : (far / 1000).toFixed(1) + ' km'} away`);
}

/** Critically damped: no overshoot, no jerk at the start, and a speed limit. Returns [x, v]. */
function damp(x: number, v: number, to: number, time: number, dt: number, max = Infinity): [number, number] {
  const w = 2 / time, q = w * dt, e = 1 / (1 + q + 0.48 * q * q + 0.235 * q * q * q), lim = max * time, d = clamp(x - to, -lim, lim), goal = x - d, tmp = (v + w * d) * dt; return [goal + (d + tmp) * e, (v - w * tmp) * e];
}
const wrap = (a: number): number => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;
/** The fastest the picture may turn, radians a second. Faster than this and people feel it. */
export const MAX_TURN = 0.75;

/**
 * The camera that leaves the window and goes to stand where the action is best seen. One unbroken
 * movement from place to place, level horizon, never a cut.
 */
export class Follow {
  /** Null: the player is on board, looking through his own eyes. */
  subject: Subject | null = null; auto = true; label = '';
  readonly pos = { x: 0, y: 0, z: 0 }; yaw = 0; pitch = 0; fov = 50; reduced = false;
  /** The place it is heading for, itself eased, so that setting off is as soft as arriving. */
  private goal = { x: 0, y: 0, z: 0 }; private vel = { x: 0, y: 0, z: 0 }; private vy = 0; private vp = 0; private vf = 0; private held = 0; private gone = 0; private passed = new Map<string, number>(); private t = 0;
  /** Look round by hand, radians, on top of the shot. */
  nudge = { yaw: 0, pitch: 0 };

  get active(): boolean { return this.subject !== null; }
  /** Leave from where the eye is now. */
  start(from: { x: number; y: number; z: number; yaw: number; pitch: number; fov: number }, subject: Subject | null, s: Readonly<SimState>): void {
    if (!this.active) { Object.assign(this.pos, { x: from.x, y: from.y, z: from.z }); Object.assign(this.goal, this.pos); this.vel.x = this.vel.y = this.vel.z = this.vy = this.vp = this.vf = 0; this.yaw = from.yaw; this.pitch = from.pitch; this.fov = from.fov; this.passed.clear(); }
    this.auto = subject === null; this.turnTo(subject ?? matters(s)[0]!.subject);
  }
  private turnTo(s: Subject): void { this.subject = s; this.held = 0; this.gone = 0; this.nudge.yaw = this.nudge.pitch = 0; }
  /** On to the next thing that matters. */
  next(s: Readonly<SimState>): void { const list = matters(s); if (this.subject && this.auto) this.passed.set(subjectKey(this.subject), this.t); if (!this.auto) { this.auto = true; this.passed.clear(); } const fresh = list.find((m) => !this.passed.has(subjectKey(m.subject))); if (!fresh) this.passed.clear(); this.turnTo((fresh ?? list[0]!).subject); }
  stop(): void { this.subject = null; }
  get pose(): { x: number; y: number; z: number; yaw: number; pitch: number; fov: number } { return { ...this.pos, yaw: this.yaw, pitch: this.pitch, fov: this.fov }; }

  update(s: Readonly<SimState>, ship: ShipNow, a: number, dt: number): void {
    if (!this.subject) return; this.t += dt; this.held += dt; for (const [k, t] of this.passed) if (this.t - t > 40) this.passed.delete(k);
    if (this.auto) {
      // Stay until it is over and a little longer. Only something clearly more urgent takes the camera away.
      const list = matters(s).filter((m) => !this.passed.has(subjectKey(m.subject))), key = subjectKey(this.subject), mine = list.find((m) => subjectKey(m.subject) === key), best = list[0]; this.gone = mine && (mine.rank > 0 || this.subject.kind === 'ship') ? 0 : this.gone + dt;
      if (best && subjectKey(best.subject) !== key && ((this.gone > 3 && this.held > 4) || (mine && best.rank >= mine.rank + 1.5 && this.held > (mine.rank === 0 ? 1 : 5)))) this.turnTo(best.subject);
    }
    const shot = shotOf(s, this.subject, ship, a, this.reduced ? 0 : this.t); this.label = shot.label; const P = this.pos, V = this.vel, G = this.goal, k = this.reduced ? 1 : 1 - Math.exp(-dt / 0.75); G.x += (shot.eye[0] - G.x) * k; G.y += (shot.eye[1] - G.y) * k; G.z += (shot.eye[2] - G.z) * k; const far = Math.hypot(G.x - P.x, G.y - P.y, G.z - P.z), T = this.reduced ? 0.02 : 0.85 + Math.min(1.6, far / 90);
    [P.x, V.x] = damp(P.x, V.x, G.x, T, dt); [P.y, V.y] = damp(P.y, V.y, G.y, T, dt); [P.z, V.z] = damp(P.z, V.z, G.z, T, dt);
    const dx = shot.at[0] - P.x, dy = shot.at[1] - P.y, dz = shot.at[2] - P.z, flat = Math.max(0.5, Math.hypot(dx, dz)), yaw = Math.atan2(dx, -dz) + this.nudge.yaw, pitch = clamp(Math.atan2(dy, flat) + this.nudge.pitch, -1.2, 0.9), R = this.reduced ? 0.02 : 0.42, max = this.reduced ? Infinity : MAX_TURN;
    [this.yaw, this.vy] = damp(this.yaw, this.vy, this.yaw + wrap(yaw - this.yaw), R, dt, max); [this.pitch, this.vp] = damp(this.pitch, this.vp, pitch, R * 1.2, dt, max * 0.6); [this.fov, this.vf] = damp(this.fov, this.vf, shot.fov, this.reduced ? 0.02 : 1.1, dt);
  }
}
