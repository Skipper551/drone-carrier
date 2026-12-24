import { convexOverlap, placePoly, polyRadius, segPoly, type Poly } from '../../core/geom.ts';
import { cos, shipToWorld, sin, wrapTau, worldToShip } from '../../core/math.ts';
import { reason } from '../../core/log.ts';
import { frameOf, onBoard, spotDef } from '../../core/state.ts';
import { CATS, DECK, STRIP } from '../../data/layout.ts';
import type { Drone, DronePlace, LiftId, Move, Reason, Ref, SimState, SpotId, Vec2 } from '../../types.ts';
import type { MovePreview } from '../../queries.ts';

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
  if (p.kind === 'spot') { const sp = spotDef(p.spot); d.level = sp.kind === 'lift' ? d.level : sp.level; }
  if (p.kind !== 'spot') d.lashed = false;
  if (p.kind === 'air' || p.kind === 'gone') { d.level = 0; d.charge = 0; d.chargeRate = 0; d.job = null; }
}

/** Strip corridor for a given span: any footprint inside makes the strip foul. */
export function stripZone(span: number): Poly { return segPoly(STRIP.from, STRIP.to, Math.max(STRIP.width, span + 2) / 2, 0); }
/** What is fouling the strip for an aircraft of this span, ignoring one drone. */
export function stripFoul(s: SimState, span = STRIP.width, except = -1): Ref[] {
  const zone = stripZone(span), out: Ref[] = [];
  for (const d of s.drones) if (d.id !== except && onBoard(d) && d.level === 0 && convexOverlap(footprint(d), zone)) out.push({ kind: 'drone', id: d.id });
  return out;
}
/** Deck swept by a catapult launch at this span. */
export function launchZone(cat: 'C1' | 'C2', span: number): Poly { const c = CATS[cat]; return segPoly(c.from, c.to, Math.max(c.width, span + 1) / 2, 6); }

export function claimStrip(s: SimState, by: 'land' | 'tow', id: number): boolean {
  const c = s.deck.strip.claim; if (c && (c.by !== by || c.id !== id)) return false;
  s.deck.strip.claim = { by, id }; return true;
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
void sin; void cos;

// ---- filled in by the deck system -------------------------------------------------------------

export function previewMove(_s: SimState, _drone: number, _to: SpotId, _via?: LiftId): MovePreview {
  return { ok: false, why: reason('unbuilt', 'Tow robots are not running yet'), legs: [], via: null, seconds: 0, blockers: [], foulsStrip: false };
}
/** The remaining path of a move, for drawing: current position first. */
export function routeOf(_s: SimState, _m: Move): Vec2[] { return []; }
/** Hold a spot for a lander, reachable from where it will stop. */
export function reserveRecovery(_s: SimState, _d: Drone): { spot: SpotId } | Reason { return reason('unbuilt', 'No spot can be reserved yet'); }
/** Start towing a drone that has just stopped on the strip to its reserved spot. */
export function clearFromStrip(_s: SimState, _d: Drone): void {}
