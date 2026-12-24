import { SENSORS } from '../../../sim/data/sensors.ts';
import type { Contact, Drone } from '../../../sim/index.ts';
import { airborne, findDrone } from '../../../sim/index.ts';
import { shipToWorld } from '../../../sim/core/math.ts';
import { linkRange } from '../../../sim/systems/flight/api.ts';
import { contactName, rangeText, rangeTo } from '../../../sim/systems/sensors/api.ts';
import { contactState, taskingOf } from '../contacts.ts';
import type { HoloBatch } from '../batch.ts';
import { clamp, fromShip, lerp, mmss, sameRef, shipHeading, type Ctx } from '../ctx.ts';
import type { Chart } from '../interact.ts';
import { DECK } from '../../../sim/data/layout.ts';
import { insetRect, type Rect } from '../layout.ts';
import { drawAirframe } from '../silhouettes.ts';
import { C } from '../theme.ts';

const TAU = Math.PI * 2;
const guess = (c: Contact): Contact['guess'] => c.playerId ?? c.guess;
/** Ring spacing that leaves two to four rings on the chart. */
const spacing = (half: number): number => { for (const s of [500, 1000, 2000, 5000, 10000]) if (half / s <= 4) return s; return 20000; };

/** Ship in the middle with the bow to the right, the same way round as the deck plan. */
function makeChart(c: Ctx, rect: Rect, half: number, cx: number, cy: number): Chart {
  const k = Math.min(rect.w, rect.h) / 2 / half, mx = rect.x + rect.w / 2, my = rect.y + rect.h / 2, S = c.s.ship, h = shipHeading(c);
  return { rect, scale: k, toSheet: (wx, wy) => { const p = fromShip(c, wx, wy); return { x: mx + (p.x - cx) * k, y: my + (p.y - cy) * k }; }, toWorld: (px, py) => shipToWorld((px - mx) / k + cx, (py - my) / k + cy, S.x, S.y, h) };
}

/** Both charts: the small one in the dock, and the large one on the sea layer. */
export function sea(c: Ctx): void {
  const { act, L } = c, z = act.sea, all = interest(c); fitted += (Math.min(15000, known(c, all)) - fitted) * (1 - Math.exp(-c.dt * 2));
  if (!z.mine && act.drag?.kind !== 'drone') { const f = frame(c, all, L.main, insetRect(L)), k = 1 - Math.exp(-c.dt * 4); z.halfTo = f.half; z.cx += (f.cx - z.cx) * k; z.cy += (f.cy - z.cy) * k; } z.half += (z.halfTo - z.half) * (1 - Math.exp(-c.dt * 12));
  if (L.sea.w > 0) { const r = { x: L.sea.x + 1, y: L.sea.y + 1, w: L.sea.w - 2, h: L.sea.h - 2 }; act.inset = makeChart(c, r, fitted, 0, 0); paint(c, act.inset, true); } else act.inset = null;
  if (c.game.ui.layer === 'sea') { const m = L.main; act.chart = makeChart(c, m, z.half, z.cx, z.cy); paint(c, act.chart, false); const i = insetRect(L), b = c.b; b.rect(i.x, i.y, i.w, i.h, C.ground); b.frame(i.x, i.y, i.w, i.h, 1, C.deckLine); } else act.chart = null;
}
let fitted = 3000;
type Point = { x: number; y: number; r: number };
/** Everything worth keeping on a chart, in the world. */
function interest(c: Ctx): Point[] {
  const out: Point[] = [], see = (x: number, y: number, r = 0): void => { out.push({ x, y, r }); };
  for (const d of c.s.drones) if (airborne(d)) { see(d.pose.x, d.pose.y); if (d.mission && 'x' in d.mission) see(d.mission.x, d.mission.y); } for (const k of c.s.contacts) see(k.x, k.y);
  for (const t of c.s.taskings) if (t.area && (t.status === 'active' || t.status === 'offered')) see(t.area.x, t.area.y, t.area.r); return out;
}
/** How far out anything we know of is. The small chart zooms by itself so that all of it stays on. */
function known(c: Ctx, all: Point[]): number { let far = 2200; const S = c.s.ship; for (const p of all) far = Math.max(far, Math.hypot(p.x - S.x, p.y - S.y) * (p.r ? 1 : 1.15) + p.r * 1.06); return far; }
/** The large chart shows the same things beside or below the deck plan that lies on it, whichever leaves them larger. */
function frame(c: Ctx, all: Point[], m: Rect, i: Rect): { half: number; cx: number; cy: number } {
  let x0 = -2500, x1 = 2500, y0 = -2500, y1 = 2500; for (const p of all) { const q = fromShip(c, p.x, p.y), r = p.r + 900; x0 = Math.min(x0, q.x - r); x1 = Math.max(x1, q.x + r); y0 = Math.min(y0, q.y - r); y1 = Math.max(y1, q.y + r); }
  const right = i.x + i.w + 8, under = i.y + i.h + 8, free: Rect[] = [{ x: right, y: m.y, w: m.x + m.w - right, h: m.h }, { x: m.x, y: under, w: m.w, h: m.y + m.h - under }];
  const best = free.map((f) => ({ f, k: Math.min(f.w / (x1 - x0), f.h / (y1 - y0)) })).sort((a, b) => b.k - a.k)[0]!, side = Math.min(m.w, m.h) / 2, k = clamp(best.k, side / 20000, side / 3000);
  return { half: side / k, cx: (x0 + x1) / 2 - (best.f.x + best.f.w / 2 - m.x - m.w / 2) / k, cy: (y0 + y1) / 2 - (best.f.y + best.f.h / 2 - m.y - m.h / 2) / k };
}

function paint(c: Ctx, ch: Chart, small: boolean): void {
  const b = c.b, r = ch.rect, s = c.s, S = s.ship, me = ch.toSheet(lerp(S.px, S.x, c.alpha), lerp(S.py, S.y, c.alpha)), h = shipHeading(c); b.clip(r.x, r.y, r.w, r.h); b.rect(r.x, r.y, r.w, r.h, C.sea);
  // Range rings, with the ship's data link reach as a dashed one.
  const half = r.h / 2 / ch.scale, step = spacing(Math.max(r.w, r.h) / 2 / ch.scale);
  for (let i = 1; i <= 6; i++) { const rr = i * step * ch.scale; if (rr > Math.hypot(r.w, r.h)) break; b.ring(me.x, me.y, rr, 1, C.deckLine, 0.45); if (!small || i === 1) b.text(`${(i * step) / 1000} km`, me.x + 3, me.y - rr + (small ? 9 : 10), C.dim, { size: small ? 9 : 10, face: 'mono', a: 0.8 }); }
  const reach = linkRange(s) * ch.scale; if (reach < Math.hypot(r.w, r.h)) { b.dashedRing(me.x, me.y, reach, 1, C.dim, 0.7, 3, 7); if (!small && me.x + reach * 0.707 < r.x + r.w - 32 && me.y - reach * 0.707 > r.y + 8) b.text('LINK', me.x + reach * 0.707 + 4, me.y - reach * 0.707, C.dim, { size: 10 }); }
  north(b, r.x + r.w - (small ? 16 : 26), r.y + (small ? 18 : 28), -h - Math.PI / 2 + Math.PI / 2, small ? 9 : 14);

  for (const t of s.taskings) if (t.area && (t.status === 'active' || t.status === 'offered')) {
    const p = ch.toSheet(t.area.x, t.area.y), rr = Math.max(6, t.area.r * ch.scale), hot = sameRef(c.game.ui.hover, { kind: 'tasking', id: t.id }) || act(c, 'tasking', t.id); b.dashedRing(p.x, p.y, rr, hot ? 2 : 1.25, hot ? C.select : C.ink, hot ? 1 : 0.75, 7, 5); if (!small && p.x + rr > r.x && p.x - rr < r.x + r.w && p.y + rr > r.y && p.y - rr < r.y + r.h) { const half = b.textWidth(t.title, 11) / 2 + 4, below = p.y + rr + 9; b.text(t.title, clamp(p.x, r.x + half, r.x + r.w - half), clamp(below < r.y + r.h - 8 ? below : p.y - rr - 9, r.y + 9, r.y + r.h - 9), C.ink, { size: 11, align: 'c' }); }
  }
  // Where the helm order takes her, a tick every 30 seconds.
  const track = c.act.track ?? null; if (track && track.length > 1) { const pts = track.map((q) => ch.toSheet(q.x, q.y)); if (Math.hypot(pts[pts.length - 1]!.x - me.x, pts[pts.length - 1]!.y - me.y) > 4) { b.dashed(pts, 1.5, C.ink, c.act.helm ? 1 : 0.6, 5, 4); track.forEach((q, i) => { if (q.t > 0 && Math.abs(q.t % 30) < 0.01) b.disc(pts[i]!.x, pts[i]!.y, small ? 2 : 3, C.ink); }); } }
  // Listening buoys: a dot, and how far each one hears something that keeps quiet.
  for (const y of s.buoys) { const p = ch.toSheet(y.x, y.y), left = y.until - s.time, a = left < 60 ? 0.45 : 0.9; b.dashedRing(p.x, p.y, SENSORS.buoy * 0.9 * ch.scale, 1, C.dim, a * 0.7, 2, 5); b.ring(p.x, p.y, small ? 2 : 3, 1.5, C.ink, a); if (!small) b.text(`buoy ${mmss(left)}`, p.x + 7, p.y, C.dim, { size: 10 }); }
  // Relay links, then missions, then the machines.
  for (const d of s.drones) if (airborne(d) && d.linkVia !== null) { const via = findDrone(s, d.linkVia); if (via) { const p = ch.toSheet(d.pose.x, d.pose.y), q = ch.toSheet(via.pose.x, via.pose.y); b.dashed([q, p], 1, C.dim, 0.8, 2, 4); } }
  for (const d of s.drones) if (airborne(d) && d.link !== 'lost') mission(c, ch, d, small);
  for (const k of s.contacts) contact(c, ch, k, small);
  for (const d of s.drones) if (airborne(d)) drone(c, ch, d, small);
  // Own ship, never smaller than a mark you can see.
  const len = Math.max(small ? 13 : 18, (DECK.x1 - DECK.x0) * ch.scale), w = len * 0.25; b.poly([{ x: me.x + len / 2, y: me.y }, { x: me.x + len * 0.25, y: me.y + w / 2 }, { x: me.x - len / 2, y: me.y + w / 2 }, { x: me.x - len / 2, y: me.y - w / 2 }, { x: me.x + len * 0.25, y: me.y - w / 2 }], C.ink, 1, 'solid', SHIP); b.line(me.x + len / 2, me.y, me.x + len / 2 + clamp(S.speed * 60 * ch.scale, 0, 200), me.y, 1.25, C.ink, 0.8);
  // True wind, blowing the way the arrow points.
  const wa = s.env.windFrom - h + Math.PI, wx = r.x + (small ? 20 : 34), wy = r.y + r.h - (small ? 18 : 34), wl = small ? 12 : 18; b.line(wx - Math.cos(wa) * wl, wy - Math.sin(wa) * wl, wx + Math.cos(wa) * wl * 0.6, wy + Math.sin(wa) * wl * 0.6, small ? 1.75 : 2.25, C.wind); b.arrow(wx + Math.cos(wa) * wl, wy + Math.sin(wa) * wl, wa, small ? 7 : 10, C.wind);
  b.unclip(); void half;
}
const SHIP = {};
const act = (c: Ctx, kind: 'tasking' | 'contact' | 'drone', id: number): boolean => c.act.selected({ kind, id });
function north(b: HoloBatch, x: number, y: number, dir: number, size: number): void {
  // Sheet angle of north: the bow is at 0, so north sits at minus the heading.
  const ux = Math.cos(dir), uy = Math.sin(dir); b.line(x - ux * size, y - uy * size, x + ux * size * 0.5, y + uy * size * 0.5, 1.25, C.edge); b.arrow(x + ux * size, y + uy * size, dir, size * 0.6, C.edge); b.text('N', x - ux * (size + 6), y - uy * (size + 6), C.edge, { size: 10, face: 'bold', align: 'c' });
}

function contact(c: Ctx, ch: Chart, k: Contact, small: boolean): void {
  const b = c.b, p = ch.toSheet(lerp(k.px, k.x, c.alpha), lerp(k.py, k.y, c.alpha)), g = guess(k), job = taskingOf(c.s, k), on = act(c, 'contact', k.id) || sameRef(c.game.ui.hover, { kind: 'contact', id: k.id }) || (!!job && (act(c, 'tasking', job.id) || sameRef(c.game.ui.hover, { kind: 'tasking', id: job.id }))), col = on ? C.select : g === 'hostile' ? C.bad : g === 'unknown' ? C.caution : C.ink, r = small ? 4.5 : 7, age = c.s.time - k.seenAt, a = age > 10 ? 0.55 : 1;
  const er = k.err * ch.scale; if (er > r + 2) b.dashedRing(p.x, p.y, er, 1, col, 0.5 * a, 3, 4);
  // Beyond the edge: an arrow on the frame, so that nothing known is ever simply missing.
  const R = ch.rect; if (!small && (p.x < R.x || p.x > R.x + R.w || p.y < R.y || p.y > R.y + R.h)) {
    const mx = R.x + R.w / 2, my = R.y + R.h / 2, dir = Math.atan2(p.y - my, p.x - mx), f = Math.min((R.w / 2 - 14) / Math.max(1e-6, Math.abs(Math.cos(dir))), (R.h / 2 - 14) / Math.max(1e-6, Math.abs(Math.sin(dir)))), ex = mx + Math.cos(dir) * f, ey = my + Math.sin(dir) * f, t = `${k.label} ${rangeText(rangeTo(c.s, k))}`, w = b.textWidth(t, 11, 'bold');
    b.arrow(ex + Math.cos(dir) * 7, ey + Math.sin(dir) * 7, dir, 13, col, a); b.text(t, clamp(ex - Math.cos(dir) * 14, R.x + 6 + w / 2, R.x + R.w - 6 - w / 2), clamp(ey - Math.sin(dir) * 16, R.y + 9, R.y + R.h - 9), col, { size: 11, face: 'bold', align: 'c', a }); return;
  }
  // Where it will be in a minute.
  const q = ch.toSheet(k.x + k.vx * 60, k.y + k.vy * 60), d = Math.hypot(q.x - p.x, q.y - p.y); if (d > r + 2) b.line(p.x, p.y, q.x, q.y, 1.25, col, 0.8 * a);
  // Shape carries the judgement, so it reads without colour: circle friend, square neutral, diamond hostile, open diamond with a query unknown.
  if (k.domain === 'missile') { const dir = Math.atan2(q.y - p.y, q.x - p.x); b.arrow(p.x + Math.cos(dir) * r, p.y + Math.sin(dir) * r, dir, r * 2.2, col, a); } else if (g === 'friendly') b.ring(p.x, p.y, r, 1.75, col, a); else if (g === 'neutral') b.frame(p.x - r, p.y - r, r * 2, r * 2, 1.75, col, a);
  else { const pts = [{ x: p.x + r * 1.3, y: p.y }, { x: p.x, y: p.y + r * 1.3 }, { x: p.x - r * 1.3, y: p.y }, { x: p.x, y: p.y - r * 1.3 }]; if (g === 'hostile') b.poly(pts, col, a, 'solid', DIAMOND); else { b.poly(pts, C.sea, 1, 'solid', DIAMOND); b.polyline(pts, 1.75, col, a, true); if (!small) b.text('?', p.x, p.y, col, { size: 11, face: 'bold', align: 'c' }); } }
  if (k.domain === 'surface') b.line(p.x - r, p.y + r * 1.7, p.x + r, p.y + r * 1.7, 1.5, col, a); else if (k.domain === 'sub') b.arc(p.x, p.y + r * 1.4, r * 0.8, 0, Math.PI, 1.5, col, a);
  if (!small || on) {
    const head = small ? k.label : `${k.label} ${contactName(k).toLowerCase()}`, more = small ? '' : contactState(c.s, k), size = small ? 10 : 12, w = Math.max(b.textWidth(head, size, 'bold'), more ? b.textWidth(more, 10) : 0);
    // Written on the other side when the edge of the chart would cut it, and never above or below the glass.
    const left = p.x + r + 11 + w > R.x + R.w, x = left ? Math.max(R.x + 4 + w, p.x - r - 7) : Math.max(R.x + 4, p.x + r + 7), y = clamp(p.y, R.y + 14, R.y + R.h - 16), o = { a, align: left ? 'r' as const : 'l' as const }; b.text(head, x, y - 6, col, { size, face: 'bold', ...o }); if (more) b.text(more, x, y + 7, age > 10 || k.jammed ? C.caution : C.dim, { size: 10, ...o });
  }
}
const DIAMOND = {};

function mission(c: Ctx, ch: Chart, d: Drone, small: boolean): void {
  const m = d.mission; if (!m) return; const b = c.b, p = ch.toSheet(d.pose.x, d.pose.y), on = act(c, 'drone', d.id), a = on ? 1 : 0.45; if (small && !on) return;
  if ('x' in m) { const q = ch.toSheet(m.x, m.y); b.dashed([p, q], 1.25, on ? C.select : C.ink, a, 6, 5); if ('r' in m) b.dashedRing(q.x, q.y, Math.max(5, m.r * ch.scale), 1.25, on ? C.select : C.ink, a, 3, 4); else b.ring(q.x, q.y, 5, 1.25, on ? C.select : C.ink, a); }
  else if ('contact' in m) { const k = c.s.contacts.find((x) => x.id === m.contact); if (k) b.dashed([p, ch.toSheet(k.x, k.y)], 1.25, on ? C.select : C.ink, a, 6, 5); }
}
function drone(c: Ctx, ch: Chart, d: Drone, small: boolean): void {
  const b = c.b, lost = d.link === 'lost', k = lost ? { x: d.lastKnown.x, y: d.lastKnown.y } : { x: lerp(d.pose.px, d.pose.x, c.alpha), y: lerp(d.pose.py, d.pose.y, c.alpha) }, p = ch.toSheet(k.x, k.y), on = act(c, 'drone', d.id) || sameRef(c.game.ui.hover, { kind: 'drone', id: d.id }), col = on ? C.select : C.ink, dir = d.pose.h - shipHeading(c);
  if (small) { b.arrow(p.x + Math.cos(dir) * 5, p.y + Math.sin(dir) * 5, dir, 9, col, lost ? 0.4 : 1); if (on) { const left = p.x > ch.rect.x + ch.rect.w - 44; b.text(d.tail, p.x + (left ? -8 : 8), Math.max(ch.rect.y + 9, p.y - 6), col, { size: 10, face: 'bold', align: left ? 'r' : 'l' }); } return; }
  drawAirframe(b, { type: d.type, x: p.x, y: p.y, h: dir, s: 1.3, style: lost ? 'dots' : 'solid', fold: 0, units: d.units, color: col, a: lost ? 0.5 : 1 });
  const R = ch.rect, under = p.y + (lost ? 36 : 24) < R.y + R.h, ty = under ? p.y + 17 : p.y - 17; b.text(d.tail, clamp(p.x, R.x + 18, R.x + R.w - 18), Math.max(R.y + 9, ty), col, { size: 11, face: 'bold', align: 'c' }); if (lost) b.text(`no link ${mmss(c.s.time - (d.linkLostAt ?? c.s.time))}`, clamp(p.x, R.x + 36, R.x + R.w - 36), under ? p.y + 30 : p.y - 30, C.caution, { size: 10, align: 'c' });
}
export { TAU };
