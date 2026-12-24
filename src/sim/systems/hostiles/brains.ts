import { bump, emit, report } from '../../core/log.ts';
import { airborne, DT } from '../../core/state.ts';
import { bearing, clamp, cos, hypot, sin, shipToWorld, wrapTau } from '../../core/math.ts';
import { roll } from '../../core/rng.ts';
import { ACTORS, MOVES, RAID, type ActorDef } from '../../data/actors.ts';
import { weakPoint } from '../weapons/projectiles.ts';
import type { Actor, SimState } from '../../types.ts';
import { bearingText, bestTrackFor, loseTracksOf, ownJamAt, recently } from '../sensors/api.ts';
import { actorFires, enemyAim, findActor, hurtActor, informEnemy, orderActor, signatureNow } from './api.ts';
import { strikeShip } from '../damage/api.ts';
import { orbit, steer, steerAway } from './move.ts';

const STEP = MOVES.think * DT;

// ---------------------------------------------------------------- seeing the ship

/** One look for the ship. What one of them sees, all of them know, unless we are jamming it. */
function lookForShip(s: SimState, a: Actor, def: ActorDef): void {
  if (def.sees <= 0) return;
  const S = s.ship, d = hypot(S.x - a.pose.x, S.y - a.pose.y), jammed = ownJamAt(s, a.pose.x, a.pose.y);
  if (jammed > 0.6 && d > RAID.burnThrough) return;
  // Submarines listen: a slow ship is a quiet one. Everyone else looks, and rain and fog help us hide.
  const range = def.domain === 'sub' ? RAID.sub.hearBase + RAID.sub.hearPerSpeed * Math.max(0, S.speed)
    : def.sees * signatureNow(s) * (1 - RAID.rain * s.env.rain) * (1 - RAID.fog * s.env.fog) * (1 - jammed);
  const old = s.enemy.seenAt === null ? 9999 : s.time - s.enemy.seenAt;
  if (d < range) {
    informEnemy(s, RAID.freshErr, a.id); a.stores.saw = s.time;
    if (old > RAID.watchedAfter && !recently(s, RAID.watchedEvery, (t) => t.startsWith('We are being watched')))
      report(s, 'warn', 'Sensors', 'We are being watched. They know where we are now.', { ref: { kind: 'ship', id: 0 } });
  } else if (s.sensors.jam && d < RAID.beacon && old > 5) informEnemy(s, RAID.beaconErr, a.id);
}
const seesShip = (s: SimState, a: Actor): boolean => a.stores.saw !== undefined && s.time - a.stores.saw < 1.5;

/** One of our fighters close by. */
function chased(s: SimState, a: Actor): { x: number; y: number } | null {
  for (const d of s.drones) if (airborne(d) && d.type === 'interceptor' && d.armed && hypot(d.pose.x - a.pose.x, d.pose.y - a.pose.y) < RAID.flee.range) return d.pose;
  return null;
}

/** Give up and go home. Anything that is not shot leaves the area and is forgotten. */
function leave(s: SimState, a: Actor, why: string): void {
  if (a.orders.kind === 'leave') return;
  a.orders.kind = 'leave'; bump(s, `left.${a.kind}`);
  const c = bestTrackFor(s, { kind: 'actor', id: a.id });
  if (c && why && s.time - c.seenAt < 5) report(s, 'good', 'Sensors', `${c.label} ${why}, ${bearingText(s, c)}.`, { ref: { kind: 'contact', id: c.id } });
}

// ---------------------------------------------------------------- hostile kinds

type Brain = (s: SimState, a: Actor, def: ActorDef, aim: { x: number; y: number; age: number }) => void;

const recon: Brain = (s, a, def, aim) => {
  const run = chased(s, a);
  if (run) { a.stores.fleeUntil = s.time + RAID.flee.seconds; steerAway(a, run.x, run.y, def.top); return; }
  if ((a.stores.fleeUntil ?? 0) > s.time) { a.stores.sp = def.top; return; }
  // Circles where a radar at 2 notches does not quite reach, and comes closer when it has lost us.
  orbit(a, aim.x, aim.y, clamp(RAID.recon.orbit - Math.max(0, aim.age - 8) * 40, 2000, RAID.recon.orbit), def.cruise);
};

const loiter: Brain = (s, a, def, aim) => {
  const S = s.ship, dShip = hypot(S.x - a.pose.x, S.y - a.pose.y), k = a.orders.kind, L = RAID.loiter;
  if (k === 'dive') return; // Flown every step by diveStep.
  if (seesShip(s, a) && dShip < L.dive) {
    const at = weakPoint(roll(s.seed, 'combat', a.id, 1));
    a.stores.ax = at.x; a.stores.ay = at.y; a.stores.al = at.level; a.orders.kind = 'dive'; a.orders.target = 0; return;
  }
  if (aim.age < 3 && k === 'search') a.orders.kind = 'seek';
  if (a.orders.kind === 'search') {
    a.stores.ring = Math.min(L.searchMax, (a.stores.ring ?? L.searchMin) + L.searchGrow * STEP);
    orbit(a, a.orders.x, a.orders.y, a.stores.ring, def.cruise);
  } else if (steer(a, a.orders.x, a.orders.y, def.cruise) < L.arrive && aim.age > 3) { a.orders.kind = 'search'; a.stores.ring = L.searchMin; }
};

/** The last seconds: straight at one point of the ship, whatever she does. */
function diveStep(s: SimState, a: Actor): void {
  const S = s.ship, L = RAID.loiter, t = shipToWorld(a.stores.ax!, a.stores.ay!, S.x, S.y, S.heading), d = hypot(t.x - a.pose.x, t.y - a.pose.y);
  steer(a, t.x, t.y, L.diveSpeed);
  const deck = a.stores.al === 1 ? 9 : 17, seconds = Math.max(0.1, d / Math.max(20, a.speed));
  a.stores.zt = deck; a.stores.sink = Math.max(0, (a.pose.z - deck) / seconds);
  if (d > L.hit) return;
  const bait = a.stores.bait === 1;
  strikeShip(s, { x: a.stores.ax!, y: a.stores.ay!, level: a.stores.al === 1 ? 1 : 0, energy: bait ? L.baitPower : 1, kind: bait ? 'crash' : 'drone', because: lastWord(s, a.id) });
  emit(s, 'explosion', null, { x: a.pose.x, y: a.pose.y, z: a.pose.z, frame: 'world', mag: bait ? 0.3 : 1 });
  struck(a); loseTracksOf(s, a.id);
}
/** It hit what it flew at. Kept for a moment so that whoever counts can tell this from being shot down. */
function struck(a: Actor): void { a.dead = true; a.t = 0; a.stores.struck = 1; a.speed = 0; a.orders.kind = 'struck'; }
/** The last thing said about it, so a loss can name what led to it. */
function lastWord(s: SimState, id: number): number | null {
  const c = bestTrackFor(s, { kind: 'actor', id }); if (!c) return null;
  for (let i = s.reports.length - 1; i >= 0; i--) { const r = s.reports[i]!; if (r.ref?.kind === 'contact' && r.ref.id === c.id) return r.id; }
  return null;
}

const bomber: Brain = (s, a, def, aim) => {
  const B = RAID.bomber, d = steer(a, a.orders.x, a.orders.y, def.cruise);
  if (a.orders.kind === 'release') {
    if (s.time < a.stores.nextShot!) return;
    if (a.stores.missile! > 0) { a.stores.missile!--; a.stores.nextShot = s.time + B.gap; actorFires(s, a, 'missile'); }
    else leave(s, a, 'has dropped its load and is turning away');
    return;
  }
  if (d < B.release && aim.age < B.fresh) { a.orders.kind = 'release'; a.stores.nextShot = s.time; }
  // Came all this way for an empty sea: we were not where they thought.
  else if (d < B.blind) leave(s, a, 'found nothing and is turning away');
};

const raider: Brain = (s, a, def, aim) => {
  const R = RAID.raider, S = s.ship;
  if (a.hull < R.breakAt || a.stores.bursts! <= 0) { leave(s, a, 'is breaking off'); return; }
  const d = hypot(S.x - a.pose.x, S.y - a.pose.y), sees = seesShip(s, a);
  if (sees && d < R.open) {
    a.orders.kind = 'attack'; orbit(a, S.x, S.y, R.close, def.top);
    if (s.time >= (a.stores.nextShot ?? 0)) { a.stores.nextShot = s.time + R.gap; a.stores.bursts!--; actorFires(s, a, 'bullets'); }
  } else {
    a.orders.kind = 'close';
    if (steer(a, a.orders.x, a.orders.y, def.top) < 500 && !sees && aim.age > 5) orbit(a, a.orders.x, a.orders.y, Math.min(5000, 1200 + aim.age * 10), def.cruise);
  }
};

const corvette: Brain = (s, a, def, aim) => {
  const C = RAID.corvette, d = hypot(a.orders.x - a.pose.x, a.orders.y - a.pose.y);
  if (a.hull < C.breakAt) { bump(s, 'drivenOff'); leave(s, a, 'has had enough and is turning away'); return; }
  if (a.stores.missile! <= 0 && a.stores.salvo! <= 0) { leave(s, a, 'is out of missiles and turning away'); return; }
  const fresh = aim.age < C.fresh, inReach = d < C.far * 1.3;
  if (inReach) a.stores.engaged = (a.stores.engaged ?? 0) + STEP;
  const wantSalvo = a.stores.salvo! > 0 && (a.stores.engaged ?? 0) > C.salvoAfter;
  if (wantSalvo) {
    // The big punch needs it closer, which is also our chance.
    a.orders.kind = 'closing'; steer(a, a.orders.x, a.orders.y, def.top);
    if (d < C.salvoRange && fresh) { a.stores.salvo!--; actorFires(s, a, 'seekers'); a.stores.nextShot = s.time + C.gap; }
    return;
  }
  a.orders.kind = 'stalk';
  if (d > C.far) steer(a, a.orders.x, a.orders.y, def.top);
  else if (d < C.near) steerAway(a, a.orders.x, a.orders.y, def.top);
  else orbit(a, a.orders.x, a.orders.y, (C.near + C.far) / 2, def.cruise);
  a.stores.nextShot ??= s.time + 12;
  if (inReach && fresh && a.stores.missile! > 0 && s.time >= a.stores.nextShot) { a.stores.missile!--; a.stores.nextShot = s.time + C.gap; actorFires(s, a, 'missile'); }
};

const jamDrone: Brain = (s, a, def, aim) => {
  const run = chased(s, a);
  if (run) { a.stores.fleeUntil = s.time + RAID.flee.seconds; steerAway(a, run.x, run.y, def.top); return; }
  if ((a.stores.fleeUntil ?? 0) > s.time) { a.stores.sp = def.top; return; }
  orbit(a, aim.x, aim.y, RAID.jam.orbit, def.cruise);
};

const submarine: Brain = (s, a, def, aim) => {
  const U = RAID.sub, k = a.orders.kind;
  if (a.hull < U.breakAt && k !== 'leave') { leave(s, a, 'has had enough and is running'); return; }
  // It hears a torpedo looking for it. The second time it has had enough.
  if (k !== 'evade' && k !== 'leave' && s.projectiles.some((q) => q.side === 'own' && q.kind === 'torpedo' && hypot(q.pose.x - a.pose.x, q.pose.y - a.pose.y) < U.fears)) {
    a.stores.hunted = (a.stores.hunted ?? 0) + 1; if (a.stores.hunted >= U.hunts) { leave(s, a, 'is running deep and away'); return; }
    a.orders.kind = 'evade'; a.stores.until = s.time + U.evade; return;
  }
  if (k === 'evade') {
    a.stores.zt = U.deep; steerAway(a, s.enemy.x, s.enemy.y, def.top);
    if (s.time > a.stores.until!) { if (a.stores.torpedo! > 0) a.orders.kind = 'creep'; else leave(s, a, ''); }
    return;
  }
  const d = steer(a, a.orders.x, a.orders.y, def.cruise);
  if (k === 'attack') {
    a.stores.zt = U.scope;
    if (a.pose.z < U.scope - 3 || s.time < (a.stores.nextShot ?? 0)) return;
    if (a.stores.left! > 0 && a.stores.torpedo! > 0) { a.stores.left!--; a.stores.torpedo!--; a.stores.nextShot = s.time + U.gap; actorFires(s, a, 'torpedo'); }
    else { a.orders.kind = 'evade'; a.stores.until = s.time + U.evade; }
    return;
  }
  a.stores.zt = -60;
  if (d < U.attack && aim.age < 20) { a.orders.kind = 'attack'; a.stores.left = U.volley; }
};

const BRAINS: Partial<Record<Actor['kind'], Brain>> = { recon, loiter, bomber, raider, corvette, jamDrone, submarine };
/** Orders any actor follows whatever its kind, before its own ideas. */
const PLAIN = new Set(['course', 'goto', 'route', 'hold', 'circle', 'drift', 'follow', 'flee', 'collide']);

// ---------------------------------------------------------------- orders anyone can have

function spot(s: SimState, target: number): { x: number; y: number; h: number; speed: number; hull: number } | null {
  if (target === 0) return { x: s.ship.x, y: s.ship.y, h: s.ship.heading, speed: s.ship.speed, hull: 1 };
  const t = findActor(s, target); return t && !t.dead ? { x: t.pose.x, y: t.pose.y, h: t.pose.h, speed: t.speed, hull: t.hull } : null;
}

function plain(s: SimState, a: Actor, def: ActorDef): void {
  const o = a.orders, st = a.stores;
  switch (o.kind) {
    case 'goto': if (steer(a, o.x, o.y, st.cruise ?? def.cruise) < Math.max(120, a.speed * 6)) o.kind = def.domain === 'air' ? 'circle' : 'hold'; break;
    case 'route': {
      const p = a.route[0]; if (!p) { o.kind = 'course'; break; }
      if (steer(a, p.x, p.y, st.cruise ?? def.cruise) < Math.max(150, a.speed * 6)) { a.route.shift(); if (st.loop) a.route.push(p); }
      break;
    }
    case 'hold': st.sp = def.domain === 'air' ? def.cruise * 0.7 : 0; if (def.domain === 'air') orbit(a, o.x, o.y, MOVES.circle.air, st.sp); break;
    case 'circle': orbit(a, o.x, o.y, st.r ?? (def.domain === 'air' ? MOVES.circle.air : MOVES.circle.surface), def.cruise); break;
    case 'drift': st.sp = 0; break;
    case 'follow': {
      const t = spot(s, o.target ?? 0); if (!t) { o.kind = 'course'; break; }
      const back = st.astern ?? MOVES.followAstern, x = t.x - sin(t.h) * back, y = t.y - cos(t.h) * back, d = steer(a, x, y, def.top);
      // Slow down to match when in station, so it does not overrun.
      if (d < back) { st.sp = Math.min(def.top, t.speed * (0.6 + 0.7 * (d / back))); if (d < back * 0.3) st.hd = t.h; }
      break;
    }
    case 'flee': {
      let from = o.target !== null ? spot(s, o.target) : null, best = 1e12;
      if (o.target === null) for (const b of s.actors) if (b.side === 'hostile' && !b.dead) { const d = hypot(b.pose.x - a.pose.x, b.pose.y - a.pose.y); if (d < best) { best = d; from = spot(s, b.id); } }
      if (from) steerAway(a, from.x, from.y, def.top); else st.sp = def.top;
      break;
    }
    case 'collide': {
      const t = spot(s, o.target ?? 0); if (!t) { o.kind = 'course'; break; }
      const d = hypot(t.x - a.pose.x, t.y - a.pose.y), lead = d / Math.max(10, a.speed);
      steer(a, t.x + sin(t.h) * t.speed * lead, t.y + cos(t.h) * t.speed * lead, d < MOVES.collide.descend ? def.top : def.cruise);
      if (def.domain === 'air') { st.zt = d < MOVES.collide.descend ? 14 : def.z; st.sink = Math.max(8, (a.pose.z - 14) / Math.max(0.5, lead)); }
    }
  }
}

function collideStep(s: SimState, a: Actor): void {
  const t = spot(s, a.orders.target ?? 0); if (!t || hypot(t.x - a.pose.x, t.y - a.pose.y) > MOVES.collide.hit || a.pose.z > 45) return;
  const def = ACTORS[a.kind]; bump(s, 'collisions'); const because = lastWord(s, a.id); struck(a); loseTracksOf(s, a.id);
  emit(s, 'explosion', null, { x: a.pose.x, y: a.pose.y, z: a.pose.z, frame: 'world', mag: 1.2 });
  if (a.orders.target) { const v = findActor(s, a.orders.target)!; hurtActor(s, v.id, ACTORS[v.kind].tough * MOVES.collide.share, { by: null, because, how: `struck by a runaway ${def.name}` }); if (!v.dead) orderActor(v, 'drift'); }
  else strikeShip(s, { ...weakPoint(roll(s.seed, 'combat', a.id, 1)), energy: 0.8, kind: 'crash', because });
}

// ---------------------------------------------------------------- entry points

export function think(s: SimState, a: Actor): void {
  const def = ACTORS[a.kind], k = a.orders.kind;
  if (a.side === 'hostile' && k !== 'leave') lookForShip(s, a, def);
  if (k === 'leave') { a.stores.hd = wrapTau(bearing(s.ship.x, s.ship.y, a.pose.x, a.pose.y)); a.stores.sp = def.top; return; }
  if (PLAIN.has(k)) { plain(s, a, def); return; }
  if (a.stores.fuel !== undefined) {
    a.stores.fuel -= STEP;
    if (a.stores.fuel <= 0 && k !== 'dive') { if (a.kind === 'loiter') { a.stores.gone = 1; bump(s, 'left.loiter'); } else leave(s, a, 'is heading home'); return; }
  }
  const aim = enemyAim(s);
  // Cut off by our jamming it goes on believing what it last heard.
  if (ownJamAt(s, a.pose.x, a.pose.y) < 0.6) { a.orders.x = aim.x; a.orders.y = aim.y; }
  BRAINS[a.kind]?.(s, a, def, { x: a.orders.x, y: a.orders.y, age: aim.age });
}

/** Closing the last metres happens every step. */
export function terminal(s: SimState, a: Actor): void {
  if (a.orders.kind === 'dive') diveStep(s, a); else if (a.orders.kind === 'collide') collideStep(s, a);
}
