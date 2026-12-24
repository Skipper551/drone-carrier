import type { Drone, LiftId, Move, OrderSource, Ref, Vec2 } from '../../../sim/index.ts';
import { findDrone, q, spotDef } from '../../../sim/index.ts';
import { AIR } from '../../../sim/data/flight.ts';
import { CATS, LIFTS, STRIP } from '../../../sim/data/layout.ts';
import type { HoloBatch } from '../batch.ts';
import { clamp, flagAt, fromShip, halfLen, halfSpan, lerp, lerpPose, onStrip, ready, ruleLit, sameRef, shipHeading, STRIP_ANGLE, STRIP_N, STRIP_U, type Ctx } from '../ctx.ts';
import { drawAirframe } from '../silhouettes.ts';
import { C } from '../theme.ts';
import { plug, route } from './deck.ts';

/** Where one drone is on the sheet this frame. Picking and drawing share it. */
export interface Placed { id: number; x: number; y: number; h: number; s: number; a: number; level: 0 | 1; /** Sheet position of the label's top centre. */ lx: number; ly: number; air: boolean; z: number }

/**
 * The approach is a kilometre long and there are about 120 pixels aft of the stern, so distance
 * astern is squeezed: true scale at the stern, more and more compressed further out.
 */
export function approachPoint(c: Ctx, along: number, off: number): Vec2 {
  const v = c.V[0], e = onStrip(0), ex = v.x + e.x * v.s, ey = v.y + e.y * v.s;
  if (along >= 0) { const p = onStrip(along, off); return { x: v.x + p.x * v.s, y: v.y + p.y * v.s }; }
  const room = Math.max(40, Math.min(130, ex - c.L.main.x + (c.L.compact ? 0 : c.L.stack.w + 4))), d0 = room / (v.s * 5.3), f = (room * Math.log(1 + -along / d0)) / Math.log(1 + 1000 / d0);
  const side = off * v.s * Math.min(1, 60 / (60 + -along));
  return { x: ex - STRIP_U.x * f + STRIP_N.x * side, y: ey - STRIP_U.y * f + STRIP_N.y * side };
}

export function placeDrones(c: Ctx, out: Map<number, Placed[]>): void {
  out.clear();
  for (const d of c.s.drones) {
    const list: Placed[] = []; const p = lerpPose(d.pose, c.alpha);
    const push = (level: 0 | 1, x: number, y: number, h: number, a: number, air = false, k = 1): void => { const v = c.V[level]; list.push({ id: d.id, x, y, h, s: v.s * k, a: a * v.a, level, lx: 0, ly: 0, air, z: p.z }); };
    if (d.place.kind === 'gone') continue;
    if (d.place.kind === 'air' || d.frame === 'world') {
      const r = d.frame === 'world' ? fromShip(c, p.x, p.y) : { x: p.x, y: p.y }, h = d.frame === 'world' ? p.h - shipHeading(c) : p.h, rx = r.x - STRIP.from.x, ry = r.y - STRIP.from.y, along = rx * STRIP_U.x + ry * STRIP_U.y, off = rx * STRIP_N.x + ry * STRIP_N.y;
      if ((d.phase === 'final' || d.phase === 'rollout') && along > -1000 && along < 130 && Math.abs(off) < 90) { const q0 = approachPoint(c, along, off); push(0, q0.x, q0.y, h, 1, true); }
      else if (r.x > -100 && r.x < 125 && Math.abs(r.y) < 60 && p.z < 90) { const v = c.V[0], fade = clamp((118 - r.x) / 26, 0, 1); push(0, v.x + r.x * v.s, v.y + r.y * v.s, h, fade, true); }
      if (list.length) out.set(d.id, list); continue;
    }
    // On a moving lift the airframe sinks away on one deck and comes up on the other.
    const lift = ridingLift(c, d);
    if (lift) {
      const pos = lerp(lift.ppos, lift.pos, c.alpha), g = LIFTS[lift.id];
      if (pos < 0.98) { const v = c.V[0]; push(0, v.x + (g.x + p.x - g.x) * v.s, v.y + p.y * v.s, p.h, 1 - pos * 0.9, false, 1 - 0.16 * pos); }
      if (pos > 0.02) { const v = c.V[1]; push(1, v.x + p.x * v.s, v.y + p.y * v.s, p.h, 0.1 + pos * 0.9); }
      if (pos > 0.5) list.reverse();
    } else { const v = c.V[d.level]; push(d.level, v.x + p.x * v.s, v.y + p.y * v.s, p.h, 1); }
    out.set(d.id, list);
  }
}
function ridingLift(c: Ctx, d: Drone): { id: LiftId; pos: number; ppos: number } | null {
  if (d.place.kind === 'tow') { const m = c.s.deck.moves.find((x) => x.drone === d.id); if (m?.phase === 'liftRide') { const id = m.via; return c.s.deck.lifts.find((l) => l.id === id) ?? null; } }
  if (d.place.kind === 'spot') { const spot = d.place.spot; return c.s.deck.lifts.find((l) => l.id === spot && l.pos > 0.02 && l.pos < 0.98) ?? null; }
  return null;
}

export const moveOf = (c: Ctx, id: number): Move | null => c.s.deck.moves.find((m) => m.drone === id) ?? null;
export const granted = (m: Move): boolean => m.phase !== 'waiting';

/** Trips in progress and trips that are waiting, drawn under the airframes. */
export function routes(c: Ctx): void {
  const { b, s, act } = c;
  for (const m of s.deck.moves) {
    const d = findDrone(s, m.drone); if (!d) continue; const strong = act.lit({ kind: 'drone', id: m.drone }), held = granted(m) && !act.isQueued(m.drone);
    let legs = m.legs.slice(m.leg); const rest = q.routeOf(s, m);
    if (held && rest.length > 1 && legs[0]) legs = [{ ...legs[0], path: rest }, ...legs.slice(1)];
    b.lum = strong ? 1 : Math.max(c.V[0].lum, 0.8); route(c, legs, m.radius, { held, strong, via: m.via }); b.lum = 1;
    const t = spotDef(m.to), v = c.V[t.level]; ghost(c, d, v.x + t.x * v.s, v.y + t.y * v.s, t.h, v.s, strong ? 0.75 : 0.4);
    if (strong || act.isQueued(m.drone)) for (const r of m.blockers) blocker(c, r.kind === 'drone' ? Number(r.id) : -1);
    // The line from a stuck airframe to whatever is in its way is always there: it is one of the four questions.
    if (!granted(m) && m.blockers.length) { const p = act.placed.get(m.drone)?.[0], r = m.blockers.find((x) => x.kind === 'drone'), o = r ? act.placed.get(Number(r.id))?.[0] : null; if (p && o) { b.dashed([{ x: p.x, y: p.y }, { x: o.x, y: o.y }], 1.5, C.caution, 0.9, 4, 4); blocker(c, Number(r!.id)); } }
  }
}
/** Footprint at a destination. */
export function ghost(c: Ctx, d: Drone, x: number, y: number, h: number, s: number, a: number, color: number = C.ink, dashed = false): void {
  const poly = frame(d, x, y, h, s); if (dashed) c.b.dashed(poly, 1.5, color, a, 5, 4, 0, true); else c.b.polyline(poly, 1.5, color, a, true);
}
function frame(d: Drone, x: number, y: number, h: number, s: number): Vec2[] {
  const fp = q.footprint(d), p = d.pose, ch = Math.cos(h - p.h), sh = Math.sin(h - p.h); return fp.map((v) => { const dx = v.x - p.x, dy = v.y - p.y; return { x: x + (dx * ch - dy * sh) * s, y: y + (dx * sh + dy * ch) * s }; });
}
export function blocker(c: Ctx, id: number): void {
  const p = c.act.placed.get(id)?.[0], d = findDrone(c.s, id); if (!p || !d) return;
  c.b.polyline(frame(d, p.x, p.y, p.h, p.s), 3, C.caution, 1, true);
}

export function bots(c: Ctx): void {
  for (const r of c.s.deck.bots) {
    const v = c.V[r.level], p = lerpPose(r.pose, c.alpha), x = v.x + p.x * v.s, y = v.y + p.y * v.s, k = 1.05 * v.s, ch = Math.cos(p.h) * k, sh = Math.sin(p.h) * k; c.b.lum = v.lum;
    const busy = r.moveId !== null, sq = [{ x: x + ch * 1.3 - sh, y: y + sh * 1.3 + ch }, { x: x - ch * 1.3 - sh, y: y - sh * 1.3 + ch }, { x: x - ch * 1.3 + sh, y: y - sh * 1.3 - ch }, { x: x + ch * 1.3 + sh, y: y + sh * 1.3 - ch }];
    c.b.poly(sq, busy ? C.ink : C.deck, 1, 'solid', BOT); c.b.polyline(sq, 1.25, r.health <= 0 ? C.bad : busy ? C.ground : C.dim, 1, true);
    if (busy) c.b.line(x, y, x + ch * 0.9, y + sh * 0.9, 1.5, C.ground); else c.b.line(x, y, x + ch * 0.9, y + sh * 0.9, 1, C.dim);
  }
  c.b.lum = 1;
}
const BOT = {};

/** Four segments, always level. Colour only when somebody has to do something about it. */
export function battery(b: HoloBatch, x: number, y: number, w: number, level: number, o: { charging?: number; now?: number; bad?: boolean; slash?: boolean; a?: number } = {}): void {
  const col = o.bad ? C.bad : level < 0.25 && !o.charging ? C.caution : C.ink, seg = (w - 3) / 4, a = o.a ?? 1; b.rect(x - 1, y - 1, w + 2, 6, C.ground, 0.85 * a);
  for (let i = 0; i < 4; i++) {
    const f = clamp(level * 4 - i, 0, 1), sx = x + i * (seg + 1); b.rect(sx, y, seg, 4, C.deckLine, 0.45 * a); if (f > 0) b.rect(sx, y, Math.max(1, seg * f), 4, col, a);
    if (o.charging && f < 1 && (i === 0 || level * 4 >= i)) b.rect(sx, y, seg, 4, C.ink, (0.5 + 0.5 * Math.sin((o.now ?? 0) * Math.PI)) * 0.6 * a);
  }
  if (o.slash) b.line(x + w * 0.3, y + 7, x + w * 0.7, y - 3, 1.5, C.caution, a);
}

const LABEL_W = 30;
/** Where the label goes: beside the tail for the long-winged scout, towards the open deck for rows, else below. */
function labelAt(d: Drone, p: Placed): Vec2 {
  const up = Math.sin(p.h), side = Math.abs(up) > 0.6 && !p.air, hl = halfLen(d) * p.s, hs = halfSpan(d) * p.s;
  if (d.type === 'scout' && d.fold < 0.5) return { x: p.x - Math.cos(p.h) * 3.2 * p.s + (side ? 26 : 0), y: p.y - Math.sin(p.h) * 3.2 * p.s + (side ? -8 : 2.3 * p.s) };
  if (d.type === 'lifter') return { x: p.x, y: p.y + 8.2 * p.s - 4 };
  if (side) return { x: p.x, y: up < 0 ? p.y - hl - 22 : p.y + hl + 3 };
  return { x: p.x, y: p.y + Math.abs(up) * hl + Math.abs(Math.cos(p.h)) * hs + 3 };
}

const eased = new Map<number, Vec2>();
/** Airframes with their labels. `level` null draws the ones in the air. */
export function drones(c: Ctx): void {
  const { b, s, act } = c, order = [...s.drones].sort((x, y) => Number(x.place.kind === 'air') - Number(y.place.kind === 'air'));
  for (const d of order) {
    const list = act.placed.get(d.id); if (!list) continue; const m = moveOf(c, d.id), selected = act.selected({ kind: 'drone', id: d.id }), hover = act.hovered({ kind: 'drone', id: d.id }), dragged = act.drag?.kind === 'drone' && act.drag.ids.includes(d.id);
    for (const p of list) {
      const v = c.V[p.level]; b.lum = selected || hover || p.air ? 1 : v.lum; const back = p.level === 0 ? C.deck : 0x243033, slide = act.slide(d.id);
      let { x, y } = p; if (slide) { x += slide.x; y += slide.y; }
      if (p.air && p.a > 0) { const drop = clamp(p.z - 1, 0, 40) * 0.42 * v.s; drawAirframe(b, { type: d.type, x: x + drop * 0.6, y: y + drop, h: p.h, s: p.s, style: 'solid', color: C.ground, a: 0.45 * p.a, fold: 0, units: d.units }); }
      const f = lerp(d.fold, d.fold, c.alpha);
      drawAirframe(b, { type: d.type, x, y, h: p.h, s: p.s, style: dragged ? 'outline' : ready(d) ? 'solid' : 'outline', a: (dragged ? 0.45 : 1) * p.a, fold: f, units: d.units, back, selected: selected && !dragged, damaged: d.hull < 0.7, halo: p.level === 0 ? 2.5 : 0 });
      if (hover && !selected) b.polyline(frame(d, x, y, p.h, p.s), 1, C.select, 0.9, true);
      if (d.place.kind === 'wreck') { const poly = frame(d, x, y, p.h, p.s); b.poly(poly, C.bad, 0.55, 'cross', DRONE_KEY(d)); }
      const want = labelAt(d, { ...p, x, y }); let e = eased.get(d.id); if (!e || Math.hypot(e.x - want.x, e.y - want.y) > 90) { e = { ...want }; eased.set(d.id, e); }
      const k = 1 - Math.exp(-c.dt * 12); e.x += (want.x - e.x) * k; e.y += (want.y - e.y) * k; p.lx = e.x; p.ly = e.y;
      if (p === list[0] && p.a > 0.4 && (c.game.ui.layer !== 'sea' || selected || hover)) label(c, d, m, e.x, e.y, p);
    }
  }
  b.lum = 1; for (const id of eased.keys()) if (!act.placed.has(id)) eased.delete(id);
}
const KEYS = new Map<string, object>(); const DRONE_KEY = (d: Drone): object => { const k = d.type + (d.fold < 0.5 ? 's' : 'p'); let o = KEYS.get(k); if (!o) { o = {}; KEYS.set(k, o); } return o; };

function label(c: Ctx, d: Drone, m: Move | null, x: number, y: number, p: Placed): void {
  const { b, s } = c, small = p.s < 4.4, size = small ? 11 : 12, tw = b.textWidth(d.tail, size, 'bold'), a = p.a, bw = small ? 24 : 28;
  b.rect(x - Math.max(LABEL_W, tw + (d.armed ? 10 : 2)) / 2 - 2, y, Math.max(LABEL_W, tw + (d.armed ? 10 : 2)) + 4, size + 9, p.level === 0 ? C.deck : 0x243033, 0.78 * a);
  const x0 = x - (tw + (d.armed ? 9 : 0)) / 2; b.text(d.tail, x0, y + size - 1, C.ink, { size, face: 'bold', a });
  if (d.armed) { const dx = x0 + tw + 6, dy = y + size - 5, r = 3.5; b.poly([{ x: dx, y: dy - r }, { x: dx + r, y: dy }, { x: dx, y: dy + r }, { x: dx - r, y: dy }], C.ink, a, 'solid', DIAMOND); }
  const margin = d.place.kind === 'air' ? q.marginSeconds(s, d) : 1, charging = d.charge > 0;
  battery(b, x - bw / 2, y + size + 2, bw, d.battery, { charging: charging && d.chargeRate > 0 ? 1 : 0, now: c.now, bad: margin < 0, slash: d.hull < 0.7, a });
  // Waiting: a hollow clock without colour. Blocked: the same clock in caution.
  if (m && !granted(m)) clock(b, p.x + Math.cos(p.h) * (halfLen(d) * p.s + 10), p.y + Math.sin(p.h) * (halfLen(d) * p.s + 10), c.now, m.blockers.length ? C.caution : C.ink);
  // Who sent it, while it is on its way. Standing at its spot that is old news, unless a rule still has a hand on it or the player asks.
  const me: Ref = { kind: 'drone', id: d.id }, held = m || d.place.kind !== 'spot' ? null : s.rules.find((r) => r.holds.some((h) => h.key === `launch:${d.id}` || h.key === `charge:${d.id}`));
  const why: OrderSource | null = m ? m.source : held ? { by: 'rule', ruleId: held.id } : d.place.kind !== 'spot' || ruleLit(c, d.cause) || sameRef(c.game.ui.hover, me) || c.act.selected(me) ? d.cause : null; if (why && why.by !== 'player') flagAt(c, why, x + Math.max(LABEL_W, tw + 10) / 2 + 3, y + 6, a);
  if (d.job) { const k = clamp(d.job.progress / Math.max(0.01, d.job.need), 0, 1); b.rect(x - bw / 2 - 1, y + size + 8, bw + 2, 5, C.ground, 0.85); b.rect(x - bw / 2, y + size + 9, bw * k, 3, C.ink, 0.9); if (!small) b.text(d.job.kind === 'loadout' ? 'loading' : d.job.kind, x, y + size + 22, C.dim, { size: 10, align: 'c' }); }
  if (charging && d.place.kind === 'spot') cable(c, d, p, d.chargeRate > 0);
  if (d.cookoff !== null) b.plate(`COOK-OFF ${Math.ceil(d.cookoff)}`, x, y - 8, C.bad, { size: 11, face: 'bold', align: 'c', edge: C.bad });
}
const DIAMOND = {};
function cable(c: Ctx, d: Drone, p: Placed, live: boolean): void {
  if (d.place.kind !== 'spot') return; const sp = spotDef(d.place.spot); if (!sp.charger) return;
  const n = 4.75 * p.s * (sp.kind === 'heavy' ? 1.65 : 1), t = halfLen(d) * p.s * 0.7, ch = Math.cos(sp.h), sh = Math.sin(sp.h), a = { x: p.x - ch * t, y: p.y - sh * t }, z = { x: p.x - ch * (n + 1.2 * p.s), y: p.y - sh * (n + 1.2 * p.s) };
  if (live) c.b.line(a.x, a.y, z.x, z.y, 2, C.ink); else c.b.dashed([a, z], 2, C.caution, 1, 3, 3); plug(c.b, z.x, z.y, live ? C.ink : C.caution);
}
export function clock(b: HoloBatch, x: number, y: number, now: number, col: number): void { b.disc(x, y, 7, C.ground, 0.8); b.ring(x, y, 6, 1.5, col); b.line(x, y, x, y - 3.8, 1.25, col); const t = now * 0.8; b.line(x, y, x + Math.cos(t) * 2.8, y + Math.sin(t) * 2.8, 1.25, col); }

/** The arresting wire while it is holding somebody. */
export function wire(c: Ctx): void {
  const d = c.s.drones.find((x) => x.phase === 'rollout' && x.landing && x.landing.wire > 0); if (!d) return; const p = c.act.placed.get(d.id)?.[0]; if (!p || c.V[0].s < 2) return;
  const a = AIR.wires[d.landing!.wire - 1]!, l = onStrip(a, -STRIP.width / 2), r = onStrip(a, STRIP.width / 2), v = c.V[0], tail = { x: p.x - Math.cos(p.h) * 4 * v.s, y: p.y - Math.sin(p.h) * 4 * v.s };
  c.b.polyline([{ x: v.x + l.x * v.s, y: v.y + l.y * v.s }, tail, { x: v.x + r.x * v.s, y: v.y + r.y * v.s }], 2, C.select, 0.95);
}
export { CATS, STRIP_ANGLE };
