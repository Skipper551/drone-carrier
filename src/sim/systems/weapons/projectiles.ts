/**
 * Guided projectiles: every shot is a thing in the world with its own place, speed and turn limit.
 * It flies towards where its target will be, only sees what is inside its seeker cone, and goes off
 * when it passes close enough. Geometry decides whether it gets there, one seeded roll whether that
 * hurts. All weapons, ours and theirs, use this.
 */
import { bump, emit, report } from '../../core/log.ts';
import { atan2, clamp, cos, hypot, shipToWorld, sin, TAU, wrapTau } from '../../core/math.ts';
import { roll } from '../../core/rng.ts';
import { airborne, DT, findDrone, keepPrev, pose } from '../../core/state.ts';
import { ACTORS } from '../../data/actors.ts';
import { DECK, HANGAR, ISLAND, LIFTS, SPOTS, STRIP, CATS } from '../../data/layout.ts';
import { FLYOUT, ROUNDS, type Round } from '../../data/projectiles.ts';
import type { MountId, OrderSource, Projectile, Ref, SimState } from '../../types.ts';
import { strikeShip } from '../damage/api.ts';
import { lose } from '../flight/losses.ts';
import { hurtActor } from '../hostiles/api.ts';
import { truthOf } from '../sensors/api.ts';

export type Aim = { kind: 'contact' | 'actor' | 'drone' | 'projectile' | 'ship'; id: number } | { kind: 'place'; x: number; y: number; z: number };
export interface Shot {
  /** Row in data/projectiles.ts. */
  round: string; side: 'own' | 'hostile';
  /** World frame. */
  from: { x: number; y: number; z: number };
  target: Aim;
  /** Direction it leaves in, compass. Left out: straight at the target. `up` is the climb angle. */
  heading?: number; up?: number;
  shooter: Ref | null; mount?: MountId | null;
  /** Rounds fired together share a salvo id, `index` gives each its own path. */
  salvo?: number; index?: number;
}

const pt = (x: number, y: number, level: 0 | 1): { x: number; y: number; level: 0 | 1 } => ({ x, y, level });
/** Places on the ship worth hitting. All from the layout, never as numbers. */
const WEAK = [
  pt((ISLAND.x0 + ISLAND.x1) / 2, (ISLAND.y0 + ISLAND.y1) / 2, 0), pt(LIFTS.L1.x, LIFTS.L1.y, 0), pt(LIFTS.L2.x, LIFTS.L2.y, 0),
  pt((STRIP.from.x + STRIP.to.x) / 2, (STRIP.from.y + STRIP.to.y) / 2, 0), pt(CATS.C1.from.x, CATS.C1.from.y, 0),
  ...SPOTS.filter((p) => p.id === 'A2' || p.id === 'A4').map((p) => pt(p.x, p.y, 0)),
  pt(HANGAR.x0 * 0.4, DECK.y0 + 1, 1), pt(HANGAR.x1 * 0.5, DECK.y1 - 1, 1),
];
/** Pick one with a roll 0..1. */
export function weakPoint(r: number): { x: number; y: number; level: 0 | 1 } { return { ...WEAK[Math.min(WEAK.length - 1, Math.floor(r * WEAK.length))]! }; }
const HIT_Z = { 0: DECK.height + 1, 1: DECK.height * 0.55 } as const;

interface Mark { x: number; y: number; z: number; vx: number; vy: number; vz: number }
/** Where a projectile's target really is, and how it moves. Null when there is none any more. */
export function targetOf(s: SimState, p: Projectile): Mark | null {
  if (p.targetKind === 'actor') { const a = s.actors.find((x) => x.id === p.target); return a && !a.dead ? { ...at(a.pose), vx: (a.pose.x - a.pose.px) / DT, vy: (a.pose.y - a.pose.py) / DT, vz: (a.pose.z - a.pose.pz) / DT } : null; }
  if (p.targetKind === 'drone') { const d = findDrone(s, p.target!); return d && airborne(d) ? { ...at(d.pose), vx: (d.pose.x - d.pose.px) / DT, vy: (d.pose.y - d.pose.py) / DT, vz: 0 } : null; }
  if (p.targetKind === 'projectile') { const q = s.projectiles.find((x) => x.id === p.target); return q ? { ...at(q.pose), vx: q.vx, vy: q.vy, vz: q.vz } : null; }
  if (p.targetKind !== 'ship') return null;
  const S = s.ship, R = ROUNDS[p.round]!, w = weakPoint(roll(p.seed, 'combat', p.id, 5)), g = shipToWorld(w.x, w.y, S.x, S.y, S.heading);
  return { x: g.x, y: g.y, z: R.kind === 'torpedo' ? -6 : HIT_Z[w.level], vx: (S.x - S.px) / DT, vy: (S.y - S.py) / DT, vz: 0 };
}
const at = (p: { x: number; y: number; z: number }): { x: number; y: number; z: number } => ({ x: p.x, y: p.y, z: p.z });

/** Fire one round. Null only when the sky is full. Ammunition, arcs and permission are the shooter's business. */
export function launch(s: SimState, w: Shot): Projectile | null {
  if (s.projectiles.length >= FLYOUT.most) return null;
  const R = ROUNDS[w.round]!, id = s.nextId++, t = w.target; let kind: Projectile['targetKind'] = 'none', target: number | null = null, aim = { x: w.from.x, y: w.from.y, z: w.from.z };
  if (t.kind === 'place') aim = at(t);
  else if (t.kind === 'contact') {
    // Fired at the picture, it chases whatever is really there. At a false echo that is nothing.
    const c = s.contacts.find((x) => x.id === t.id), real = truthOf(s, t.id); if (c) aim = at(c); if (real && real.kind !== 'none') { kind = real.kind; target = real.id; }
  } else { kind = t.kind; target = t.id; }
  const p: Projectile = {
    id, kind: R.kind, side: w.side, pose: pose(w.from.x, w.from.y, w.from.z), vx: 0, vy: 0, vz: 0, target, targetKind: kind, salvo: w.salvo ?? 0, seed: Math.floor(roll(s.seed, 'combat', id, 0) * 2147483647),
    age: 0, life: R.life, damage: R.damage, mount: w.mount ?? null, shooter: w.shooter, round: R.id, lock: false, aim, contact: t.kind === 'contact' ? t.id : 0,
  };
  const m = targetOf(s, p); if (m && t.kind !== 'contact') p.aim = at(m);
  const lead = m && R.turn === 0 ? hypot(m.x - p.pose.x, m.y - p.pose.y) / R.speed : 0, a = m && R.turn === 0 ? { x: m.x + m.vx * lead, y: m.y + m.vy * lead, z: m.z } : p.aim;
  const dx = a.x - p.pose.x, dy = a.y - p.pose.y, h = w.heading ?? atan2(dx, dy), e = w.up ?? (R.turn === 0 ? atan2(a.z - p.pose.z, hypot(dx, dy)) : 0.05), v = R.start;
  p.vx = sin(h) * cos(e) * v; p.vy = cos(h) * cos(e) * v; p.vz = sin(e) * v; p.pose.h = p.pose.ph = wrapTau(h);
  s.projectiles.push(p); bump(s, `fired.${w.side}.${R.id}`); return p;
}

/** Move every projectile one step. */
export function stepProjectiles(s: SimState): void {
  if (!s.projectiles.length) return; let gone = false;
  for (const p of s.projectiles) if (p.life > 0 && !fly(s, p)) { p.life = 0; gone = true; }
  if (gone || s.projectiles.some((p) => p.life <= 0)) s.projectiles = s.projectiles.filter((p) => p.life > 0);
}

/** False when it has gone off or run out. */
function fly(s: SimState, p: Projectile): boolean {
  const R = ROUNDS[p.round]!, q = p.pose; keepPrev(q); p.age += DT; if (p.age > p.life) return false;
  const m = targetOf(s, p); p.lock = !!m && R.sees > 0 && inCone(p, R, m);
  // Until the seeker sees it, the shot is steered at the picture, which may be wrong.
  if (p.lock) p.aim = at(m!); else if (p.contact) { const c = s.contacts.find((x) => x.id === p.contact); if (c) p.aim = { x: c.x, y: c.y, z: c.z }; }
  advance(p, R, p.lock ? m : null);
  if (R.kind !== 'torpedo' && q.z <= 0) { emit(s, 'hit', null, { x: q.x, y: q.y, frame: 'world', mag: 0.2 }); return false; }
  if (m && near(p, m) < R.fuse) { goesOff(s, p, R); return false; }
  return true;
}

/** One step of flight: speed up, turn as far as it can, move. */
function advance(p: Projectile, R: Round, m: Mark | null): void {
  const q = p.pose, w = hypot(p.vx, p.vy, p.vz), v = w < R.speed ? Math.min(R.speed, w + R.accel * DT) : w;
  if (R.turn > 0 && p.age > R.arm) steer(p, R, m, v); else { const k = v / (w || 1); p.vx *= k; p.vy *= k; p.vz *= k; }
  q.x += p.vx * DT; q.y += p.vy * DT; q.z += p.vz * DT; q.h = wrapTau(atan2(p.vx, p.vy));
}

/** Closest approach during this step, both of them moving. */
function near(p: Projectile, m: Mark): number {
  const q = p.pose, rx = q.px - (m.x - m.vx * DT), ry = q.py - (m.y - m.vy * DT), rz = q.pz - (m.z - m.vz * DT), ex = q.x - m.x - rx, ey = q.y - m.y - ry, ez = q.z - m.z - rz, l2 = ex * ex + ey * ey + ez * ez;
  const t = l2 > 0 ? clamp(-(rx * ex + ry * ey + rz * ez) / l2, 0, 1) : 0; return hypot(rx + ex * t, ry + ey * t, rz + ez * t);
}
function inCone(p: Projectile, R: Round, m: Mark): boolean {
  const dx = m.x - p.pose.x, dy = m.y - p.pose.y, dz = m.z - p.pose.z, d = hypot(dx, dy, dz), v = hypot(p.vx, p.vy, p.vz); if (d > R.sees) return false;
  return (dx * p.vx + dy * p.vy + dz * p.vz) / Math.max(1e-6, d * v) > cos(R.cone);
}

/** Turn towards the meeting point, no faster than it can. */
function steer(p: Projectile, R: Round, m: Mark | null, v: number): void {
  const q = p.pose, far = hypot(p.aim.x - q.x, p.aim.y - q.y), t = m ? clamp(far / v, 0, 12) : 0; let x = p.aim.x + (m ? m.vx * t : 0), y = p.aim.y + (m ? m.vy * t : 0), z = p.aim.z + (m ? m.vz * t : 0);
  if (R.skim !== null && far > FLYOUT.dive) z = R.skim;
  if (R.skim !== null || R.kind === 'torpedo') z = q.z + clamp(z - q.z, -far * 0.25, far * 0.25);
  let dx = x - q.x, dy = y - q.y, dz = z - q.z;
  if (R.weave > 0 && far > FLYOUT.settle) {
    // Each one swings about on its own path, sideways and up, and straightens for the last stretch.
    const a = TAU * (p.age / FLYOUT.weavePeriod + roll(p.seed, 'combat', p.id, 7)), k = R.weave * (0.5 + roll(p.seed, 'combat', p.id, 8)), sw = sin(a) * k, d = hypot(dx, dy); const c0 = cos(sw), s0 = sin(sw), nx = dx * c0 - dy * s0; dy = dx * s0 + dy * c0; dx = nx; dz += d * 0.35 * k * (1 + cos(a * 0.7)); 
  }
  const l = hypot(dx, dy, dz) || 1, w = hypot(p.vx, p.vy, p.vz) || 1; dx /= l; dy /= l; dz /= l; const ux = p.vx / w, uy = p.vy / w, uz = p.vz / w, dot = clamp(ux * dx + uy * dy + uz * dz, -1, 1);
  const most = R.turn * DT, cosMost = cos(most); let nx = dx, ny = dy, nz = dz;
  if (dot < cosMost) {
    // Part of the way: rotate within the plane of both directions.
    let ox = dx - ux * dot, oy = dy - uy * dot, oz = dz - uz * dot; const ol = hypot(ox, oy, oz);
    if (ol < 1e-6) { ox = uy; oy = -ux; oz = 0; } else { ox /= ol; oy /= ol; oz /= ol; }
    const sm = sin(most); nx = ux * cosMost + ox * sm; ny = uy * cosMost + oy * sm; nz = uz * cosMost + oz * sm;
  }
  p.vx = nx * v; p.vy = ny * v; p.vz = nz * v;
}

/** Close enough. One roll says whether it hurts. Hit or miss, the round is spent. */
function goesOff(s: SimState, p: Projectile, R: Round): void {
  const q = p.pose, evading = p.targetKind === 'actor' && dodging(s, p.target!), luck = roll(p.seed, 'combat', p.id, 9) < R.hit * (evading ? R.agile : 1);
  if (!luck) { bump(s, `missed.${p.side}.${R.id}`); return; }
  const here = { x: q.x, y: q.y, z: q.z, frame: 'world' as const };
  switch (p.targetKind) {
    case 'actor': emit(s, 'explosion', null, { ...here, mag: Math.min(2, R.damage / 4 + 0.4) }); hurtActor(s, p.target!, p.damage, { by: p.side === 'own' ? p.shooter : null, source: causeOf(s, p) }); break;
    case 'drone': hurtDrone(s, p, R); break;
    case 'projectile': { const x = s.projectiles.find((z) => z.id === p.target); if (x) x.life = 0; emit(s, 'intercept', null, { ...here, mag: 0.6 }); bump(s, `stopped.${x?.round ?? 'round'}`); break; }
    case 'ship': { const w = weakPoint(roll(p.seed, 'combat', p.id, 5)); emit(s, 'explosion', null, { ...here, mag: R.energy }); strikeShip(s, { x: w.x, y: w.y, level: R.kind === 'torpedo' ? 2 : w.level, energy: R.energy, kind: R.strike, because: wordAbout(s, p) }); break; }
    default: break;
  }
}
const dodging = (s: SimState, id: number): boolean => { const a = s.actors.find((x) => x.id === id); return !!a && ACTORS[a.kind].domain === 'air' && s.time < (a.stores.fleeUntil ?? 0); };
const causeOf = (s: SimState, p: Projectile): OrderSource | null => (p.shooter?.kind === 'drone' ? findDrone(s, Number(p.shooter.id))?.cause ?? null : null);
function wordAbout(s: SimState, p: Projectile): number | null {
  for (let i = s.reports.length - 1; i >= 0; i--) { const r = s.reports[i]!, c = r.ref?.kind === 'contact' ? s.contactTruth[Number(r.ref.id)] : null; if (c?.id === p.id || (p.shooter && r.ref?.kind === p.shooter.kind && r.ref.id === p.shooter.id)) return r.id; }
  return null;
}
/** One of ours in the air is hit, by them or by us. */
export function hurtDrone(s: SimState, p: Projectile, R: Round): void {
  const d = findDrone(s, p.target!); if (!d || !airborne(d)) return; const ours = p.side === 'own';
  d.hull = Math.max(0, d.hull - R.damage / FLYOUT.droneTough); emit(s, 'hit', { kind: 'drone', id: d.id }, { ...at(d.pose), frame: 'world', mag: 1 });
  if (ours) bump(s, 'friendlyFire');
  if (d.hull <= 1e-6) lose(s, d, ours ? 'Shot down by our own fire' : 'Shot down', ours ? `${d.tail} is down. That was our own ${R.name}.` : `${d.tail} is shot down.`, 'crash', wordAbout(s, p));
  else report(s, 'bad', 'Air', `${d.tail} is hit${ours ? ' by our own fire' : ''}, hull ${Math.round(d.hull * 100)} percent.`, { ref: { kind: 'drone', id: d.id } });
}

/** Place and speed of a target, as the picture has it or as it is. */
export interface Course { x: number; y: number; z: number; vx: number; vy: number; vz?: number }
/**
 * Chance that one round fired now gets there and hurts, and the seconds until it does. It flies the
 * shot in advance with the same steering, against a target that holds its course. No dice, no change
 * to the state. `heading` is where the weapon points when it lets go.
 */
export function shotOdds(round: string, from: { x: number; y: number; z: number }, to: Course, heading?: number): { odds: number; seconds: number | null } {
  const R = ROUNDS[round]!, dx = to.x - from.x, dy = to.y - from.y, m: Mark = { ...at(to), vx: to.vx, vy: to.vy, vz: to.vz ?? 0 };
  if (R.turn === 0) { const d = hypot(dx, dy, to.z - from.z), t = d / R.speed; return t <= R.life ? { odds: R.hit, seconds: t } : { odds: 0, seconds: null }; }
  if (hypot(dx, dy) > R.speed * R.life * 1.5) return { odds: 0, seconds: null };
  const h = heading ?? atan2(dx, dy), e = 0.05, p: Projectile = {
    id: 0, kind: R.kind, side: 'own', pose: pose(from.x, from.y, from.z, h), vx: sin(h) * cos(e) * R.start, vy: cos(h) * cos(e) * R.start, vz: sin(e) * R.start, target: null, targetKind: 'none', salvo: 0, seed: 0,
    age: 0, life: R.life, damage: 0, mount: null, shooter: null, round, lock: false, aim: at(to), contact: 0,
  };
  while (p.age + DT <= R.life) {
    keepPrev(p.pose); p.age += DT; m.x += m.vx * DT; m.y += m.vy * DT; m.z += m.vz * DT; p.aim = at(m); p.lock = inCone(p, R, m); advance(p, R, p.lock ? m : null);
    if (R.kind !== 'torpedo' && p.pose.z <= 0) break; if (near(p, m) < R.fuse) return { odds: R.hit, seconds: p.age };
  }
  return { odds: 0, seconds: null };
}
