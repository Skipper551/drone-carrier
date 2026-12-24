import { convexOverlap, placePoly, polyRadius, segPoly, type Poly } from '../../core/geom.ts';
import { shipToWorld, wrapTau, worldToShip } from '../../core/math.ts';
import { reason } from '../../core/log.ts';
import { frameOf, onBoard, spotDef } from '../../core/state.ts';
import { QUEUE } from '../../data/deck.ts';
import { BULKHEADS, DECK, HANGAR_DROP, STRIP } from '../../data/layout.ts';
import type { Drone, DronePlace, Move, Reason, Ref, SimState, SpotId, Vec2 } from '../../types.ts';
import { rest, touchesStrip } from './grid.ts';
import { hasCorridor, hull, lanePoly, stripExtra, wide } from './obstacles.ts';
import { newMove, startMove } from './moves.ts';
import { moveOf, pickRecovery } from './trip.ts';

export { previewMove, nearestFree, spotFree, spotHolder, towPace } from './trip.ts';

/** Outline of a parked or rolling airframe on its deck, ship frame. */
export function footprint(d: Drone): Poly {
  const a = frameOf(d); return placePoly(d.fold < 0.5 ? a.spread : a.parked, d.pose.x, d.pose.y, d.pose.h);
}
/** Radius that clears the airframe in any direction, used for towing. */
export function sweepRadius(d: Drone): number { const a = frameOf(d); return polyRadius(d.fold < 0.5 ? a.spread : a.parked); }

export function occupantOf(s: SimState, spot: SpotId): Drone | null {
  for (const d of s.drones) if (d.place.kind === 'spot' && d.place.spot === spot) return d;
  return null;
}

/** The only writer of drone.place. */
export function setPlace(s: SimState, d: Drone, p: DronePlace): void {
  d.place = p; s.deck.rev++;
  if (p.kind === 'spot') { const sp = spotDef(p.spot); if (sp.kind !== 'lift') { d.level = sp.level; d.pose.z = sp.level === 1 ? -HANGAR_DROP : 0; } }
  if (p.kind !== 'spot') d.lashed = false;
  if (p.kind === 'air' || p.kind === 'gone') { d.level = 0; d.charge = 0; d.chargeRate = 0; d.job = null; }
}

/** Strip corridor for a given span: any footprint inside makes the strip foul. */
export function stripZone(span: number): Poly { return segPoly(STRIP.from, STRIP.to, Math.max(STRIP.width, span + 2) / 2, 0); }
/** What is fouling the strip for an aircraft of this span, ignoring one drone: airframes, tow corridors and hazards. */
export function stripFoul(s: SimState, span = STRIP.width, except = -1): Ref[] {
  const out: Ref[] = []; let zone: Poly | null = null;
  for (const d of s.drones) {
    if (d.id === except || !onBoard(d) || d.level !== 0 || d.frame !== 'ship') continue;
    // Most of the deck is nowhere near it. Distance from the centre line settles those at once.
    if (Math.abs(stripOffset(d.pose.x, d.pose.y)) > (Math.max(STRIP.width, span + 2) / 2) + 9.5) continue;
    zone ??= stripZone(span); if (convexOverlap(footprint(d), zone)) out.push({ kind: 'drone', id: d.id });
  }
  const extra = stripExtra(span);
  for (const m of s.deck.moves) if (m.drone !== except && hasCorridor(m) && m.legs[m.leg]?.level === 0 && !out.some((r) => r.id === m.drone) && touchesStrip(rest(m.legs[m.leg]!.path, m.dist), m.radius, extra)) out.push({ kind: 'drone', id: m.drone });
  for (const h of s.deck.hazards) if (h.level === 0 && Math.abs(stripOffset(h.x, h.y)) < h.r + STRIP.width / 2 && h.x < STRIP.to.x + h.r) out.push(h.ref ?? { kind: 'env', id: h.kind });
  return out;
}
const SL = Math.sqrt((STRIP.to.x - STRIP.from.x) * (STRIP.to.x - STRIP.from.x) + (STRIP.to.y - STRIP.from.y) * (STRIP.to.y - STRIP.from.y));
/** Sideways distance from the strip's centre line, positive to starboard. */
export function stripOffset(x: number, y: number): number { return ((STRIP.to.x - STRIP.from.x) * (y - STRIP.from.y) - (STRIP.to.y - STRIP.from.y) * (x - STRIP.from.x)) / SL; }

/** Tows that are rolling, or about to, within this distance of the middle of the pad. */
export function padTraffic(s: SimState, r: number, except: number): Ref[] {
  const p = spotDef('PAD'), out: Ref[] = [];
  for (const m of s.deck.moves) {
    const leg = m.legs[m.leg]; if (m.drone === except || !leg || leg.level !== 0 || !hasCorridor(m)) continue; const path = rest(leg.path, m.dist);
    for (let i = 0; i < path.length; i++) {
      const a = path[i]!, b = path[i + 1] ?? a, dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, k = l > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0, x = a.x + dx * k - p.x, y = a.y + dy * k - p.y;
      if (x * x + y * y < (r + m.radius) * (r + m.radius)) { out.push({ kind: 'drone', id: m.drone }); break; }
    }
  }
  return out;
}
/** Deck swept by a catapult launch at this span. */
export const launchZone = lanePoly;
/** What stops a launch from this catapult on the deck side: things in the lane, tows about to cross, wings still folded. */
export function launchLane(s: SimState, d: Drone, cat: 'C1' | 'C2'): Reason[] {
  const out: Reason[] = [], a = frameOf(d), zone = lanePoly(cat, a.span), name = spotDef(cat).name;
  if (a.folds && d.fold > 0) out.push(reason('wings', `${d.tail} still has its wings folded`, [{ kind: 'drone', id: d.id }], { actual: 1 - d.fold, limit: 1, fix: { type: 'fold', drone: d.id, folded: false } }));
  const own = moveOf(s, d.id); if (own && own.phase !== 'waiting') out.push(own.to === cat ? reason('towed', `${d.tail} is on its way to ${name}`, [{ kind: 'drone', id: d.id }]) : reason('towed', `${d.tail} is being towed away`, [{ kind: 'drone', id: d.id }], { fix: { type: 'cancel', drone: d.id } }));
  for (const o of s.drones) if (o.id !== d.id && onBoard(o) && o.level === 0 && o.place.kind !== 'tow' && convexOverlap(hull(o), zone)) {
    out.push(reason('lane', a.span > 12 && !convexOverlap(hull(o), lanePoly(cat, 6)) ? `${o.tail} is too close to ${name}, ${d.tail} would clip it with a wing` : `${o.tail} is parked in the way of ${name}`, [{ kind: 'drone', id: o.id }]));
  }
  for (const m of s.deck.moves) if (m.drone !== d.id && hasCorridor(m) && m.legs[m.leg]?.level === 0 && corridorMeets(m, zone)) {
    const o = s.drones.find((x) => x.id === m.drone); out.push(reason('laneTow', `${o?.tail ?? 'An airframe'} is being towed across ${name}`, [{ kind: 'drone', id: m.drone }]));
  }
  return out;
}
/** Would the rest of this tow sweep through the zone, with some room to spare? */
export function corridorMeets(m: Move, zone: Poly, spare = 0): boolean {
  const p = rest(m.legs[m.leg]!.path, m.dist);
  for (let i = 0; i < Math.max(1, p.length - 1); i++) if (convexOverlap(segPoly(p[i]!, p[Math.min(i + 1, p.length - 1)]!, m.radius + spare, m.radius + spare), zone)) return true;
  return false;
}
/** A granted tow still has to pass this hangar bulkhead, so it must stay open. */
export function towThrough(s: SimState, door: string): Move | null {
  const b = BULKHEADS.find((x) => x.door === door); if (!b) return null;
  for (const m of s.deck.moves) {
    if (hasCorridor(m) && m.legs[m.leg]?.level === 1 && rest(m.legs[m.leg]!.path, m.dist).some((p, i, a) => Math.abs(p.x - b.x) < m.radius || (i > 0 && (p.x - b.x) * (a[i - 1]!.x - b.x) < 0))) return m;
  }
  return null;
}

export function claimStrip(s: SimState, by: 'land' | 'tow', id: number): boolean {
  const c = s.deck.strip.claim; if (c && (c.by !== by || c.id !== id)) return false;
  if (by === 'land') { const d = s.drones.find((x) => x.id === id), extra = d ? stripExtra(frameOf(d).span) : 0; for (const m of s.deck.moves) if (m.drone !== id && hasCorridor(m) && m.legs[m.leg]?.level === 0 && touchesStrip(rest(m.legs[m.leg]!.path, m.dist), m.radius, extra)) return false; }
  if (!c) s.deck.rev++; s.deck.strip.claim = { by, id }; return true;
}
export function releaseStrip(s: SimState, id: number): void { if (s.deck.strip.claim?.id === id) { s.deck.strip.claim = null; s.deck.rev++; } }

/** Change frames without a jump: the previous pose is converted too. World heights are above the sea, ship heights above the deck. */
export function toWorldFrame(s: SimState, d: Drone): void {
  if (d.frame === 'world') return; const p = d.pose, S = s.ship;
  const a = shipToWorld(p.x, p.y, S.x, S.y, S.heading), b = shipToWorld(p.px, p.py, S.px, S.py, S.pheading);
  d.pose = { x: a.x, y: a.y, z: p.z + DECK.height, h: wrapTau(p.h + S.heading), px: b.x, py: b.y, pz: p.pz + DECK.height, ph: wrapTau(p.ph + S.pheading) }; d.frame = 'world';
}
export function toShipFrame(s: SimState, d: Drone): void {
  if (d.frame === 'ship') return; const p = d.pose, S = s.ship;
  const a = worldToShip(p.x, p.y, S.x, S.y, S.heading), b = worldToShip(p.px, p.py, S.px, S.py, S.pheading);
  d.pose = { x: a.x, y: a.y, z: p.z - DECK.height, h: wrapTau(p.h - S.heading), px: b.x, py: b.y, pz: p.pz - DECK.height, ph: wrapTau(p.ph - S.pheading) }; d.frame = 'ship';
}
export function stripPoint(along: number, off = 0): Vec2 {
  const dx = STRIP.to.x - STRIP.from.x, dy = STRIP.to.y - STRIP.from.y, l = Math.sqrt(dx * dx + dy * dy), ux = dx / l, uy = dy / l;
  return { x: STRIP.from.x + ux * along - uy * off, y: STRIP.from.y + uy * along + ux * off };
}

// ---- tows -------------------------------------------------------------------------------------

/** The remaining path of a move on its present leg, for drawing: current position first. */
export function routeOf(s: SimState, m: Move): Vec2[] {
  const leg = m.legs[m.leg]; if (!leg) return []; const p = m.phase === 'towing' || m.phase === 'uncoupling' ? rest(leg.path, m.dist) : leg.path;
  void s; return p.map((v) => ({ x: v.x, y: v.y }));
}
/** Hold a spot for a lander, reachable from where it will stop. */
export function reserveRecovery(s: SimState, d: Drone): { spot: SpotId } | Reason {
  const spot = pickRecovery(s, d);
  if (!spot) return reason('noRecovery', frameOf(d).vertical ? 'The pad is taken' : `There is no free spot to put ${d.tail}`, frameOf(d).vertical ? [{ kind: 'spot', id: 'PAD' }] : [{ kind: 'strip', id: 'strip' }]);
  if (d.recoverTo !== spot) { d.recoverTo = spot; s.deck.rev++; } return { spot };
}
/** Tow a drone that has just stopped on the strip to its reserved spot, ahead of everybody else. */
export function clearFromStrip(s: SimState, d: Drone): void {
  if (frameOf(d).folds) d.foldTarget = 1;
  if (!s.deck.strip.claim) s.deck.strip.claim = { by: 'land', id: d.id };
  const to = pickRecovery(s, d) ?? d.recoverTo; s.deck.rev++; if (!to) return;
  d.recoverTo = to; const m = moveOf(s, d.id), why = d.cause?.by === 'auto' ? d.cause : { by: 'auto' as const, why: 'clear the strip' };
  if (m) startMove(s, d, to, null, why, QUEUE.priority.strip); else newMove(s, d, to, null, why, QUEUE.priority.strip);
}
export { wide as wingsOut };
export { chargeSpeed, repairSeconds, spreadRefusal, workRate } from './work.ts';
export { planWhy } from './plans.ts';
