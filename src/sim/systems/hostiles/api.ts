import { bump, confidence, emit, report } from '../../core/log.ts';
import { bearing, cos, dirWorld, hypot, shipToWorld, sin, TAU, wrapTau } from '../../core/math.ts';
import { roll } from '../../core/rng.ts';
import { findDrone, pose } from '../../core/state.ts';
import { ACTORS, BLAME, hostileKind, MOVES, NAMES, RAID } from '../../data/actors.ts';
import type { Actor, ActorKind, OrderSource, Ref, SimState, Vec2 } from '../../types.ts';
import { remember } from '../flight/radio.ts';
import { launch } from '../weapons/projectiles.ts';
import { lightSeen } from '../ship/api.ts';
import { bestTrackFor, bearingText, exposeActor, loseTracksOf, radarRange } from '../sensors/api.ts';

// ---------------------------------------------------------------- putting things into the world

export interface SpawnSpec {
  kind: ActorKind; side: Actor['side']; name?: string;
  x: number; y: number; z?: number; heading: number; speed: number;
  /** Left out: neutrals hold their course, hostiles do what their kind does. */
  orders?: { kind: string; x?: number; y?: number; target?: number | null };
  /** Way points, for the 'route' order. */
  route?: Vec2[];
  /** Does not answer the radio, whatever its kind: the missing trawler. */
  silent?: boolean;
  /** A loitering munition without a warhead, sent to waste our missiles. */
  bait?: boolean;
  stores?: Record<string, number>;
}

/** What each hostile kind starts doing. */
const OPENING: Partial<Record<ActorKind, string>> = { recon: 'shadow', loiter: 'seek', bomber: 'ingress', raider: 'close', corvette: 'stalk', jamDrone: 'jam', submarine: 'creep', survivors: 'drift', wreck: 'drift' };

/** Puts another vessel or aircraft into the world. When the world is full, something already dead makes room. */
export function spawnActor(s: SimState, spec: SpawnSpec): Actor {
  const def = ACTORS[spec.kind], id = s.nextId++;
  if (s.actors.length >= MOVES.maxActors) { const i = s.actors.findIndex((a) => a.dead); if (i >= 0) s.actors.splice(i, 1); }
  if (spec.side === 'hostile' && s.enemy.seenAt === null) informEnemy(s, RAID.tipErr, null);
  const names = NAMES[spec.kind], kind = spec.orders?.kind ?? (spec.route ? 'route' : (spec.side === 'hostile' || def.top === 0 ? OPENING[spec.kind] : undefined) ?? 'course');
  const a: Actor = {
    id, kind: spec.kind, side: spec.side,
    name: spec.name ?? (names ? names[Math.floor(roll(s.seed, 'misc', id, 1) * names.length)]! : def.name),
    pose: pose(spec.x, spec.y, spec.z ?? def.z, spec.heading), speed: spec.speed, hull: 1,
    orders: { kind, x: spec.orders?.x ?? spec.x, y: spec.orders?.y ?? spec.y, target: spec.orders?.target ?? null },
    route: spec.route ? spec.route.map((p) => ({ x: p.x, y: p.y })) : [],
    stores: { ...def.stores, ...spec.stores, hd: spec.heading, sp: spec.speed, zt: spec.z ?? def.z, hx: spec.x, hy: spec.y }, t: 0, dead: false,
  };
  if (spec.silent) a.stores.silent = 1;
  if (spec.bait) { a.stores.bait = 1; a.stores.warhead = 0; }
  if (spec.side === 'hostile' && !spec.orders) { const p = enemyAim(s); a.orders.x = p.x; a.orders.y = p.y; }
  s.actors.push(a);
  return a;
}

export function findActor(s: SimState, id: number): Actor | null { for (const a of s.actors) if (a.id === id) return a; return null; }
/** New orders for an actor, by the director or a scenario. */
export function orderActor(a: Actor, kind: string, to: { x?: number; y?: number; target?: number | null; route?: Vec2[] } = {}): void {
  a.orders = { kind, x: to.x ?? a.orders.x, y: to.y ?? a.orders.y, target: to.target ?? null };
  if (to.route) a.route = to.route.map((p) => ({ x: p.x, y: p.y }));
}

/** Several hostiles together, from a compass bearing off the ship. Returns them in order. */
export function spawnRaid(s: SimState, r: { kind: ActorKind; count: number; bearing: number; range: number; spread?: number; bait?: number }): Actor[] {
  const out: Actor[] = [], def = ACTORS[r.kind], spread = r.spread ?? 700, side = dirWorld(r.bearing + TAU / 4), away = dirWorld(r.bearing);
  for (let i = 0; i < r.count; i++) {
    const off = (i - (r.count - 1) / 2) * spread, back = (roll(s.seed, 'misc', s.nextId, 2) - 0.3) * spread * 1.6;
    const x = s.ship.x + away.x * (r.range + back) + side.x * off, y = s.ship.y + away.y * (r.range + back) + side.y * off;
    // Bait is spread through the group so it cannot be told apart by its place.
    out.push(spawnActor(s, { kind: r.kind, side: 'hostile', x, y, heading: bearing(x, y, s.ship.x, s.ship.y), speed: def.cruise, bait: r.bait !== undefined && r.kind === 'loiter' && Math.floor(((i + 1) * r.bait) / r.count) > Math.floor((i * r.bait) / r.count) }));
  }
  return out;
}

/** Honest traffic on steady courses, so the sea is never empty of things that must not be shot. */
export function spawnTraffic(s: SimState, count: number, kinds: ActorKind[] = ['freighter', 'trawler', 'yacht', 'liner', 'airliner']): Actor[] {
  const out: Actor[] = [];
  for (let i = 0; i < count; i++) {
    const id = s.nextId, kind = kinds[Math.floor(roll(s.seed, 'misc', id, 3) * kinds.length)]!, def = ACTORS[kind];
    const b = roll(s.seed, 'misc', id, 4) * TAU, d = (def.domain === 'air' ? 26000 : 7000) + roll(s.seed, 'misc', id, 5) * 11000, at = dirWorld(b);
    // Courses pass the ship at a distance rather than aim for her.
    const h = b + TAU / 2 + (roll(s.seed, 'misc', id, 6) < 0.5 ? -1 : 1) * (0.35 + roll(s.seed, 'misc', id, 7) * 1.1);
    out.push(spawnActor(s, { kind, side: 'neutral', x: s.ship.x + at.x * d, y: s.ship.y + at.y * d, heading: wrapTau(h), speed: def.cruise }));
  }
  return out;
}

// ---------------------------------------------------------------- what the other side knows

/** Someone saw the ship, or told them where she was. `err` metres of doubt. */
export function informEnemy(s: SimState, err: number, by: number | null): void {
  const S = s.ship, k = Math.floor(s.time), a = roll(s.seed, 'misc', by ?? 0, 7000 + k) * TAU, r = err * Math.sqrt(roll(s.seed, 'misc', by ?? 0, 8000 + k)), v = dirWorld(S.heading);
  s.enemy = { seenAt: s.time, x: S.x + sin(a) * r, y: S.y + cos(a) * r, vx: v.x * S.speed, vy: v.y * S.speed, err, by };
}

/** Where they think the ship is now: the last sighting carried on along the course she had. */
export function enemyAim(s: SimState): { x: number; y: number; err: number; age: number } {
  const e = s.enemy; if (e.seenAt === null) return { x: s.ship.x, y: s.ship.y, err: RAID.tipErr, age: 9999 };
  const age = s.time - e.seenAt, t = Math.min(age, RAID.reckon);
  return { x: e.x + e.vx * t, y: e.y + e.vy * t, err: e.err + age * RAID.errGrowth, age };
}

/** How easily the ship is found: 1 = radar at 2 notches. Every notch above gives 15 percent more range. */
export function signatureNow(s: SimState): number {
  const r = radarRange(s), notches = s.power.got.sensors;
  return (r > 0 ? 1 + RAID.perNotch * Math.max(0, notches - 2) : RAID.silent) * (s.sensors.jam ? RAID.jamSignature : 1) * lightSeen(s);
}

// ---------------------------------------------------------------- shooting and being shot

export type HostileWeapon = 'bullets' | 'missile' | 'seekers' | 'torpedo';
const ROUND: Record<HostileWeapon, { round: string; count: number }> = { bullets: { round: 'burst', count: 1 }, missile: { round: 'cruise', count: 1 }, seekers: { round: 'seeker', count: 12 }, torpedo: { round: 'heavyTorpedo', count: 1 } };
/** An actor fires at the ship. Ammunition is already taken from actor.stores. The shot gives it away. */
export function actorFires(s: SimState, a: Actor, kind: HostileWeapon): void {
  const p = a.pose, W = ROUND[kind]; exposeActor(s, a, kind); const c = bestTrackFor(s, { kind: 'actor', id: a.id }), salvo = W.count > 1 ? s.nextId++ : 0;
  emit(s, kind === 'bullets' ? 'gun' : kind === 'seekers' ? 'salvo' : 'launchSam', c ? { kind: 'contact', id: c.id } : null, { x: p.x, y: p.y, z: p.z, frame: 'world', mag: kind === 'bullets' ? 0.4 : 1 });
  bump(s, `hostileFired.${kind}`);
  for (let i = 0; i < W.count; i++) launch(s, { round: W.round, side: 'hostile', from: { x: p.x, y: p.y, z: Math.max(p.z, a.kind === 'submarine' ? p.z : 6) }, target: { kind: 'ship', id: 0 }, shooter: c ? { kind: 'contact', id: c.id } : null, salvo, index: i });
}

export interface HurtCause {
  /** The drone or mount that did it, null for accidents. */
  by: Ref | null;
  source?: OrderSource | null; because?: number | null;
  /** How it happened, for accidents: "a runaway drone". */
  how?: string;
}
/** Damage in points against the actor's toughness (a swarm seeker does about 1). Returns true when it dies of it. */
export function hurtActor(s: SimState, id: number, damage: number, cause: HurtCause): boolean {
  const a = findActor(s, id); if (!a || a.dead || !(damage > 0)) return false;
  const def = ACTORS[a.kind], ours = cause.by !== null, c = bestTrackFor(s, { kind: 'actor', id }), at = { x: a.pose.x, y: a.pose.y, z: a.pose.z, frame: 'world' as const };
  const ref: Ref | null = c ? { kind: 'contact', id: c.id } : null, opts = { cause: cause.source ?? null, ref, because: cause.because ?? null };
  a.hull = Math.max(0, a.hull - damage / def.tough); a.stores.hurtAt = s.time;
  emit(s, 'hit', ref, { ...at, mag: Math.min(3, damage) });
  const named = a.name === def.name ? `the ${def.name}` : `the ${def.name} ${a.name}`, killed = a.hull <= 1e-6;
  if (a.side !== 'hostile') {
    if (ours && !a.stores.blamed) {
      // The world hears about it whether or not we could see what we hit.
      a.stores.blamed = 1; bump(s, 'civiliansHit');
      confidence(s, a.side === 'friendly' ? BLAME.friendly : BLAME.neutral, `We hit ${named}`);
      report(s, 'bad', 'Bridge', killed ? `We destroyed ${named}.` : `Cease fire. We hit ${named}.`, opts);
    } else if (!ours) report(s, 'bad', 'Bridge', `${named[0]!.toUpperCase()}${named.slice(1)} ${killed ? 'is lost' : 'is hit'}${cause.how ? `, ${cause.how}` : ''}.`, opts);
    if (!killed && ours && def.top > 0) orderActor(a, 'flee', { target: 0 });
  }
  if (!killed) return false;
  a.dead = true; a.hull = 0; a.t = 0; a.orders = { ...a.orders, kind: def.domain === 'air' ? 'falling' : 'sinking', target: null };
  emit(s, 'kill', cause.by, { ...at, mag: def.domain === 'air' ? 1 : 2 });
  if (a.side === 'hostile') {
    const by = cause.by, shooter = by?.kind === 'drone' ? findDrone(s, Number(by.id)) : null;
    if (by) {
      s.score += a.stores.bait ? 2 : def.value; bump(s, 'kills'); bump(s, `kills.${a.kind}`);
      bump(s, `killsBy.${by.kind === 'drone' ? 'drones' : by.id}`);
      if (shooter) { shooter.kills++; remember(s, shooter, `${def.domain === 'air' ? 'Shot down' : 'Sank'} ${def.a} ${def.name}`); }
    }
    if (c) report(s, 'good', by?.kind === 'drone' ? 'Air' : 'Sensors', `${c.label} ${def.domain === 'air' ? 'is down' : 'is sinking'}, ${bearingText(s, c)}.${shooter ? ` ${shooter.tail} got it.` : ''}`, opts);
  } else bump(s, `lost.${a.kind}`);
  loseTracksOf(s, a.id);
  return true;
}

/** Seconds until something with the 'collide' order gets there, null for everything else. */
export function secondsToCollision(s: SimState, a: Actor): number | null {
  if (a.orders.kind !== 'collide') return null; const t = a.orders.target ? findActor(s, a.orders.target) : null, S = s.ship, v = ACTORS[a.kind].cruise, k = t ? { x: t.pose.x, y: t.pose.y, h: t.pose.h, speed: t.speed } : { x: S.x, y: S.y, h: S.heading, speed: S.speed };
  let d = 0; for (let i = 0, e = 0; i < 4; i++) { d = hypot(k.x + sin(k.h) * k.speed * e - a.pose.x, k.y + cos(k.h) * k.speed * e - a.pose.y); e = d / v; }
  // It speeds up for the last stretch.
  const last = Math.min(d, MOVES.collide.descend); return (d - last) / v + (last - MOVES.collide.hit) / ((v + ACTORS[a.kind].top) / 2);
}

/** Still a threat to the ship: alive, hostile and not on its way home. */
export function threatening(a: Actor): boolean { return !a.dead && a.side === 'hostile' && a.orders.kind !== 'leave' && hostileKind(a.kind); }
export function hostilesLeft(s: SimState): number { let n = 0; for (const a of s.actors) if (threatening(a)) n++; return n; }

/** World position of a point on the ship. */
export function onShip(s: SimState, x: number, y: number): Vec2 { return shipToWorld(x, y, s.ship.x, s.ship.y, s.ship.heading); }
