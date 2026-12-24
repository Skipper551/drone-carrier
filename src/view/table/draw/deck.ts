import type { LiftId, MoveLeg, Reason, SpotId, Vec2 } from '../../../sim/index.ts';
import { AIRFRAMES } from '../../../sim/data/airframes.ts';
import { CATS, DECK, HANGAR, LIFTS, SPOTS, STRIP } from '../../../sim/data/layout.ts';
import { findDrone, q } from '../../../sim/index.ts';
import type { HoloBatch } from '../batch.ts';
import { clamp, kn, lerp, onStrip, sameRef, stripStatus, STRIP_ANGLE, STRIP_LEN, type Ctx } from '../ctx.ts';
import { toSheet, type LevelView } from '../layout.ts';
import { C } from '../theme.ts';
import { ZONES } from '../zones.ts';

const P = (v: LevelView, p: Vec2): Vec2 => toSheet(v, p.x, p.y);
const DASHES = 14;

/** Dashes that ride the wind over the deck. They carry direction and strength without a number. */
export class WindDashes {
  private at: { u: number; v: number; k: number }[] = Array.from({ length: DASHES * 2 }, (_, i) => ({ u: ((i * 0.618034) % 1), v: ((i * 0.7548777) % 1), k: 0.7 + ((i * 0.569) % 1) * 0.6 }));
  private from = NaN; private speed = 0;
  draw(c: Ctx): void {
    const { b, s } = c, v = c.V[0], w = s.ship.wod; if (v.a < 0.05) return;
    const t = 1 - Math.exp(-c.dt * 3); if (Number.isNaN(this.from)) { this.from = w.from; this.speed = w.speed; }
    this.from += Math.atan2(Math.sin(w.from - this.from), Math.cos(w.from - this.from)) * t; this.speed += (w.speed - this.speed) * t;
    this.field(c, v, this.from, this.speed, 0, DASHES, false, c.game.paused ? 0 : c.dt * c.game.speed);
    const g = c.act.helm; if (g) this.field(c, v, g.from, g.wind, DASHES, DASHES * 2, true, c.dt);
  }
  private field(c: Ctx, v: LevelView, from: number, speed: number, i0: number, i1: number, ghost: boolean, dt: number): void {
    const { b } = c, k = kn(speed); if (k < 0.5) return;
    const dx = -Math.cos(from), dy = -Math.sin(from), W = 190, H = 76, len = 8 + k * 1.7;
    b.clip(c.L.main.x, v.y - 27 * v.s - 10, c.L.main.w, 54 * v.s + 20);
    for (let i = i0; i < i1; i++) {
      const d = this.at[i]!; d.u += (dx * speed * d.k * 1.15 * dt) / W; d.v += (dy * speed * d.k * 1.15 * dt) / H; d.u -= Math.floor(d.u); d.v -= Math.floor(d.v);
      const x = v.x + (d.u - 0.5) * W * v.s, y = v.y + (d.v - 0.5) * H * v.s, edge = Math.min(1, 5 * Math.min(d.u, 1 - d.u, d.v, 1 - d.v)), l = len * d.k * Math.min(1, v.s / 4);
      if (ghost) b.dashed([{ x: x - dx * l * 1.3, y: y - dy * l * 1.3 }, { x, y }], 1.5, C.select, 0.6 * edge, 4, 3);
      else { b.line(x - dx * l, y - dy * l, x - dx * l * 0.45, y - dy * l * 0.45, 1.5, C.wind, 0.16 * edge); b.line(x - dx * l * 0.45, y - dy * l * 0.45, x, y, 1.75, C.wind, 0.36 * edge); }
    }
    b.unclip();
  }
}

export function strip(c: Ctx): void {
  const { b, s } = c, v = c.V[0], st = stripStatus(s), k = v.s, half = STRIP.width / 2;
  const quad = [onStrip(0, -half), onStrip(STRIP_LEN, -half), onStrip(STRIP_LEN, half), onStrip(0, half)].map((p) => P(v, p));
  const final = s.drones.some((d) => d.phase === 'final' && d.place.kind === 'air'), lit = final || st.status === 'use';
  if (st.status === 'foul') b.poly(quad, C.caution, 0.38, 'hatch', STRIP, 11, 3);
  if (st.status === 'closed') b.poly(quad, C.bad, 0.5, 'cross', STRIP, 12, 2.5);
  const ink = st.status === 'foul' ? C.caution : st.status === 'closed' ? C.bad : C.ink, a = lit || st.status !== 'clear' ? 1 : 0.62;
  b.line(quad[0]!.x, quad[0]!.y, quad[1]!.x, quad[1]!.y, lit ? 2 : 1.25, ink, a); b.line(quad[3]!.x, quad[3]!.y, quad[2]!.x, quad[2]!.y, lit ? 2 : 1.25, ink, a);
  const p0 = P(v, onStrip(12)), p1 = P(v, onStrip(STRIP_LEN));
  if (st.status === 'use') {
    // Traffic: chevrons run the way the lander will.
    const run = (c.now * 14) % 9; for (let d = 14 + run; d < STRIP_LEN - 2; d += 9) { const p = P(v, onStrip(d)); b.chevron(p.x, p.y, STRIP_ANGLE, 3.4 * k, 1.75, C.ink, 0.55 * Math.min(1, (d - 12) / 8, (STRIP_LEN - d) / 10)); }
  } else if (st.status === 'clear') b.dashed([p0, p1], 1.25, C.ink, 0.5, 5 * k, 3.5 * k);
  // The landing strip that matters to a lander continues aft of the ship.
  if (s.deck.stack.length || final) { const e = P(v, onStrip(0)), f = Math.min(110, e.x - 10), q0 = { x: e.x - Math.cos(STRIP_ANGLE) * f, y: e.y - Math.sin(STRIP_ANGLE) * f }; b.dashed([q0, e], 1, C.ink, final ? 0.75 : 0.35, 6, 6, -c.now * (final ? 18 : 0)); }
}

/** The state word in the middle of the strip, drawn over the aircraft that cause it. */
export function stripWord(c: Ctx): void {
  const v = c.V[0], st = stripStatus(c.s); if (v.s < 3.2 || st.status === 'clear' || st.status === 'use') return;
  const at = P(v, onStrip(56)), names = st.culprits.slice(0, 2).map((r) => r.kind === 'drone' ? findDrone(c.s, Number(r.id))?.tail ?? '' : String(r.id)).filter(Boolean).join(', ');
  const col = st.status === 'closed' ? C.bad : C.caution;
  c.b.plate(st.status === 'closed' ? 'CLOSED' : 'FOUL', at.x, at.y, col, { size: 18, face: 'bold', align: 'c', pad: 8, edge: col, bgA: 0.95 });
  const why = st.status === 'closed' ? c.s.deck.strip.closed?.text ?? 'damage' : names; if (why) c.b.plate(why, at.x, at.y + 22, C.ink, { size: 11, align: 'c' });
}

export function lifts(c: Ctx): void {
  const { b } = c;
  for (const l of c.s.deck.lifts) {
    const d = LIFTS[l.id], pos = lerp(l.ppos, l.pos, c.alpha), hot = c.act.lit({ kind: 'lift', id: l.id });
    const box = (v: LevelView, away: number, here: string): void => {
      const x = v.x + (d.x - d.l / 2) * v.s, y = v.y + (d.y - d.w / 2) * v.s, w = d.l * v.s, h = d.w * v.s;
      // A hole in the floor until the platform fills it. It shrinks as it sinks away.
      b.rect(x, y, w, h, C.ground, 0.92);
      if (away < 0.985) {
        const k = here === 'deck' ? 1 - 0.16 * away : 1, iw = w * k, ih = h * k, ix = x + (w - iw) / 2, iy = y + (h - ih) / 2, a = 1 - away * 0.85;
        b.rect(ix, iy, iw, ih, C.deck, a); b.frame(ix, iy, iw, ih, 1, C.deckLine, a);
        for (const [sx, sy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) { const cx = ix + sx * iw + (sx ? -4 : 4), cy = iy + sy * ih + (sy ? -4 : 4), q0 = Math.min(iw, ih) * 0.16; b.line(cx, cy, cx + (sx ? -q0 : q0), cy + (sy ? -q0 : q0), 1.25, C.deckLine, a); }
      } else b.rect(x, y, w, h, C.deckLine, 0.35, 'hatch', 8, 1);
      b.frame(x - 1, y - 1, w + 2, h + 2, 1.5, hot ? C.select : l.health < 0.4 ? C.bad : C.edge, hot ? 1 : 0.9);
    };
    b.lum = c.V[0].lum; box(c.V[0], pos, 'deck'); b.lum = c.V[1].lum; box(c.V[1], 1 - pos, 'hangar'); b.lum = 1;
    // In the gap between the decks the platform is a bar that slides down the shaft.
    const a = c.V[0], h = c.V[1], top = a.y + DECK.y1 * a.s + 3, bottom = h.y + HANGAR.y0 * h.s - 3;
    if (bottom > top + 4) {
      const x = lerp(a.x + d.x * a.s, h.x + d.x * h.s, pos), y = lerp(top + 2, bottom - 2, pos), w = d.l * a.s - 4, moving = l.pos !== l.ppos || l.pos !== l.target;
      b.rect(x - w / 2, y - 1.5, w, 3, C.ink, moving ? 1 : 0.55);
      if (a.s > 3.2) b.text(d.name.toUpperCase(), x + w / 2 + 6, (top + bottom) / 2, moving ? C.ink : C.dim, { size: 10, base: 'middle', track: 0.4 });
      if (moving) b.chevron(x - w / 2 - 9, (top + bottom) / 2, l.target ? Math.PI / 2 : -Math.PI / 2, 8, 1.5, C.ink);
    }
    if (l.health <= 0) { const p = P(c.V[0], d); b.plate('JAMMED', p.x, p.y, C.bad, { size: 11, face: 'bold', align: 'c' }); }
  }
}

/** Shuttle, stored charge and the limits that matter at each catapult. */
export function cats(c: Ctx): void {
  const { b, s } = c, v = c.V[0], k = v.s, pad = s.drones.find((d) => d.place.kind === 'spot' && d.place.spot === 'PAD');
  for (const cat of s.deck.cats) {
    const g = CATS[cat.id], x0 = v.x + g.from.x * k, x1 = v.x + g.to.x * k, y = v.y + g.from.y * k, len = x1 - x0, on = q.occupantOf(s, cat.id);
    if (cat.health <= 0) { b.rect(x0, y - 9, len, 18, C.bad, 0.5, 'cross', 9, 2); b.plate('OUT OF ACTION', x0 + len / 2, y, C.bad, { size: 11, face: 'bold', align: 'c' }); continue; }
    const f = c.act.catFx(cat.id);
    if (cat.phase === 'tension') { b.rect(x0, y - 3, len * f.tension, 6, C.ink, 0.85); b.line(x0, y - 4.5, x0 + len * f.tension, y - 4.5, 1.5, C.ink); b.line(x0, y + 4.5, x0 + len * f.tension, y + 4.5, 1.5, C.ink); }
    if (cat.phase === 'firing') { b.rect(x0, y - 3, len, 6, C.ink, 0.35); }
    const sx = x0 + 4 * k + (len - 6 * k) * f.shuttle; b.rect(sx - 3, y - 5, 6, 10, C.ink, on || cat.phase !== 'idle' ? 1 : 0.55);
    // The launch plate names a failing term itself, in the same place.
    const why = on && c.act.plateSays[cat.id];
    if (k > 4 && !why && !(cat.id === 'C2' && pad)) limitLine(c, x0 + 13.4 * k + Math.max(86, c.act.plateW[cat.id] ?? 0) + 8, y, on?.id ?? null);
  }
}
/** "HEAD 24 min 18  CROSS 3 max 8": only the term that fails has a colour. */
function limitLine(c: Ctx, x: number, y: number, drone: number | null): void {
  const { b, s } = c, w = s.ship.wod.cat, d = drone === null ? null : findDrone(s, drone), lim = d ? q.launchLimits(d.type) : null;
  // One term either side of the track, where nothing is ever parked.
  terms(b, x, y - 10, w.head, null, lim); terms(b, x, y + 11, null, w.cross, lim);
}
export function terms(b: HoloBatch, x: number, y: number, head: number | null, cross: number | null, lim: { head: number; cross: number } | null): number {
  const h = Math.round(kn(head ?? 0)), cr = Math.round(kn(Math.abs(cross ?? 0))), badH = !!lim && head !== null && head < lim.head - 0.01, badC = !!lim && cross !== null && Math.abs(cross) > lim.cross + 0.01, a = lim ? 1 : 0.75; let at = x;
  const word = (t: string, bad: boolean, strong = false): void => { at += b.text(t, at, y, bad ? C.caution : strong ? C.ink : C.dim, { size: 10.5, face: strong || bad ? 'bold' : 'sans', base: 'middle', a }) + 4; };
  const hw = `HEAD`, cw = `CROSS`;
  if (head !== null) { word(hw, badH); word(String(h), badH, true); if (lim) word(`min ${Math.round(kn(lim.head))}`, badH); at += 5; }
  if (cross !== null) { word(cw, badC); word(String(cr) + (cr ? (cross > 0 ? 'S' : 'P') : ''), badC, true); if (lim) word(`max ${Math.round(kn(lim.cross))}`, badC); }
  return at - x;
}

const spotR = (kind: string): number => kind === 'heavy' || kind === 'pad' ? 8.6 : 5.4;

export function spots(c: Ctx): void {
  const { b, s, act } = c, drag = act.drag?.kind === 'drone' ? act.drag : null, need = act.wantsCharge();
  for (const sp of SPOTS) {
    if (sp.kind === 'lift') continue;
    const v = c.V[sp.level]; b.lum = v.lum; const x = v.x + sp.x * v.s, y = v.y + sp.y * v.s, r = spotR(sp.kind) * v.s, ch = Math.cos(sp.h), sh = Math.sin(sp.h);
    const closed = s.deck.closedSpots[sp.id];
    if (closed) { b.disc(x, y, r * 0.9, C.bad, 0.55, 'cross'); }
    const legal = drag ? act.legal.get(sp.id) : undefined, target = drag?.target?.kind === 'spot' && drag.target.spot === sp.id;
    if (sp.kind !== 'cat' && sp.kind !== 'pad') {
      // Paint: a nose bar and two corner ticks at the tail. Enough to park by, quiet enough to forget.
      const a = drag ? (legal === false ? 0.3 : legal ? 1 : 0.6) : 0.85, col = drag && legal ? C.ink : C.deckLine, w = drag && legal ? 1.5 : 1, n = 4.75 * v.s * (sp.kind === 'heavy' ? 1.65 : 1), hw = 1.7 * v.s, m = 3.9 * v.s * (sp.kind === 'heavy' ? 1.9 : 1), t = 1.4 * v.s;
      const pt = (f: number, g: number): [number, number] => [x + f * ch - g * sh, y + f * sh + g * ch], ln = (f0: number, g0: number, f1: number, g1: number): void => { const p = pt(f0, g0), q0 = pt(f1, g1); b.line(p[0], p[1], q0[0], q0[1], w, col, a); };
      ln(n, -hw, n, hw); ln(n, 0, n - t, 0); for (const e of [-1, 1]) { ln(-n, e * m, -n + t, e * m); ln(-n, e * m, -n, e * (m - t)); }
      if (sp.charger && need) { const p = pt(-n + 1.2 * v.s, 0); plug(b, p[0], p[1], C.ink, 0.9); }
    }
    if (drag && !target && v.s > 3.2) { const occ = q.occupantOf(s, sp.id); if (!occ || drag.ids.includes(occ.id)) b.text(sp.kind === 'cat' ? '' : sp.name, x, y, legal === false ? C.dim : C.ink, { size: 11, face: 'bold', align: 'c', base: 'middle', a: legal === false ? 0.4 : 1 }); }
  }
  b.lum = 1;
}
export function plug(b: HoloBatch, x: number, y: number, col: number, a = 1): void { b.frame(x - 3.5, y - 3, 7, 6, 1.25, col, a); b.rect(x - 2, y - 6, 1.25, 3, col, a); b.rect(x + 1, y - 6, 1.25, 3, col, a); }

export function zones(c: Ctx): void {
  const drag = c.act.drag?.kind === 'drone' ? c.act.drag : null, b = c.b;
  for (const z of ZONES) {
    const v = c.V[z.level]; if (v.s < 2.6) continue; b.lum = drag ? 1 : v.lum; const x = v.x + z.x * v.s, y = v.y + z.y * v.s + z.dy, over = drag?.target?.kind === 'zone' && drag.target.id === z.id;
    if (over) b.plate(z.name, x, y, C.ground, { size: 10, face: 'bold', align: 'c', bg: C.select, bgA: 1, track: 0.8, pad: 5 });
    else if (drag) b.plate(z.name, x, y, C.ink, { size: 10, face: 'bold', align: 'c', track: 0.8, edge: C.ink, pad: 5 });
    else b.text(z.name, x, y, C.dim, { size: 10, align: 'c', base: 'middle', track: 1, a: 0.8 });
  }
  b.lum = 1;
}

export function hazards(c: Ctx): void {
  for (const h of c.s.deck.hazards) {
    const v = c.V[h.level], x = v.x + h.x * v.s, y = v.y + h.y * v.s; if (h.kind === 'debris') { c.b.disc(x, y, h.r * v.s, C.bad, 0.5, 'cross'); continue; }
    c.b.disc(x, y, h.r * v.s, C.caution, 0.28, 'hatch'); c.b.ring(x, y, h.r * v.s, 1, C.caution, 0.7);
  }
}

/**
 * A trip drawn as the floor it needs: the corridor at true width with its centre line. The part
 * still reserved is solid, and it disappears behind the drone.
 */
export function route(c: Ctx, legs: readonly MoveLeg[], radius: number, o: { held: boolean; strong: boolean; color?: number; via?: LiftId | null; a?: number }): void {
  const { b } = c, col = o.color ?? C.ink, a = o.a ?? 1; let last: { x: number; y: number } | null = null;
  for (const leg of legs) {
    if (leg.path.length < 2) continue; const v = c.V[leg.level], pts = leg.path.map((p) => P(v, p));
    b.polyline(pts, radius * 2 * v.s, col, (o.held ? 0.12 : 0.06) * (o.strong ? 1 : 0.7) * a);
    if (o.held) b.polyline(pts, 2, col, (o.strong ? 0.95 : 0.5) * a); else b.dashed(pts, 2, col, (o.strong ? 0.85 : 0.42) * a, 7, 6);
    // Chevrons show the way.
    let left = 26; for (let i = 1; i < pts.length; i++) { const p = pts[i - 1]!, q0 = pts[i]!, l = Math.hypot(q0.x - p.x, q0.y - p.y), dir = Math.atan2(q0.y - p.y, q0.x - p.x); let d = left; while (d < l) { b.chevron(p.x + Math.cos(dir) * d, p.y + Math.sin(dir) * d, dir, 9, 1.75, col, (o.strong ? 1 : 0.55) * a); d += 46; } left = d - l; }
    if (last && o.via) { const lift = LIFTS[o.via], up = c.V[0], dn = c.V[1], x = up.x + lift.x * up.s, y0 = up.y + (lift.y + lift.w / 2) * up.s, x1 = dn.x + lift.x * dn.s, y1 = dn.y + (lift.y - lift.w / 2) * dn.s; b.dashed([{ x, y: y0 }, { x: x1, y: y1 }], 2, col, (o.strong ? 0.7 : 0.35) * a, 3, 4); }
    last = pts[pts.length - 1]!;
  }
}

export const spotName = (id: SpotId): string => SPOTS.find((x) => x.id === id)?.name ?? id;
export function reasonLine(r: Reason): string { return r.text; }
export { AIRFRAMES, clamp, sameRef };
