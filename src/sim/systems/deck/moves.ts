/**
 * Tows. A waiting move holds nothing. When its robot, corridor, destination, lift and strip are all
 * there at once it takes them together, and from then on it always finishes.
 */
import { convexOverlap } from '../../core/geom.ts';
import { emit, reason, report } from '../../core/log.ts';
import { HALF_PI, PI, approach, atan2, clamp, cos, hypot, sin, wrapPi, wrapTau } from '../../core/math.ts';
import { DT, findDrone, frameOf, isLift, keepPrev, onBoard, spotDef } from '../../core/state.ts';
import { liftSeconds, QUEUE, TOW } from '../../data/deck.ts';
import { BOT_HOMES, HANGAR_DROP, LIFTS } from '../../data/layout.ts';
import type { Drone, LiftId, LiftState, Move, OrderSource, Reason, SimState, SpotId, TowBot } from '../../types.ts';
import { footprint, setPlace } from './api.ts';
import { along, counters, liftPoly, pathLength, rest, touchesStrip } from './grid.ts';
import { ahead, atDoorstep, hasCorridor, heldFrom, queue, towRadius, wide } from './obstacles.ts';
import { botRoute, findFix, liftJam, liftOf, moveOf, nearestFree, nearLift, noseOffset, occupant, pickRecovery, planTrip, spotFree, towPace, type Trip } from './trip.ts';

const levelZ = (level: 0 | 1): number => (level === 1 ? -HANGAR_DROP : 0);
const botOf = (s: SimState, m: Move): TowBot | null => { for (const b of s.deck.bots) if (b.id === m.bot) return b; return null; };
const auto = (why: string): OrderSource => ({ by: 'auto', why });

// ---------------------------------------------------------------- asking for a tow

export function newMove(s: SimState, d: Drone, to: SpotId, via: LiftId | null, source: OrderSource, priority = QUEUE.priority[source.by]): Move {
  const m: Move = {
    id: s.nextId++, drone: d.id, from: d.place.kind === 'spot' ? d.place.spot : null, to, via, source, phase: 'waiting', bot: null,
    legs: [], leg: 0, dist: 0, t: 0, radius: towRadius(d), blockers: [], why: null, priority, createdAt: s.time, waited: 0, tried: -1, onward: null,
  };
  s.deck.moves.push(m); d.cause = source;
  // Look at once, so an order given while paused already shows its route and what is in the way.
  look(s, m, d, planTrip(s, d, { to, via, move: m }));
  return m;
}
/** Remember what the last look found. */
function look(s: SimState, m: Move, d: Drone, t: Trip): void {
  if (t.legs.length) m.legs = m.phase === 'waiting' ? t.legs : [m.legs[0]!, t.legs[0]!];
  m.blockers = t.blockers; let why = t.why;
  if (why && (why.code === 'blocked' || why.code === 'taken')) {
    const old = m.why, same = old && old.code === why.code && old.refs.length === why.refs.length && old.refs.every((r, i) => r.id === why!.refs[i]!.id);
    const fix = same && old.fix && fixStands(s, old.fix) ? old.fix : findFix(s, d, m.to, why); if (fix) why = { ...why, fix };
  }
  m.why = why;
}
const fixStands = (s: SimState, fix: NonNullable<Reason['fix']>): boolean => { if (fix.type !== 'move') return true; const b = findDrone(s, fix.drone); return !!b && spotFree(s, b, fix.to); };

/** Give back everything a move holds. */
export function release(s: SimState, m: Move): void {
  const b = botOf(s, m); if (b) { b.moveId = null; b.path = []; b.dist = 0; } m.bot = null;
  for (const l of s.deck.lifts) if (l.claim === m.id) l.claim = null;
  if (s.deck.strip.claim?.id === m.id) { const d = findDrone(s, m.drone); s.deck.strip.claim = d?.place.kind === 'strip' ? { by: 'land', id: d.id } : null; }
  s.deck.rev++;
}
export function dropMove(s: SimState, m: Move): void { release(s, m); s.deck.moves.splice(s.deck.moves.indexOf(m), 1); }

const coupled = (m: Move): boolean => m.phase === 'towing' || m.phase === 'uncoupling' || m.phase === 'liftWait' || m.phase === 'liftRide' || m.leg > 0;
export const underTow = (m: Move | null): boolean => !!m && coupled(m);

/** Order a trip. Replaces the one in progress. */
export function startMove(s: SimState, d: Drone, to: SpotId, via: LiftId | null, source: OrderSource, priority?: number): void {
  const m = moveOf(s, d.id);
  if (!m || !coupled(m)) {
    if (m) dropMove(s, m);
    if (d.place.kind === 'spot' && d.place.spot === to) return;
    newMove(s, d, to, via, source, priority); return;
  }
  m.onward = null; d.cause = source;
  if (m.phase === 'liftWait' || m.phase === 'liftRide') {
    if (spotFree(s, d, to)) { m.to = to; m.source = source; m.tried = -1; m.t = 0; s.deck.rev++; } else m.onward = to;
  } else if (m.to !== to && (m.phase !== 'towing' || !redirect(s, m, d, to, via, source))) m.onward = to;
}
/** Turn a rolling tow towards another spot, if everything for that is free right now. */
function redirect(s: SimState, m: Move, d: Drone, to: SpotId, via: LiftId | null, source: OrderSource): boolean {
  const bot = botOf(s, m); if (!spotFree(s, d, to)) return false;
  const t = planTrip(s, d, { to, via, move: m, bot }); if (!t.ready) return false;
  m.to = to; m.via = t.via; m.source = source; m.legs = t.legs; m.leg = 0; m.dist = 0;
  if (t.via) liftOf(s, t.via).claim = m.id;
  if (t.foulsStrip) s.deck.strip.claim = { by: 'tow', id: m.id };
  s.deck.rev++; return true;
}
/** Call a tow off. Before coupling it is simply dropped, after that the airframe goes back or to the nearest free spot. */
export function cancelMove(s: SimState, m: Move, d: Drone, source: OrderSource): boolean {
  if (!coupled(m)) { dropMove(s, m); return true; }
  if (m.phase === 'uncoupling' && !isLift(m.legs[m.leg]!.to)) { m.onward = null; return true; }
  const back = m.from && m.from !== m.to && spotFree(s, d, m.from) ? m.from : null;
  if (m.phase !== 'towing') { const to = back ?? nearestFree(s, d); if (!to) return false; m.onward = null; m.to = to; m.source = source; m.tried = -1; s.deck.rev++; return true; }
  for (const to of [back, nearestFree(s, d)]) if (to && redirect(s, m, d, to, null, source)) { m.onward = null; return true; }
  return false;
}
/** The tow cannot go on: the airframe is left standing where it is. Halfway off a lift is not on the lift, and the lift waits for it either way. */
export function strand(s: SimState, m: Move, d: Drone, text: string): void {
  const on = (Object.keys(LIFTS) as LiftId[]).find((l) => hypot(d.pose.x - LIFTS[l].x, d.pose.y - LIFTS[l].y) < 0.9 && !occupant(s, l));
  dropMove(s, m); d.speed = 0; setPlace(s, d, on ? { kind: 'spot', spot: on } : { kind: 'loose' });
  report(s, 'warn', 'Deck', text, { ref: { kind: 'drone', id: d.id } });
}

// ---------------------------------------------------------------- granting

function attempt(s: SimState, m: Move, d: Drone): void {
  let t = planTrip(s, d, { to: m.to, via: m.phase === 'waiting' ? m.via : null, move: m, quick: true });
  if (t.why && m.priority === QUEUE.priority.strip && (t.why.code === 'blocked' || t.why.code === 'taken')) {
    // A landed airframe must get off the strip: take another spot rather than wait.
    const other = pickRecovery(s, d, m.to); if (other) { m.to = other; d.recoverTo = other; t = planTrip(s, d, { to: other, move: m }); }
  }
  if (t.why) {
    // "The robots are busy" must not hide that somebody is parked in the way.
    if (t.why.code === 'robots' && m.why?.code === 'blocked' && m.blockers.every((b) => b.kind !== 'drone' || (findDrone(s, b.id as number)?.place.kind === 'spot' && !moveOf(s, b.id as number)))) return;
    look(s, m, d, t); if (t.why.code === 'taken') resolveSwap(s, m); return;
  }
  const { bot, path } = t.bot!;
  if (m.phase === 'waiting') { m.legs = t.legs; m.leg = 0; m.via = t.via; } else {
    m.legs = [m.legs[0]!, t.legs[0]!]; m.leg = 1;
    // Sent to the other level and called back before it left: the platform stays until the airframe is off it.
    const l = liftOf(s, m.legs[0]!.to as LiftId); l.target = l.pos as 0 | 1;
  }
  m.phase = 'botTravel'; m.dist = 0; m.t = 0; m.waited = 0; m.why = null; m.blockers = []; m.radius = towRadius(d);
  m.bot = bot.id; bot.moveId = m.id; bot.path = path; bot.dist = 0;
  if (t.via) liftOf(s, t.via).claim = m.id;
  if (t.foulsStrip) s.deck.strip.claim = { by: 'tow', id: m.id };
  if (frameOf(d).folds) d.foldTarget = 1;
  s.deck.rev++;
}

/** Airframes that want each other's spots: the last in the queue steps aside and goes on afterwards. */
function resolveSwap(s: SimState, m: Move): void {
  const ring = [m]; let at = occupant(s, m.to);
  while (at) { const n = moveOf(s, at.id); if (!n || n.phase !== 'waiting') return; if (n === m) break; if (ring.includes(n)) return; ring.push(n); at = occupant(s, n.to); }
  if (!at) return;
  ring.sort((a, b) => (ahead(a, b) ? 1 : -1));
  for (const v of ring) {
    const d = findDrone(s, v.drone)!, to = nearestFree(s, d); if (!to) continue;
    v.onward ??= v.to; const goal = v.onward; v.to = to; v.via = null; v.tried = -1; s.deck.rev++;
    report(s, 'info', 'Deck', `${d.tail} steps aside to ${spotDef(to).name}, then goes on to ${spotDef(goal).name}.`, { cause: auto('swap'), ref: { kind: 'drone', id: d.id } });
    return;
  }
}

/** Look for work for idle robots: in queue order, and at most one real search per step. */
export function grantMoves(s: SimState): void {
  const before = counters.searches, rolling = s.deck.moves.filter((m) => atDoorstep(s, m)).sort((a, b) => (ahead(a, b) ? -1 : 1));
  // Every other step goes to whoever has not been looked at for longest, or a busy deck would keep the tail of the queue waiting for a look.
  const line = queue(s); if (s.tick % 2) line.sort((a, b) => a.tried - b.tried || (ahead(a, b) ? -1 : 1));
  for (const m of [...rolling, ...line]) {
    if (m.tried === s.deck.rev || !s.deck.moves.includes(m)) continue;
    const d = findDrone(s, m.drone); if (!d) continue;
    m.tried = s.deck.rev; attempt(s, m, d); if (counters.searches !== before) break;
  }
  // Send idle lifts ahead to where the next trip in the queue will need them.
  const called = new Set<string>();
  for (const m of queue(s)) {
    const id = m.legs.length > 1 ? (m.legs[0]!.to as LiftId) : null; if (!id || called.has(id)) continue; called.add(id);
    const l = liftOf(s, id), level = m.legs[0]!.level; if (l.claim === null && l.target !== level && l.pos === l.target && !occupant(s, id)) { l.target = level; l.cause = m.source; }
  }
}

// ---------------------------------------------------------------- rolling

/** Heading for a point on a route: along it, nose or tail first, whichever is nearer, and lined up at the end. */
function headingAt(d: Drone, ux: number, uy: number, left: number, last: number | null): number {
  if (last !== null && left < 3.5) return last;
  const a = atan2(uy, ux), ref = last !== null && left < 11 ? last : d.pose.h;
  return Math.abs(wrapPi(a - ref)) <= HALF_PI ? a : a + PI;
}
function carry(d: Drone, b: TowBot | null): void {
  if (!b) return; const k = noseOffset(d);
  b.pose.x = d.pose.x + cos(d.pose.h) * k; b.pose.y = d.pose.y + sin(d.pose.h) * k; b.pose.h = d.pose.h; b.pose.z = d.pose.z;
}

function roll(s: SimState, m: Move, d: Drone): void {
  const leg = m.legs[m.leg]!, top = TOW.speed * towPace(s), bot = botOf(s, m);
  const spot = spotDef(leg.to), onto = spot.kind === 'lift' ? liftOf(s, leg.to as LiftId) : null, last = onto ? null : spot.h;
  // Hold short of a platform that is not there yet. Nobody else can take it, so this always ends.
  let end = leg.length;
  if (onto && onto.pos !== leg.level) { while (end > m.dist && nearLift(onto.id, along(leg.path, end), m.radius + 0.3)) end -= 0.5; end = Math.max(end, m.dist); }
  const left = end - m.dist, now = along(leg.path, Math.min(m.dist + 1.2, leg.length)), want = headingAt(d, now.ux, now.uy, leg.length - m.dist, last);
  const off = wrapPi(want - d.pose.h), swing = clamp(off, -TOW.turn * DT, TOW.turn * DT); d.pose.h = wrapTau(d.pose.h + swing);
  const goal = Math.min(top * clamp(1.15 - Math.abs(off) / 1.3, 0.12, 1), Math.sqrt(2 * TOW.accel * Math.max(0, left)) + 0.15);
  d.speed = d.speed < goal ? Math.min(goal, d.speed + TOW.accel * DT) : goal;
  const was = heldFrom(m); m.dist = Math.min(end, m.dist + d.speed * DT); if (left <= 0) d.speed = 0;
  const p = along(leg.path, m.dist); d.pose.x = p.x; d.pose.y = p.y; carry(d, bot);
  if (heldFrom(m) !== was) s.deck.rev++;
  if (s.deck.strip.claim?.id === m.id && !touchesStrip(rest(leg.path, m.dist), m.radius)) { s.deck.strip.claim = null; s.deck.rev++; }
  if (m.dist >= leg.length - 1e-6 && (last === null || Math.abs(wrapPi(last - d.pose.h)) < 0.01)) {
    if (last !== null) { d.pose.x = spot.x; d.pose.y = spot.y; d.pose.h = last; carry(d, bot); }
    m.dist = leg.length; m.phase = 'uncoupling'; m.t = 0; d.speed = 0; s.deck.rev++;
  }
}

export interface Arrival { d: Drone; spot: SpotId; m: Move }
/** Move everything that has been granted by one step. Returns the airframes that got where they were going. */
export function advanceMoves(s: SimState): Arrival[] {
  const done: Arrival[] = [];
  for (const m of [...s.deck.moves]) {
    const d = findDrone(s, m.drone);
    if (!d || !onBoard(d) || d.place.kind === 'wreck') { dropMove(s, m); continue; }
    if (m.phase === 'waiting') { m.waited += DT; if (!m.why && m.waited > 1) m.why = reason('queue', `${d.tail} is waiting its turn`, [{ kind: 'drone', id: d.id }]); continue; }
    const bot = botOf(s, m);
    if (hasCorridor(m) && (!bot || bot.health <= 0)) { robotLost(s, m, d); continue; }
    m.t += DT;
    switch (m.phase) {
      case 'botTravel':
        if (!bot!.path.length) { m.phase = 'coupling'; m.t = 0; } break;
      case 'coupling': {
        const h = d.pose.h; bot!.pose.h = wrapTau(bot!.pose.h + clamp(wrapPi(h - bot!.pose.h), -2 * DT, 2 * DT));
        if (m.t < TOW.couple + (d.lashed ? TOW.unlash : 0) - 1e-6 || wide(d) || (frameOf(d).folds && d.fold < 1)) break;
        setPlace(s, d, { kind: 'tow', move: m.id }); d.charge = 0; d.chargeRate = 0; d.speed = 0; m.phase = 'towing'; m.t = 0; carry(d, bot);
        emit(s, 'couple', { kind: 'drone', id: d.id }, d.pose); break;
      }
      case 'towing': roll(s, m, d); break;
      case 'uncoupling': {
        if (m.t < TOW.uncouple - 1e-6) break;
        emit(s, 'uncouple', { kind: 'drone', id: d.id }, d.pose); const to = m.legs[m.leg]!.to;
        if (bot) { bot.moveId = null; m.bot = null; }
        if (isLift(to)) { m.phase = 'liftWait'; m.t = 0; m.tried = -1; s.deck.rev++; break; }
        const next = m.onward; dropMove(s, m); d.recoverTo = null; setPlace(s, d, { kind: 'spot', spot: to });
        if (next && next !== to) newMove(s, d, next, null, m.source); else done.push({ d, spot: to, m });
        break;
      }
      case 'liftWait': case 'liftRide': ride(s, m, d); break;
    }
  }
  return done;
}

/** Before coupling another robot can take over. After that the airframe is stuck where it stands. */
function robotLost(s: SimState, m: Move, d: Drone): void {
  if (m.phase === 'towing' || m.phase === 'uncoupling') { strand(s, m, d, `Tow robot lost. ${d.tail} is stranded.`); return; }
  release(s, m); m.tried = -1; m.t = 0;
  if (m.leg === 0) { m.phase = 'waiting'; return; }
  m.phase = 'liftWait'; m.legs = [m.legs[0]!]; m.leg = 0; liftOf(s, m.legs[0]!.to as LiftId).claim = m.id;
}

/** On the platform: send it, ride it, and turn back if there is no way off at the other end. */
function ride(s: SimState, m: Move, d: Drone): void {
  const l = liftOf(s, m.legs[0]!.to as LiftId), want = spotDef(m.to).level;
  if (l.pos !== want) {
    if (l.target !== want && (l.pos === 0 || l.pos === 1)) { l.target = want; l.cause = m.source; }
    if (l.pos !== 0 && l.pos !== 1) { m.phase = 'liftRide'; m.why = null; m.blockers = []; } else m.why = liftJam(s, l);
    m.t = 0; return;
  }
  if (m.phase === 'liftRide') { m.phase = 'liftWait'; m.t = 0; m.tried = -1; }
  // Tows and robots come free by themselves. Somebody parked in the way, or a lander on the strip that may need this lift, does not.
  if (m.why?.code === 'traffic' || m.why?.code === 'robots') m.t = 0;
  if (m.t < QUEUE.liftPatience) return;
  m.t = 0; const back = m.from && m.from !== m.to && spotFree(s, d, m.from) ? m.from : nearestFree(s, d, (id) => id !== m.to);
  if (!back) return;
  report(s, 'warn', 'Deck', `No way through for ${d.tail}, it goes to ${spotDef(back).name}.`, { cause: auto('no way through'), ref: { kind: 'drone', id: d.id } });
  d.plan = []; m.onward = null; m.to = back; m.source = auto('no way through'); m.tried = -1; s.deck.rev++;
}

// ---------------------------------------------------------------- lifts and robots

/** Standing on this platform and going where it goes. */
export function rider(s: SimState, l: LiftState): Drone | null {
  const o = occupant(s, l.id); if (o) return o;
  for (const m of s.deck.moves) if ((m.phase === 'liftWait' || m.phase === 'liftRide' || (m.leg === 1 && (m.phase === 'botTravel' || m.phase === 'coupling'))) && m.legs[0]!.to === l.id) return findDrone(s, m.drone);
  return null;
}
/** Something is half on the platform, so it must not move. */
export function liftObstructed(s: SimState, l: LiftState): boolean {
  const lv = l.pos, r = rider(s, l), poly = liftPoly(l.id);
  for (const b of s.deck.bots) if (b.level === lv && nearLift(l.id, b.pose, 0.8)) return true;
  for (const m of s.deck.moves) if (m.leg === 1 && m.legs[0]!.to === l.id && hasCorridor(m) && r?.id === m.drone) return true;
  for (const d of s.drones) if (d !== r && onBoard(d) && d.level === lv && nearLift(l.id, d.pose, 11) && convexOverlap(footprint(d), poly)) return true;
  return false;
}
export function advanceLifts(s: SimState): void {
  for (const l of s.deck.lifts) {
    l.ppos = l.pos;
    // The platform comes to whoever has claimed it.
    const owner = l.claim === null ? null : s.deck.moves.find((x) => x.id === l.claim);
    if (owner && owner.leg === 0 && hasCorridor(owner) && owner.legs[0]!.to === l.id && l.target !== owner.legs[0]!.level && l.pos === l.target) { l.target = owner.legs[0]!.level; l.cause = owner.source; }
    if (l.pos !== l.target && !liftJam(s, l)) {
      const rest = l.pos === 0 || l.pos === 1;
      if (!rest || !liftObstructed(s, l)) {
        if (rest) { s.deck.rev++; emit(s, 'liftStart', { kind: 'lift', id: l.id }, LIFTS[l.id]); }
        l.pos = approach(l.pos, l.target, DT / liftSeconds(l)); if (Math.abs(l.pos - l.target) < 1e-9) l.pos = l.target;
        const d = rider(s, l); if (d) { d.pose.z = -HANGAR_DROP * l.pos; d.level = l.pos < 0.5 ? 0 : 1; }
        if (l.pos === l.target) { s.deck.rev++; emit(s, 'liftStop', { kind: 'lift', id: l.id }, LIFTS[l.id]); }
      }
    }
    if (l.claim === null) continue;
    const m = s.deck.moves.find((x) => x.id === l.claim), d = m ? findDrone(s, m.drone) : null;
    const needed = m && (m.phase === 'liftWait' || m.phase === 'liftRide' || m.legs.slice(m.leg).some((g) => g.to === l.id));
    if (!m || !d || (!needed && !nearLift(l.id, d.pose, m.radius))) { l.claim = null; if (!l.cause || m) l.cause = null; s.deck.rev++; }
  }
}
export function advanceBots(s: SimState): void {
  const homes = { 0: 0, 1: 0 };
  for (const b of s.deck.bots) {
    const home = BOT_HOMES.filter((h) => h.level === b.level)[homes[b.level]++ % 2]!;
    const m = b.moveId === null ? null : s.deck.moves.find((x) => x.id === b.moveId);
    if (m && m.phase !== 'botTravel') { b.path = []; b.dist = 0; continue; }
    if (b.health <= 0) continue;
    if (b.moveId === null && !b.path.length && (s.tick + b.id) % 7 === 0 && (Math.abs(b.pose.x - home.x) > 0.3 || Math.abs(b.pose.y - home.y) > 0.3)) {
      const any = s.drones[0]; const p = any ? botRoute(s, b, home, [], any) : null; if (p) { b.path = p; b.dist = 0; }
    }
    if (!b.path.length) { if (!m) b.pose.h = turn(b.pose.h, home.h); continue; }
    const l = pathLength(b.path), left = l - b.dist, at = along(b.path, Math.min(b.dist + 0.6, l));
    b.dist = Math.min(l, b.dist + Math.min(TOW.botSpeed, 1 + left * 1.5) * DT);
    const p = along(b.path, b.dist); b.pose.x = p.x; b.pose.y = p.y; b.pose.h = turn(b.pose.h, atan2(at.uy, at.ux)); b.pose.z = levelZ(b.level);
    if (b.dist >= l - 1e-6) { b.path = []; b.dist = 0; }
  }
}
const turn = (h: number, to: number): number => wrapTau(h + clamp(wrapPi(to - h), -3 * DT, 3 * DT));
export function keepPoses(s: SimState): void { for (const d of s.drones) if (d.frame === 'ship' && onBoard(d)) keepPrev(d.pose); for (const b of s.deck.bots) keepPrev(b.pose); }
