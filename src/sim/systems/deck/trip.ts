/** Working out trips: which way, through which lift, what is in the way and what would fix it. Pure. */
import { crewTow } from '../crew/api.ts';
import { reason } from '../../core/log.ts';
import { cos, sin } from '../../core/math.ts';
import { findDrone, frameOf, hasSpot, isLift, spotDef } from '../../core/state.ts';
import { LIFT_LIST, liftSeconds, QUEUE, TOW } from '../../data/deck.ts';
import { BULKHEADS, LIFTS, SPOTS, STRIP } from '../../data/layout.ts';
import type { Drone, LiftId, LiftState, Move, MoveLeg, Reason, Ref, SimState, SpotId, TowBot, Vec2 } from '../../types.ts';
import type { MovePreview } from '../../queries.ts';
import { nextFinalIn } from '../flight/api.ts';
import { lightTow } from '../ship/api.ts';
import { G, N, NX, NY, pathLength, along, search, touchesStrip } from './grid.ts';
import { clearance, doorShut, granted, hits, obstacles, softened, stripExtra, towRadius, wide, atDoorstep, yields, type Look, type Obstacle } from './obstacles.ts';

const LIFT_IDS = Object.keys(LIFTS) as LiftId[];
export const liftOf = (s: SimState, id: LiftId): LiftState => { for (const l of s.deck.lifts) if (l.id === id) return l; throw new Error(`No lift ${id}`); };
export const moveOf = (s: SimState, drone: number): Move | null => { for (const m of s.deck.moves) if (m.drone === drone) return m; return null; };
export const occupant = (s: SimState, spot: SpotId): Drone | null => { for (const d of s.drones) if (d.place.kind === 'spot' && d.place.spot === spot) return d; return null; };
const droneRef = (id: number): Ref => ({ kind: 'drone', id });
const spotRef = (id: SpotId): Ref => ({ kind: 'spot', id });
const tailOf = (s: SimState, id: number): string => findDrone(s, id)?.tail ?? 'something';
/** "A", "A and B", "A, B and C". */
export const list = (xs: string[]): string => (xs.length < 2 ? xs[0] ?? '' : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const secs = (t: number): string => `${Math.max(1, Math.round(t))} s`;

// ---------------------------------------------------------------- spots

/** Airframes too big for ordinary spots go only here. */
const BIG_KINDS = ['heavy', 'pad'];
/** Why this spot can never take this airframe, or null. */
export function spotRefusal(s: SimState, d: Drone, to: SpotId, via: LiftId | null = null): Reason | null {
  if (!hasSpot(to)) return reason('noSpot', 'There is no such spot', [droneRef(d.id)]);
  const sp = spotDef(to);
  if (sp.kind === 'lift') return reason('lift', `${sp.name} is not a parking spot. Pick a bay or a spot past it`, [{ kind: 'lift', id: to }]);
  if (frameOf(d).big && !BIG_KINDS.includes(sp.kind)) return reason('tooBig', `${d.tail} is too big for ${sp.name}. It fits the pad and the heavy bays`, [droneRef(d.id), spotRef(to)]);
  if (via && frameOf(d).big && !LIFTS[via].big) return reason('tooBig', `${d.tail} is too big for ${LIFTS[via].name}`, [droneRef(d.id), { kind: 'lift', id: via }]);
  return s.deck.closedSpots[to] ?? null;
}
/** The spot promised to a lander counts from final until it is parked. */
const holdsRecovery = (d: Drone): boolean => d.recoverTo !== null && (d.place.kind === 'strip' || (d.place.kind === 'air' && (d.phase === 'final' || d.phase === 'rollout')));
/** Who has the spot now or has been promised it. */
export function spotHolder(s: SimState, to: SpotId, except: number): { d: Drone; how: 'parked' | 'promised' } | null {
  const o = occupant(s, to); if (o && o.id !== except) return { d: o, how: 'parked' };
  for (const m of s.deck.moves) if (m.drone !== except && granted(m)) {
    // Coming here, or away on a lift and still allowed to come back.
    if (m.to === to || (m.from === to && m.leg === 0 && m.legs.length > 1) || (m.from === to && (m.phase === 'liftWait' || m.phase === 'liftRide'))) { const d = findDrone(s, m.drone); if (d) return { d, how: 'promised' }; }
  }
  for (const d of s.drones) if (d.id !== except && d.recoverTo === to && holdsRecovery(d)) return { d, how: 'promised' };
  return null;
}
export const spotFree = (s: SimState, d: Drone, to: SpotId): boolean => !spotRefusal(s, d, to) && !spotHolder(s, to, d.id);

// ---------------------------------------------------------------- one leg

const cellsAlong = (p: readonly Vec2[]): number[] => {
  const out: number[] = [], l = pathLength(p), n = Math.max(1, Math.ceil(l / 0.75));
  for (let k = 0; k <= n; k++) { const q = along(p, (l * k) / n), c = (Math.round(q.y / G) + (NY >> 1)) * NX + Math.round(q.x / G) + (NX >> 1); if (c >= 0 && c < N && c !== out[out.length - 1]) out.push(c); }
  return out;
};

interface Leg { leg: MoveLeg; foulsStrip: boolean }
/** A clear way for one leg, or null. */
function clearLeg(s: SimState, q: Look, from: Vec2, to: SpotId, obs: Obstacle[]): Leg | null {
  const sp = spotDef(to), r = towRadius(q.d);
  const path = search({ level: q.level, clear: clearance(q.level, obs), need: r + TOW.clearance, radius: r, from, to: sp, needFrom: r - 0.6, needTo: r + TOW.endClearance });
  return path && { leg: { level: q.level, to, path, length: pathLength(path) }, foulsStrip: q.level === 0 && touchesStrip(path, r) };
}
/** The way that would have to shift the least, and what is on it. Null only if walls are in the way. */
function blockedLeg(q: Look, from: Vec2, to: SpotId, obs: Obstacle[]): { leg: MoveLeg; hit: Obstacle[] } | null {
  const sp = spotDef(to), r = towRadius(q.d), need = r + TOW.clearance, { clear, soft } = softened(q.level, obs, need);
  const path = search({ level: q.level, clear, soft, need, radius: r, from, to: sp, needFrom: r - 0.6, needTo: r + TOW.endClearance }); if (!path) return null;
  const cells = cellsAlong(path); let hit = hits(obs, cells, need - 0.1); if (!hit.length) hit = hits(obs, cells, need + 0.6);
  return { leg: { level: q.level, to, path, length: pathLength(path) }, hit };
}

/** Why the strip cannot be crossed for the next `seconds`, or null. */
export function stripBusy(s: SimState, d: Drone, move: Move | null, seconds: number): Reason | null {
  const strip: Ref = { kind: 'strip', id: 'strip' }, c = s.deck.strip.claim;
  // Whatever stands on the strip is what the next lander is waiting for. Waiting for that lander in turn would hold up both for good.
  if (d.place.kind === 'strip') { const o = s.drones.find((x) => x.id !== d.id && (x.place.kind === 'strip' || (x.place.kind === 'air' && x.phase === 'bolter' && x.leg === 0))); return o ? reason('strip', `${o.tail} is on the strip as well`, [strip, droneRef(o.id)]) : null; }
  for (const o of s.drones) if (o.id !== d.id && (o.place.kind === 'strip' || (o.place.kind === 'air' && (o.phase === 'final' || o.phase === 'rollout' || o.phase === 'bolter' || o.phase === 'waveOff')))) {
    return reason('strip', o.place.kind === 'strip' ? `${o.tail} is still on the strip` : `${o.tail} is landing, the strip must stay clear`, [strip, droneRef(o.id)]);
  }
  if (c && c.id !== d.id && c.id !== move?.id) { const m = c.by === 'tow' ? s.deck.moves.find((x) => x.id === c.id) : null; return reason('strip', m ? `${tailOf(s, m.drone)} is being towed across the strip` : 'The strip is kept clear for a landing', [strip, ...(m ? [droneRef(m.drone)] : [])]); }
  const next = nextFinalIn(s);
  if (next < seconds + QUEUE.stripMargin) return reason('strip', `The next lander needs the strip in ${secs(next)}, this tow would need it for ${secs(seconds)}`, [strip], { actual: next, limit: seconds + QUEUE.stripMargin });
  return null;
}
/** Extra strip width while a wide lander is down there. */
function stripWidth(s: SimState, d: Drone): number {
  let extra = 0; for (const o of s.drones) if (o.id !== d.id && (o.place.kind === 'strip' || (o.place.kind === 'air' && o.phase !== 'none' && (o.phase === 'final' || o.phase === 'rollout')))) extra = Math.max(extra, stripExtra(frameOf(o).span)); return extra;
}

// ---------------------------------------------------------------- words

/** Say what is in the way, and offer the order that solves it. */
function blockedReason(s: SimState, hit: readonly Obstacle[]): { why: Reason; blockers: Ref[] } {
  const parked = hit.filter((o) => o.kind === 'drone'), blockers: Ref[] = [];
  for (const o of hit) blockers.push(o.kind === 'move' ? droneRef(s.deck.moves.find((m) => m.id === o.ref.id)?.drone ?? 0) : o.ref);
  if (parked.length) {
    const ds = parked.map((o) => findDrone(s, o.ref.id as number)!), names = ds.map((d) => d.tail);
    const wings = ds.length === 1 && wide(ds[0]!) ? ds[0]! : null;
    return { why: reason('blocked', wings ? `${wings.tail} has its wings spread across the way` : `${list(names)} ${names.length > 1 ? 'are' : 'is'} in the way`, parked.map((o) => o.ref)), blockers };
  }
  const o = hit[0]; if (!o) return { why: reason('blocked', 'There is no way through', []), blockers };
  switch (o.kind) {
    case 'door': { const b = BULKHEADS.find((x) => x.door === o.ref.id); return { why: reason('door', `The ${b?.name ?? 'door'} is shut`, [o.ref], { fix: { type: 'door', door: String(o.ref.id), state: 'open' } }), blockers }; }
    case 'cat': return { why: reason('launching', `${spotDef(String(o.ref.id)).name} is launching`, [o.ref]), blockers };
    case 'hazard': return { why: reason('hazard', 'The deck on the way is not safe yet', [o.ref]), blockers };
    case 'strip': return { why: reason('strip', 'The strip is in use', [o.ref]), blockers };
    default: { const names = [...new Set(blockers.filter((b) => b.kind === 'drone').map((b) => tailOf(s, b.id as number)))]; return { why: reason('traffic', `Waiting for ${list(names)} to be towed clear`, blockers), blockers }; }
  }
}
function heldReason(s: SimState, to: SpotId, h: { d: Drone; how: 'parked' | 'promised' }): Reason {
  return reason('taken', h.how === 'parked' ? `${spotDef(to).name} is taken by ${h.d.tail}` : `${spotDef(to).name} is promised to ${h.d.tail}`, [droneRef(h.d.id), spotRef(to)]);
}

// ---------------------------------------------------------------- whole trips

export interface Trip {
  /** Everything it needs is there right now. */
  ready: boolean;
  why: Reason | null; blockers: Ref[];
  legs: MoveLeg[]; via: LiftId | null; foulsStrip: boolean;
  bot: { bot: TowBot; path: Vec2[] } | null;
  seconds: number;
}
export interface TripAsk {
  to: SpotId; via?: LiftId | null;
  move?: Move | null;
  /** Only ask whether the parked airframes leave a way, ignoring traffic, robots, lifts and the strip. */
  standing?: boolean;
  /** Start here instead of where it is. */
  from?: { x: number; y: number; level: 0 | 1 };
  shifted?: { id: number; spot: SpotId | null };
  /** Already coupled to this robot. */
  bot?: TowBot | null;
  /** Stop at the first cheap reason not to go, without looking for a route. */
  quick?: boolean;
}

/** Tow speed as a share of normal, for wind, list and the people who walk the wings. */
export function towPace(s: SimState): number {
  const list = Math.abs(s.ship.list) * 57.29577951308232;
  return (s.ship.wod.speed > TOW.windSlow ? TOW.windFactor : 1) * Math.max(TOW.listMin, 1 - TOW.listLoss * list) * crewTow(s) * lightTow(s);
}
export const noseOffset = (d: Drone): number => frameOf(d).parked.reduce((a, p) => Math.max(a, p[0]), 0) * 0.62;
export function nose(d: Drone): Vec2 { const k = noseOffset(d); return { x: d.pose.x + cos(d.pose.h) * k, y: d.pose.y + sin(d.pose.h) * k }; }

/** Robots are low and drive under aircraft: only walls, the island, open shafts and shut doors stop them. */
export function botRoute(s: SimState, b: TowBot, to: Vec2, lifts: (LiftId | null)[], d: Drone): Vec2[] | null {
  const under = LIFT_IDS.filter((l) => nearLift(l, b.pose, 0));
  const obs = obstacles(s, { d, move: null, level: b.level, lifts: [...lifts, ...under], traffic: false, strip: null }).filter((o) => o.kind === 'lift' || o.kind === 'door');
  return search({ level: b.level, clear: clearance(b.level, obs), need: TOW.botRadius, radius: 0, from: b.pose, to, needFrom: 0, needTo: 0.2 });
}
function pickBot(s: SimState, d: Drone, level: 0 | 1, at: Vec2, lifts: (LiftId | null)[]): { bot: TowBot; path: Vec2[] } | null {
  const free = s.deck.bots.filter((b) => b.level === level && b.moveId === null && b.health > 0);
  const far = (b: TowBot): number => (b.pose.x - at.x) * (b.pose.x - at.x) + (b.pose.y - at.y) * (b.pose.y - at.y);
  free.sort((a, b) => far(a) - far(b) || a.id - b.id);
  for (const bot of free) { const path = botRoute(s, bot, at, lifts, d); if (path) return { bot, path }; }
  return null;
}
/** Seconds to drive a robot over, couple, tow and let go. */
function legSeconds(s: SimState, d: Drone, length: number, botDist: number | null): number {
  const drive = botDist === null ? 0 : Math.max(botDist / TOW.botSpeed + TOW.couple, wide(d) ? (1 - d.fold) * frameOf(d).foldSeconds : 0) + (d.lashed ? TOW.unlash : 0);
  return drive + (length > 0.5 ? length / (TOW.speed * towPace(s)) + 2.5 : 0) + TOW.uncouple;
}

export const busyText = (s: SimState, d: Drone): Reason | null => {
  if (d.phase === 'launch') return reason('launching', `${d.tail} is about to launch`, [droneRef(d.id)], { fix: { type: 'abortLaunch', drone: d.id } });
  if (d.job) { const left = d.job.need - d.job.progress, what = d.job.kind === 'repair' ? 'under repair' : d.job.kind === 'lash' ? 'being lashed down' : 'being fitted out'; return reason('job', `${d.tail} is ${what}, ${secs(left)} left`, [droneRef(d.id)], { fix: { type: 'cancelJob', drone: d.id } }); }
  return null;
};
export const liftJam = (s: SimState, l: LiftState): Reason | null =>
  l.health <= 0 ? reason('liftDead', `${LIFTS[l.id].name} is out of action`, [{ kind: 'lift', id: l.id }])
    : Math.abs(s.ship.list) >= LIFT_LIST ? reason('liftList', `The lifts are stopped, the ship lists ${Math.round(Math.abs(s.ship.list) * 57.3)} degrees`, [{ kind: 'lift', id: l.id }], { actual: Math.abs(s.ship.list), limit: LIFT_LIST }) : null;

/** Idle robots this move may take. One is kept back for each airframe waiting to roll off a lift. */
function spareBots(s: SimState, move: Move | null, level: 0 | 1): number {
  let n = 0; for (const b of s.deck.bots) if (b.level === level && b.moveId === null && b.health > 0) n++;
  for (const m of s.deck.moves) if (m !== move && yields(move, m) && atDoorstep(s, m) && spotDef(m.to).level === level) n--;
  return n;
}
const robotsBusy = (s: SimState, level: 0 | 1): Reason => {
  const busy = s.deck.bots.filter((b) => b.level === level && b.moveId !== null), lv = level === 0 ? 'flight deck' : 'hangar';
  const tails = busy.map((b) => tailOf(s, s.deck.moves.find((m) => m.id === b.moveId)?.drone ?? 0));
  if (!busy.length) for (const m of s.deck.moves) if (atDoorstep(s, m) && spotDef(m.to).level === level) return reason('robots', `The next free robot goes to ${tailOf(s, m.drone)} on the lift`, [droneRef(m.drone)]);
  return reason('robots', busy.length ? `The ${lv} tow robots are busy with ${list(tails)}` : `No tow robot works in the ${lv === 'hangar' ? 'hangar' : 'open'}`, busy.map((b) => ({ kind: 'move', id: b.moveId! })));
};
const robotsCut = (s: SimState, d: Drone): Reason => {
  const b = BULKHEADS.find((x) => doorShut(s, x.door));
  return b ? reason('robotsCut', `No tow robot can reach ${d.tail}, the ${b.name} is shut`, [droneRef(d.id), { kind: 'door', id: b.door }], { fix: { type: 'door', door: b.door, state: 'open' } }) : reason('robotsCut', `No tow robot can reach ${d.tail}`, [droneRef(d.id)]);
};
/** Is a point within `r` of a lift platform? */
export const nearLift = (l: LiftId, p: Vec2, r: number): boolean => Math.abs(p.x - LIFTS[l].x) < LIFTS[l].l / 2 + r && Math.abs(p.y - LIFTS[l].y) < LIFTS[l].w / 2 + r;

/** Plan a trip. Always comes back with the best route it knows, even when it cannot start yet. */
export function planTrip(s: SimState, d: Drone, ask: TripAsk): Trip {
  const move = ask.move ?? null, target = spotDef(ask.to), here = ask.from ?? { x: d.pose.x, y: d.pose.y, level: d.level };
  const onLift = d.place.kind === 'spot' && isLift(d.place.spot) ? d.place.spot : move && (move.phase === 'liftWait' || move.phase === 'liftRide') ? (move.legs[0]!.to as LiftId) : null;
  // A tow that is being turned round may still stand partly on the lift it has claimed.
  const mine: (LiftId | null)[] = [onLift, ...LIFT_IDS.filter((l) => ((move && liftOf(s, l).claim === move.id) || (d.place.kind === 'loose' && liftOf(s, l).claim === null)) && liftOf(s, l).pos === here.level && liftOf(s, l).target === here.level && nearLift(l, here, towRadius(d) + TOW.clearance))];
  const out: Trip = { ready: false, why: null, blockers: [], legs: [], via: null, foulsStrip: false, bot: null, seconds: 0 };
  const stop = (why: Reason, blockers: Ref[] = why.refs): void => { if (!out.why) { out.why = why; out.blockers = blockers; } };
  if (!ask.standing) {
    const busy = busyText(s, d); if (busy) stop(busy);
    const h = spotHolder(s, ask.to, d.id); if (h) stop(heldReason(s, ask.to, h), [droneRef(h.d.id)]);
    if (ask.quick && !ask.bot && !out.why && spareBots(s, move, here.level) <= 0) stop(robotsBusy(s, here.level));
    if (ask.quick && out.why) return out;
  }
  /** Fill in one leg. False when blocked. */
  const leg = (level: 0 | 1, from: Vec2, to: SpotId, lifts: (LiftId | null)[], traffic: boolean, crossing: boolean): boolean => {
    const base = { d, move, level, lifts, traffic, shifted: ask.shifted ?? null };
    // Holding a route while the destination is still taken: look past the airframe that is on it.
    let obs = obstacles(s, { ...base, strip: null }); if (out.why?.code === 'taken') { const o = occupant(s, to); if (o) obs = obs.filter((x) => !(x.kind === 'drone' && x.ref.id === o.id)); }
    let got = clearLeg(s, { ...base, strip: null }, from, to, obs);
    if (got?.foulsStrip && crossing) {
      const far = got.leg.path, r = towRadius(d); let last = 0; for (let l = got.leg.length; l > 0; l -= 2) { if (touchesStrip([along(far, l)], r)) { last = l; break; } }
      const busy = stripBusy(s, d, move, last / (TOW.speed * towPace(s)) + 14);
      if (busy) {
        const extra = stripWidth(s, d), dry = clearLeg(s, { ...base, strip: extra }, from, to, [...obs, ...obstacles(s, { ...base, strip: extra }).filter((o) => o.kind === 'strip')]);
        if (dry) got = dry; else stop(busy);
      }
    }
    if (got) { out.legs.push(got.leg); if (got.foulsStrip) out.foulsStrip = true; return true; }
    const b = blockedLeg({ ...base, strip: null }, from, to, obs);
    if (!b) { stop(reason('noRoute', `There is no way to ${target.name} from here`, [droneRef(d.id), spotRef(ask.to)])); return false; }
    // The cheapest way may clip several airframes. If moving one of them is enough, name only that one.
    const parked = b.hit.filter((o) => o.kind === 'drone');
    if (parked.length > 1 && parked.length < 5) for (const o of parked) { const alone = clearLeg(s, { ...base, strip: null }, from, to, obs.filter((x) => x !== o)); if (alone) { b.hit = [o]; b.leg = alone.leg; break; } }
    out.legs.push(b.leg); if (level === 0 && touchesStrip(b.leg.path, towRadius(d))) out.foulsStrip = true;
    const w = blockedReason(s, b.hit); stop(w.why, w.blockers); return false;
  };

  if (here.level === target.level) {
    leg(here.level, here, ask.to, mine, !ask.standing, !ask.standing);
    if (onLift && !ask.standing) { const l = liftOf(s, onLift); if (l.pos !== here.level) stop(reason('liftMoving', `${LIFTS[onLift].name} is still moving`, [{ kind: 'lift', id: onLift }])); }
  } else {
    const usable = LIFT_IDS.filter((l) => (!frameOf(d).big || LIFTS[l].big) && (!ask.via || l === ask.via) && (!onLift || l === onLift));
    // In seconds: the way there and back, the ride, and waiting for the platform if it is on the other level.
    const reach = (l: LiftId): number => { const L = LIFTS[l], a = Math.abs(here.x - L.x) + Math.abs(here.y - L.y), b = Math.abs(target.x - L.x) + Math.abs(target.y - L.y); const ride = liftSeconds(liftOf(s, l)), way = a / (TOW.speed * towPace(s)); return way + b / (TOW.speed * towPace(s)) + ride + Math.max(0, Math.abs(liftOf(s, l).pos - here.level) * ride - way - TOW.couple); };
    usable.sort((a, b) => reach(a) - reach(b) || (a < b ? -1 : 1));
    let first: Trip | null = null;
    for (const l of usable) {
      const before = { why: out.why, blockers: out.blockers }; out.legs = []; out.foulsStrip = false;
      const L = liftOf(s, l), ref: Ref = { kind: 'lift', id: l };
      if (!ask.standing) {
        const jam = liftJam(s, L); if (jam) stop(jam);
        if (L.claim !== null && L.claim !== move?.id) { const m = s.deck.moves.find((x) => x.id === L.claim); stop(reason('liftBusy', `${LIFTS[l].name} is taken by ${m ? tailOf(s, m.drone) : 'another tow'}`, [ref, ...(m ? [droneRef(m.drone)] : [])])); }
      }
      const on = occupant(s, l); if (on && on.id !== d.id) stop(heldReason(s, l, { d: on, how: 'parked' }), [droneRef(on.id)]);
      leg(here.level, here, l, [l, ...mine], !ask.standing, !ask.standing);
      // The second leg only has to be possible. Its own traffic is sorted out when it gets there.
      leg(target.level, LIFTS[l], ask.to, [l], false, false);
      out.via = l;
      if (out.why === before.why && !before.why) { first = null; break; }
      if (!first) first = { ...out, legs: [...out.legs] };
      out.why = before.why; out.blockers = before.blockers;
    }
    if (first) Object.assign(out, first);
    if (!usable.length) stop(reason('noRoute', `No lift goes to ${target.name}`, [spotRef(ask.to)]));
  }

  // A robot, last: it is the cheapest thing to wait for.
  if (!ask.standing && !ask.bot) {
    const idle = spareBots(s, move, here.level) > 0;
    if (!out.why && spareBots(s, move, here.level) > 0) out.bot = pickBot(s, d, here.level, nose(d), mine);
    if (!out.bot && !out.why) stop(idle ? robotsCut(s, d) : robotsBusy(s, here.level));
  }
  out.ready = !out.why;
  const near = Math.min(...s.deck.bots.filter((b) => b.level === here.level && b.health > 0).map((b) => Math.abs(b.pose.x - here.x) + Math.abs(b.pose.y - here.y) * 0.5), 60);
  const botDist = out.bot ? pathLength(out.bot.path) : near;
  out.seconds = out.legs.length ? legSeconds(s, d, out.legs[0]!.length, ask.bot ? null : botDist) : 0;
  if (out.legs.length > 1) {
    const l = liftOf(s, out.via!), away = Math.abs(l.pos - here.level) * liftSeconds(l);
    const bot2 = Math.min(...s.deck.bots.filter((b) => b.level === target.level).map((b) => Math.abs(b.pose.x - LIFTS[l.id].x) + Math.abs(b.pose.y - LIFTS[l.id].y) * 0.5), 60);
    out.seconds += Math.max(0, away - out.seconds + TOW.uncouple) + 1.5 + liftSeconds(l) + legSeconds(s, { ...d, lashed: false, fold: 1, foldTarget: 1 }, out.legs[1]!.length, bot2);
  }
  return out;
}

/** Could it get there if everything that is moving were gone? */
export const reachable = (s: SimState, d: Drone, to: SpotId, from?: TripAsk['from'], shifted?: TripAsk['shifted']): boolean => !planTrip(s, d, { to, standing: true, move: moveOf(s, d.id), ...(from ? { from } : {}), ...(shifted ? { shifted } : {}) }).why;

const AUTO_KINDS = ['park', 'bay', 'heavy', 'pad'];
/** Free spots, nearest first. Catapults are never chosen automatically, the pad only for lifters. */
export function freeSpots(s: SimState, d: Drone, from: { x: number; y: number; level: 0 | 1 } = { x: d.pose.x, y: d.pose.y, level: d.level }): SpotId[] {
  const far = (id: SpotId): number => {
    const sp = spotDef(id); if (sp.level === from.level) return Math.abs(sp.x - from.x) + Math.abs(sp.y - from.y);
    return 60 + Math.min(...LIFT_IDS.filter((l) => !frameOf(d).big || LIFTS[l].big).map((l) => Math.abs(LIFTS[l].x - from.x) + Math.abs(LIFTS[l].y - from.y) + Math.abs(LIFTS[l].x - sp.x) + Math.abs(LIFTS[l].y - sp.y)));
  };
  return SPOTS.filter((sp) => AUTO_KINDS.includes(sp.kind) && (sp.kind !== 'pad' || frameOf(d).big) && !(d.place.kind === 'spot' && d.place.spot === sp.id) && spotFree(s, d, sp.id)).map((sp) => sp.id).sort((a, b) => far(a) - far(b) || (a < b ? -1 : 1));
}
/** Nearest free spot it can really be towed to. */
export function nearestFree(s: SimState, d: Drone, ok: (id: SpotId) => boolean = () => true, from?: TripAsk['from']): SpotId | null {
  for (const id of freeSpots(s, d, from)) if (ok(id) && reachable(s, d, id, from)) return id;
  return null;
}

/** One order that would let this trip start, if one airframe in the way can simply step aside. */
export function findFix(s: SimState, d: Drone, to: SpotId, why: Reason): Reason['fix'] | undefined {
  if (why.fix || (why.code !== 'blocked' && why.code !== 'taken')) return why.fix;
  const ids = why.refs.filter((r) => r.kind === 'drone'); if (ids.length !== 1) return undefined;
  const b = findDrone(s, ids[0]!.id as number); if (!b || b.id === d.id || b.place.kind !== 'spot' || b.phase === 'launch' || moveOf(s, b.id)) return undefined;
  if (why.code === 'blocked' && wide(b) && b.fold < 1 && !planTrip(s, { ...b, fold: 1, foldTarget: 1 }, { to, standing: true }).why && !planTrip(folded(s, b.id), d, { to, standing: true }).why) return { type: 'fold', drone: b.id, folded: true };
  if (planTrip(s, d, { to, standing: true, shifted: { id: b.id, spot: null } }).why) return undefined;
  let tries = 0;
  for (const spot of freeSpots(s, b)) {
    if (spot === to || ++tries > 3) continue;
    if (reachable(s, b, spot) && !planTrip(s, d, { to, standing: true, shifted: { id: b.id, spot } }).why) return { type: 'move', drone: b.id, to: spot };
  }
  return undefined;
}
const folded = (s: SimState, id: number): SimState => ({ ...s, drones: s.drones.map((d) => (d.id === id ? { ...d, fold: 1, foldTarget: 1 as const } : d)) });

// ---------------------------------------------------------------- preview

/** Everything a route depends on besides `deck.rev`, for things other systems change. */
export function outsideKey(s: SimState): string {
  const c = s.deck.strip.claim; let k = c ? `${c.by}${c.id}` : '-';
  for (const b of BULKHEADS) k += doorState(s, b.door);
  for (const h of s.deck.hazards) k += `h${h.id}`;
  for (const l of s.deck.lifts) k += l.health <= 0 ? 'x' : 'o';
  for (const b of s.deck.bots) k += b.health <= 0 ? 'x' : b.moveId === null ? '.' : 'm';
  // Who is coming in, and roughly when: a tow across the strip waits for that, and must look again when it changes.
  for (const d of s.drones) if (d.phase === 'launch') k += `l${d.id}`; else if (d.place.kind === 'air' && (d.cleared || d.phase === 'waveOff' || d.phase === 'bolter' || d.phase === 'final')) k += `c${d.id}${d.phase === 'marshal' ? '' : d.phase[0]}`;
  const next = nextFinalIn(s); if (next < 120) k += `n${Math.floor(next / 2)}`;
  return k + (Math.abs(s.ship.list) >= LIFT_LIST ? 'L' : '') + Object.keys(s.deck.closedSpots).length;
}
const doorState = (s: SimState, id: string): string => { for (const d of s.doors) if (d.id === id) return d.state === 'open' ? 'o' : 's'; return '?'; };

const cache = new WeakMap<SimState, { key: string; got: Map<string, MovePreview> }>();
export function previewMove(s: SimState, drone: number, to: SpotId, via?: LiftId): MovePreview {
  const key = `${s.deck.rev}|${outsideKey(s)}`; let c = cache.get(s);
  if (!c || c.key !== key) { c = { key, got: new Map() }; cache.set(s, c); }
  const k = `${drone}>${to}/${via ?? ''}`; let p = c.got.get(k);
  if (!p) { p = previewNow(s, drone, to, via ?? null); c.got.set(k, p); }
  return p;
}
const refuse = (why: Reason): MovePreview => ({ ok: false, why, legs: [], via: null, seconds: 0, blockers: why.refs, foulsStrip: false });
export function moveRefusal(s: SimState, d: Drone | null, to: SpotId, via: LiftId | null): Reason | null {
  if (!d) return reason('noDrone', 'No such airframe', []);
  const k = d.place.kind;
  if (k === 'gone') return reason('gone', `${d.tail} is gone`, [droneRef(d.id)]);
  if (k === 'air') return reason('flying', `${d.tail} is in the air`, [droneRef(d.id)], hasSpot(to) ? { fix: { type: 'recoverTo', drone: d.id, to } } : {});
  if (k === 'wreck') return reason('wreck', `${d.tail} is a wreck. It has to be cleared off the deck`, [droneRef(d.id)]);
  if (d.phase === 'launch') return busyText(s, d);
  const r = spotRefusal(s, d, to, via); if (r) return r;
  if (d.place.kind === 'spot' && d.place.spot === to && !moveOf(s, d.id)) return reason('already', `${d.tail} is already on ${spotDef(to).name}`, [droneRef(d.id), spotRef(to)]);
  return swapRefusal(s, d, to);
}
/** Following "who wants the spot of whom" back to this drone means a swap, and a swap needs one spare spot. */
function swapRefusal(s: SimState, d: Drone, to: SpotId): Reason | null {
  let at: Drone | null = occupant(s, to), n = 0; const seen: Drone[] = [];
  while (at && at.id !== d.id && n++ < 40) { seen.push(at); const m = moveOf(s, at.id); if (!m || granted(m)) return null; at = occupant(s, m.to); }
  if (!at || at.id !== d.id || !seen.length) return null;
  for (const x of [d, ...seen]) if (nearestFree(s, x)) return null;
  return reason('noSwapRoom', `${list([d.tail, ...seen.map((x) => x.tail)])} want each other's spots and there is no spare one to swap through`, [droneRef(d.id), ...seen.map((x) => droneRef(x.id))]);
}
function previewNow(s: SimState, drone: number, to: SpotId, via: LiftId | null): MovePreview {
  const d = findDrone(s, drone), no = moveRefusal(s, d, to, via); if (no || !d) return refuse(no!);
  const m = moveOf(s, drone), t = planTrip(s, d, { to, via, move: m, bot: m && m.phase === 'towing' && m.bot !== null ? s.deck.bots.find((b) => b.id === m.bot) ?? null : null });
  let why = t.why; if (why) { const fix = findFix(s, d, to, why); if (fix) why = { ...why, fix }; }
  return { ok: true, why, legs: t.legs, via: t.via, seconds: Math.round(t.seconds * 10) / 10, blockers: t.blockers, foulsStrip: t.foulsStrip };
}

// ---------------------------------------------------------------- recoveries

const STOP = ((): Vec2 => { const dx = STRIP.to.x - STRIP.from.x, dy = STRIP.to.y - STRIP.from.y, l = Math.sqrt(dx * dx + dy * dy); return { x: STRIP.from.x + (dx / l) * STRIP.stop, y: STRIP.from.y + (dy / l) * STRIP.stop }; })();
/** Best place for a lander: the one the player picked if it still works, else close by, chargers first. */
export function pickRecovery(s: SimState, d: Drone, avoid: SpotId | null = null): SpotId | null {
  const from = d.place.kind === 'strip' ? { x: d.pose.x, y: d.pose.y, level: 0 as const } : { ...STOP, level: 0 as const };
  if (frameOf(d).vertical) return spotFree(s, d, 'PAD') ? 'PAD' : null;
  const wish = d.recoverTo; if (wish && wish !== avoid && spotFree(s, d, wish) && reachable(s, d, wish, from)) return wish;
  const list = freeSpots(s, d, from).filter((id) => id !== avoid), chargers = d.battery < 0.95 ? list.filter((id) => spotDef(id).charger && spotDef(id).level === 0) : [];
  for (const id of [...chargers, ...list]) if (reachable(s, d, id, from)) return id;
  return null;
}
