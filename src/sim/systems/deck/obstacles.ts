/** What is in the way, for one airframe at one moment. Reads the state, never changes it. */
import { polyRadius, rectPoly, segPoly, type Poly, placePoly } from '../../core/geom.ts';
import { frameOf, onBoard, spotDef } from '../../core/state.ts';
import { COST, QUEUE, TOW } from '../../data/deck.ts';
import { AIRFRAMES } from '../../data/airframes.ts';
import { BULKHEADS, CATS, HANGAR, LIFTS, STRIP } from '../../data/layout.ts';
import type { Drone, DroneTypeId, LiftId, Move, MoveLeg, Ref, SimState, SpotId, Vec2 } from '../../types.ts';
import { BASE, discStamp, lay, LIFT_STAMP, N, pathStamp, polyStamp, rest, STRIP_DIST, type Stamp } from './grid.ts';

export type ObstacleKind = 'drone' | 'move' | 'lift' | 'door' | 'hazard' | 'cat' | 'strip';
export interface Obstacle { kind: ObstacleKind; ref: Ref; stamp: Stamp }

const RADIUS = {} as Record<DroneTypeId, number>;
for (const k of Object.keys(AIRFRAMES) as DroneTypeId[]) RADIUS[k] = polyRadius(AIRFRAMES[k].parked);
/** Radius an airframe sweeps under tow. Wings are always folded first. */
export const towRadius = (d: Drone): number => RADIUS[d.type];

/** Granted moves hold their claims, waiting ones hold nothing. */
export const granted = (m: Move): boolean => m.phase !== 'waiting';
/** Rolling, or about to: these phases own a corridor. */
export const hasCorridor = (m: Move): boolean => m.phase === 'botTravel' || m.phase === 'coupling' || m.phase === 'towing' || m.phase === 'uncoupling';
/** Queue order: priority, then who asked first. */
export const ahead = (a: Move, b: Move): boolean => a.priority !== b.priority ? a.priority > b.priority : a.createdAt !== b.createdAt ? a.createdAt < b.createdAt : a.id < b.id;
export function queue(s: SimState): Move[] { return s.deck.moves.filter((m) => m.phase === 'waiting').sort((a, b) => (ahead(a, b) ? -1 : 1)); }

/** Wings open, opening, or not yet closed enough to pass. */
export function wide(d: Drone): boolean { return frameOf(d).folds && (d.fold < 0.5 || d.foldTarget === 0); }
/** The outline others must keep clear of. */
export function hull(d: Drone, x = d.pose.x, y = d.pose.y, h = d.pose.h): Poly { const a = frameOf(d); return placePoly(wide(d) ? a.spread : a.parked, x, y, h); }

const shapes = new Map<string, Stamp>();
function droneStamp(d: Drone, x: number, y: number, h: number): Stamp {
  const loose = d.place.kind === 'loose', key = `${d.type}${wide(d) ? 'w' : loose ? 'o' : 'p'}|${x}|${y}|${h}`;
  let st = shapes.get(key);
  if (!st) {
    if (shapes.size > 1500) shapes.clear();
    // A stranded airframe keeps the room it needs to be picked up again.
    st = loose ? discStamp(x, y, polyRadius(wide(d) ? frameOf(d).spread : frameOf(d).parked)) : polyStamp(hull(d, x, y, h)); shapes.set(key, st);
  }
  return st;
}

const corridors = new WeakMap<readonly Vec2[], { from: number; r: number; stamp: Stamp }>();
function corridorStamp(path: readonly Vec2[], from: number, r: number): Stamp {
  const c = corridors.get(path); if (c && c.from === from && c.r === r) return c.stamp;
  const stamp = pathStamp(rest(path, from), r); corridors.set(path, { from, r, stamp }); return stamp;
}
/** The corridor behind a tow is given back in steps, so it only changes now and then. */
export const heldFrom = (m: Move): number => Math.floor(m.dist / TOW.release) * TOW.release;

const PASSING = ['traffic', 'strip', 'robots'];
/** Only waiting for things that end by themselves, not for somebody who is parked in the way. */
const willEnd = (m: Move): boolean => !m.why || PASSING.includes(m.why.code);
/** Standing on a platform that is flush with the deck it has to roll off on. */
export const atDoorstep = (s: SimState, m: Move): boolean => { if (m.phase !== 'liftWait') return false; for (const l of s.deck.lifts) if (l.id === m.legs[0]!.to) return l.pos === spotDef(m.to).level; return false; };
/**
 * Routes that others may not cross although nobody is rolling on them yet. An airframe on a lift
 * goes before anybody still parked, because it holds the lift. And after a long wait the head of
 * the queue gets a claim too, or a lifter could wait for ever behind a stream of small tows.
 */
export function claimedRoutes(s: SimState): { m: Move; leg: MoveLeg }[] {
  let head: Move | null = null; const out: { m: Move; leg: MoveLeg }[] = [];
  for (const m of s.deck.moves) {
    if (m.phase === 'waiting') { if (!head || ahead(m, head)) head = m; } else if (m.legs.length > 1 && m.legs[1]!.to === m.to && willEnd(m) && atDoorstep(s, m)) out.push({ m, leg: m.legs[1]! });
  }
  if (head && head.waited >= QUEUE.starve && head.legs.length > 0 && head.why && willEnd(head)) out.push({ m: head, leg: head.legs[0]! });
  return out;
}
/** Does this waiting move have to respect that claim? Landed airframes on the strip never do. */
export const yields = (q: Move | null, to: Move): boolean => !q || (q !== to && q.phase === 'waiting' && q.priority < QUEUE.priority.strip && (to.phase !== 'waiting' || ahead(to, q)));

const doorStamps: Record<string, Stamp> = {};
for (const b of BULKHEADS) doorStamps[b.door] = polyStamp(rectPoly(b.x - 0.1, HANGAR.y0, b.x + 0.1, HANGAR.y1));
export const doorShut = (s: SimState, id: string): boolean => { for (const d of s.doors) if (d.id === id) return d.state !== 'open'; return false; };

const laneStamps = new Map<string, Stamp>();
/** Deck swept by a launch at this span. */
export function laneStamp(cat: 'C1' | 'C2', span: number): Stamp {
  const key = cat + span; let st = laneStamps.get(key);
  if (!st) { st = polyStamp(lanePoly(cat, span)); laneStamps.set(key, st); } return st;
}
export function lanePoly(cat: 'C1' | 'C2', span: number): Poly { const c = CATS[cat]; return segPoly(c.from, c.to, Math.max(c.width, span + 1) / 2, 6); }

/** Extra width on each side of the painted strip for a wide lander. */
export const stripExtra = (span: number): number => Math.max(0, (span + 2 - STRIP.width) / 2);
const stripStamps = new Map<number, Stamp>();
function stripStamp(extra: number): Stamp {
  let st = stripStamps.get(extra);
  if (!st) { const cells: number[] = [], d: number[] = []; for (let c = 0; c < N; c++) { cells.push(c); d.push(STRIP_DIST[c]! - extra); } st = { cells, d }; stripStamps.set(extra, st); }
  return st;
}

export interface Look {
  /** Who is moving, and under which move. */
  d: Drone; move: Move | null;
  level: 0 | 1;
  /** Lifts this leg rolls onto or off. All others are solid: a platform is only ever used on purpose. */
  lifts: (LiftId | null)[];
  /** Count other tows too, or only what stands still? */
  traffic: boolean;
  /** Treat the strip as solid, widened by this much. */
  strip: number | null;
  /** Imagine this airframe parked somewhere else, or not there at all. */
  shifted?: { id: number; spot: SpotId | null } | null;
}

const landingOnPad = (d: Drone): boolean => d.place.kind === 'air' && AIRFRAMES[d.type].vertical && (d.phase === 'final' || (d.phase === 'hover' && d.leg === 1));
export function obstacles(s: SimState, q: Look): Obstacle[] {
  const out: Obstacle[] = [], lv = q.level;
  for (const d of s.drones) {
    if (d.id === q.d.id || !onBoard(d) || d.place.kind === 'tow') continue;
    const away = q.shifted && q.shifted.id === d.id ? q.shifted : null; if (away && !away.spot) continue;
    const sh = away ? spotDef(away.spot!) : null;
    if ((sh ? sh.level : d.level) !== lv) continue;
    out.push({ kind: 'drone', ref: { kind: 'drone', id: d.id }, stamp: sh ? droneStamp(d, sh.x, sh.y, sh.h) : droneStamp(d, d.pose.x, d.pose.y, d.pose.h) });
    if (lv === 0 && !sh && d.phase === 'launch' && d.place.kind === 'spot' && (d.place.spot === 'C1' || d.place.spot === 'C2')) out.push({ kind: 'cat', ref: { kind: 'cat', id: d.place.spot }, stamp: laneStamp(d.place.spot, frameOf(d).span) });
  }
  if (q.traffic) {
    for (const m of s.deck.moves) if (m !== q.move && hasCorridor(m) && m.legs[m.leg]?.level === lv) out.push({ kind: 'move', ref: { kind: 'move', id: m.id }, stamp: corridorStamp(m.legs[m.leg]!.path, heldFrom(m), m.radius) });
    // A lifter coming down on the pad needs it as much as one that stands there.
    if (lv === 0) for (const d of s.drones) if (d.id !== q.d.id && landingOnPad(d)) { const p = spotDef('PAD'); out.push({ kind: 'hazard', ref: { kind: 'drone', id: d.id }, stamp: polyStamp(hull(d, p.x, p.y, p.h)) }); }
    for (const c of claimedRoutes(s)) if (c.leg.level === lv && c.m.drone !== q.d.id && yields(q.move, c.m)) out.push({ kind: 'move', ref: { kind: 'move', id: c.m.id }, stamp: corridorStamp(c.leg.path, 0, c.m.radius) });
  }
  for (const id of Object.keys(LIFTS) as LiftId[]) if (!q.lifts.includes(id)) out.push({ kind: 'lift', ref: { kind: 'lift', id }, stamp: LIFT_STAMP[id] });
  if (lv === 1) for (const b of BULKHEADS) if (doorShut(s, b.door)) out.push({ kind: 'door', ref: { kind: 'door', id: b.door }, stamp: doorStamps[b.door]! });
  for (const h of s.deck.hazards) if (h.level === lv) out.push({ kind: 'hazard', ref: h.ref ?? { kind: 'env', id: h.kind }, stamp: discStamp(h.x, h.y, h.r) });
  if (lv === 0 && q.strip !== null) out.push({ kind: 'strip', ref: { kind: 'strip', id: 'strip' }, stamp: stripStamp(q.strip) });
  return out;
}

const clearBuf = new Float64Array(N), softBuf = new Float64Array(N);
/** Clearance everywhere with these obstacles. The buffer is reused by the next call. */
export function clearance(level: 0 | 1, obs: readonly Obstacle[]): Float64Array { clearBuf.set(BASE[level]); for (const o of obs) lay(clearBuf, o.stamp); return clearBuf; }

/** Can never be asked to step aside: walls, and platforms. */
const fixed = (o: Obstacle): boolean => o.kind === 'lift';
/** Fixed things solid, everything else merely expensive: the search then crosses as few of them as it can. */
export function softened(level: 0 | 1, obs: readonly Obstacle[], need: number): { clear: Float64Array; soft: Float64Array } {
  softBuf.fill(0); clearBuf.set(BASE[level]);
  for (const o of obs) {
    if (fixed(o)) { lay(clearBuf, o.stamp); continue; }
    const per = COST.blocker[o.kind as keyof typeof COST.blocker] / 12, { cells, d } = o.stamp;
    for (let k = 0; k < cells.length; k++) if (d[k]! < need) softBuf[cells[k]!] = softBuf[cells[k]!]! + per;
  }
  return { clear: clearBuf, soft: softBuf };
}
const mark = new Uint8Array(N);
/** Which obstacles a route runs into. */
export function hits(obs: readonly Obstacle[], cells: readonly number[], need: number): Obstacle[] {
  for (const c of cells) mark[c] = 1;
  const out: Obstacle[] = [];
  for (const o of obs) { if (fixed(o)) continue; const st = o.stamp; for (let k = 0; k < st.cells.length; k++) if (mark[st.cells[k]!] && st.d[k]! < need) { out.push(o); break; } }
  for (const c of cells) mark[c] = 0;
  return out;
}
