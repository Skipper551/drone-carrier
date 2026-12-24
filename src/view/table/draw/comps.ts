import type { CompDef } from '../../../sim/data/layout.ts';
import type { CompState, Ref, Team } from '../../../sim/index.ts';
import { compDef } from '../../../sim/index.ts';
import { BULKHEADS, CATS, COMPS, DOORS, HANGAR, LIFTS, type DoorDef } from '../../../sim/data/layout.ts';
import { gearOn } from '../../../sim/systems/damage/gear.ts';
import { clamp, flagAt, mmss, sameRef, type Ctx } from '../ctx.ts';
import { roomName, watch, type Watch } from '../damage.ts';
import type { LevelView } from '../layout.ts';
import { C } from '../theme.ts';

/** Short names for rooms too narrow for the full one. */
const SHORT: Record<string, string> = { STG: 'Steering', ENP: 'Engines port', ENS: 'Engines stbd', RCT: 'Reactor', PMP: 'Pumps', CHG: 'Chargers', MGA: 'Aft mag.', LIF: 'Life supp.', SCK: 'Sick bay', OPS: 'Ops', QTR: 'Quarters', MGF: 'Fwd mag.', STR: 'Stores', WKS: 'Shop', SEN: 'Sensors', CAT: 'Capacitors' };
const pct = (v: number): string => `${Math.max(1, Math.round(v * 100))}%`;
const box = (v: LevelView, d: CompDef): { x: number; y: number; w: number; h: number } => ({ x: v.x + d.x0 * v.s, y: v.y + d.y0 * v.s, w: (d.x1 - d.x0) * v.s, h: (d.y1 - d.y0) * v.s });
/** A fixed scatter, so smoke and flames keep their shape from frame to frame. */
const rnd = (i: number, k: number): number => { const x = Math.imul(i * 374761393 + k * 668265263, 1274126177); return ((x ^ (x >>> 15)) >>> 0) / 4294967296; };

// ---------------------------------------------------------------- what it looks like

/** Water, smoke and flames where they are, on whichever decks are shown. Lies under airframes and words. */
export function fires(c: Ctx): void {
  const { b, s } = c, slow = c.game.settings.reducedMotion ? 0 : c.now, small = c.game.ui.layer === 'sea';
  COMPS.forEach((d, n) => {
    const v = c.V[d.level], st = s.comps[n]!; if (v.a < 0.5 || (d.level === 2 && c.game.ui.layer !== 'comps')) return; const r = box(v, d); if (d.level === 2) b.rect(r.x, r.y, r.w, r.h, C.ground, 0.6);
    // A room is scarred all over, a deck only where it was hit.
    if (st.health < 0.985) { if (d.level === 2) b.rect(r.x, r.y, r.w, r.h, C.edge, 0.1 + 0.25 * (1 - st.health), 'cross', 11, 1); else b.disc(v.x + st.seat.x * v.s, v.y + st.seat.y * v.s, (5 + 12 * (1 - st.health)) * v.s, C.ground, 0.4); }
    // Water stands at its level, as in a glass.
    if (st.water > 0.02) { const h = r.h * Math.min(1, st.water), y = r.y + r.h - h; b.rect(r.x, y, r.w, h, C.wind, 0.42); b.line(r.x, y, r.x + r.w, y, 2, C.wind); }
    if (st.heat > 0.22 && st.fire <= 0) b.frame(r.x + 3, r.y + 3, r.w - 6, r.h - 6, 5, C.caution, clamp(st.heat, 0.25, 0.8));
    if (st.fire <= 0 && st.smoke < 0.06) return; b.clip(r.x, r.y, r.w, r.h); const fx = v.x + st.seat.x * v.s, fy = v.y + st.seat.y * v.s;
    if (st.fire > 0) {
      const R = Math.min(Math.max(r.w, r.h) * 0.75, (4 + 15 * Math.sqrt(st.fire)) * v.s), blob = (k: number, col: number, a: number, fill: 'solid' | 'cross'): void => { const pts = Array.from({ length: 16 }, (_, i) => { const w = R * k * (0.72 + 0.28 * Math.sin(i * 2.4 + slow * 5 + rnd(i, n) * 6)); return { x: fx + Math.cos((i / 16) * Math.PI * 2) * w, y: fy + Math.sin((i / 16) * Math.PI * 2) * w }; }); for (let i = 0; i < 16; i++) b.poly([{ x: fx, y: fy }, pts[i]!, pts[(i + 1) % 16]!], col, a, fill, TRI); };
      blob(1, C.bad, 0.62, 'solid'); blob(0.55, C.caution, 0.8, 'solid');
    }
    // On the open deck the smoke trails off downwind. Below it hangs in the room.
    const many = Math.min(small ? 6 : 26, Math.ceil((st.smoke * r.w * r.h) / (d.level === 0 ? 2600 : 420))), h = s.ship.heading, wa = s.env.windFrom - h + Math.PI, ax = Math.cos(wa) * s.env.windSpeed - s.ship.speed, ay = Math.sin(wa) * s.env.windSpeed, al = Math.max(0.1, Math.hypot(ax, ay));
    for (let i = 0; i < many; i++) {
      if (d.level === 0) { const k = (rnd(i, n) + slow * 0.09) % 1, go = k * 46 * v.s; b.disc(fx + (ax / al) * go + (rnd(i, 7) - 0.5) * 16 * v.s * (0.3 + k), fy + (ay / al) * go + (rnd(i, 9) - 0.5) * 16 * v.s * (0.3 + k), (1.5 + 3.5 * k) * v.s, C.dim, 0.4 * (1 - k)); }
      else b.disc(r.x + ((rnd(i, n) + slow * 0.012 * (0.5 + rnd(i, 3))) % 1) * r.w, r.y + rnd(i, n + 31) * r.h, 6 + 9 * rnd(i, 5), C.dim, 0.12 + 0.24 * st.smoke);
    }
    b.unclip();
  });
}
const TRI = {};

interface Line { t: string; col: number; bold: boolean }
/** What is the matter with a room, worst first, in words that need no legend. */
export function roomLines(w: Watch, st: CompState): Line[] {
  const out: Line[] = [], x = w.by.get(st.id), mag = w.mags[st.id], say = (t: string, col: number, bold = false): void => { out.push({ t, col, bold }); };
  if (mag && mag.flooded < 1 && mag.valves) say(`FLOODING ${pct(mag.flooded)}`, C.wind, true); else if (mag && mag.flooded >= 1) say('FLOODED', C.wind, true); else if (mag) say(mag.seconds !== null ? `GOES UP IN ${mmss(mag.seconds)}` : `HEATING ${pct(mag.danger)}`, mag.seconds !== null ? C.bad : C.caution, true);
  const shut = w.trapped.filter((t) => t.comp === st.id); if (shut.length) say(`AIR ${mmss(Math.min(...shut.map((t) => t.air)))}`, C.bad, true);
  if (st.fire > 0) say(`FIRE ${pct(st.fire)}`, C.bad, true);
  if (st.water > 0.04 && !(mag && mag.flooded > 0)) say(`${st.breach > 0 ? 'LEAK' : 'WATER'} ${pct(st.water)}`, C.wind, true); else if (st.breach > 0) say('LEAK', C.wind, true);
  if (st.smoke > 0.2 && st.fire <= 0) say('SMOKE', C.ink); if (st.heat > 0.3 && st.fire <= 0 && !mag) say('HOT', C.caution);
  if (st.health < 0.985) say(st.health <= 0.02 ? 'DESTROYED' : `WORKS AT ${pct(st.health)}`, st.health <= 0.02 ? C.bad : C.caution);
  if (x?.kind === 'fire') { const next = Math.min(x.next?.t ?? Infinity, x.lostIn ?? Infinity); if (x.outIn !== null && x.outIn < next) say(`out in ${mmss(x.outIn)}`, C.ink); else if (x.lostIn !== null && x.lostIn < (x.next?.t ?? Infinity)) say(`lost in ${mmss(x.lostIn)}`, C.ink); } else if (x?.fullIn) say(`full in ${mmss(x.fullIn)}`, C.ink);
  return out;
}
function lines(c: Ctx, list: Line[], x: number, y: number, size: number): void { list.forEach((l, i) => { c.b.plate(l.t, x, y + (i - (list.length - 1) / 2) * (size + 3), l.col, { size, align: 'c', bgA: 0.82, ...(l.bold ? { face: 'bold' as const } : {}) }); }); }

// ---------------------------------------------------------------- the compartment layer

/** Layer 3: every room on its deck, what is wrong in it, and where that goes next. */
export function comps(c: Ctx): void {
  const { b, s } = c, ui = c.game.ui, w = watch(s); if (ui.layer !== 'comps') { decks(c, w); return; }
  // What stands in the rooms already: the teams, the ladders and the clocks of the spreading fire. Words go beside them.
  const busy: Box[] = [], soon = [...w.catches].filter(([, x]) => x.t < 420).sort((p, q) => p[1].t - q[1].t);
  for (const t of s.teams) { const p = c.act.teamAt(t.id); if (p) busy.push({ x: p.x - 12, y: p.y - 12, w: 24, h: 24 }); }
  for (const l of DOORS) if (l.ladder) for (const v of [c.V[1], c.V[2]]) if (v.a > 0.5) busy.push({ x: v.x + l.x * v.s - 6, y: v.y + l.y * v.s - 7, w: 12, h: 14 });
  soon.forEach(([id, x], i) => { const m = arrowAt(c, id, x); if (m && i < CLOCKS) busy.push({ x: m.tx - 16, y: m.ty - 8, w: 32, h: 16 }); });
  COMPS.forEach((d, n) => {
    const v = c.V[d.level]; if (v.a < 0.5) return; const st = s.comps[n]!, r = box(v, d), ref: Ref = { kind: 'comp', id: d.id }, on = c.act.selected(ref), hot = sameRef(ui.hover, ref), drop = c.act.drag?.kind === 'team' && c.act.drag.target?.kind === 'comp' && c.act.drag.target.id === d.id;
    // The flight deck is one open floor: thin lines show where one part ends.
    if (d.level > 0 || on || hot || drop) b.frame(r.x, r.y, r.w, r.h, on || hot || drop ? 2 : 1, on || drop ? C.select : hot ? C.ink : C.deckLine); else if (d.x1 < 100) b.line(r.x + r.w, r.y + 4, r.x + r.w, r.y + r.h - 4, 1, C.deckLine, 0.7);
    const bad = roomLines(w, st), here = d.level === 2 ? c.act.crewIn(d.id) : 0; if (d.level < 2 && !bad.length && !hot && !on) return;
    const size = r.w < 48 ? 8.5 : r.w < 90 ? 10 : 11, name = b.textWidth(d.name, size) < r.w - 8 - (here && r.h < 46 ? 23 : 0) ? d.name : SHORT[d.id] ?? d.name, room = Math.max(2, Math.floor((r.h - 2) / (size + 3)));
    const all = [{ t: name, col: C.ink, bold: false }, ...bad].slice(0, room), x0 = d.level < 2 && st.fire > 0 ? clamp(v.x + st.seat.x * v.s, r.x + 50, r.x + r.w - 50) : r.x + r.w / 2;
    // Fewer words rather than words on top of a team: the least pressing line goes first.
    for (;;) {
      const high = (all.length * (size + 3)) / 2, wide = Math.max(...all.map((l) => b.textWidth(l.t, size, l.bold ? 'bold' : 'sans'))) / 2 + 5; let best = { x: x0, y: r.y + r.h / 2, over: Infinity, cost: Infinity };
      for (let y = r.y + high + 1; y <= Math.max(r.y + high + 1, r.y + r.h - high - 1); y += 5) for (const x of [x0, r.x + wide + 2, r.x + r.w - wide - 2]) {
        if (x - wide < r.x - 3 || x + wide > r.x + r.w + 3) { if (x !== x0) continue; } let over = 0; for (const t of busy) over += Math.max(0, Math.min(x + wide, t.x + t.w) - Math.max(x - wide, t.x)) * Math.max(0, Math.min(y + high, t.y + t.h) - Math.max(y - high, t.y));
        const cost = over * 3 + Math.abs(y - r.y - r.h / 2) + Math.abs(x - x0) * 0.7; if (cost < best.cost) best = { x, y, over, cost };
      }
      if (best.over > 60 && all.length > 2) { all.pop(); continue; } lines(c, all, best.x, best.y, size); break;
    }
  });
  soon.forEach(([id, x], i) => spread(c, id, x, i < CLOCKS));
  doors(c, w);
  crew(c);
}

/** Only the walls that go first carry a clock. The others are marked, and the pointer tells the time. */
const CLOCKS = 3;
/** The middle of the wall between the fire and the room it goes to, and where the clock stands. Null when it comes from another deck. */
function arrowAt(c: Ctx, id: string, x: { from: string | null }): { mx: number; my: number; ux: number; uy: number; dir: number; tx: number; ty: number } | null {
  const d = compDef(id), v = c.V[d.level], f = x.from ? compDef(x.from) : null; if (!f || f.level !== d.level || v.a < 0.5) return null;
  const x0 = Math.max(d.x0, f.x0), x1 = Math.min(d.x1, f.x1), y0 = Math.max(d.y0, f.y0), y1 = Math.min(d.y1, f.y1), mx = v.x + ((x0 + x1) / 2) * v.s, my = v.y + ((y0 + y1) / 2) * v.s, dir = x1 - x0 < y1 - y0 ? (d.x0 >= f.x1 - 0.1 ? 0 : Math.PI) : d.y0 >= f.y1 - 0.1 ? Math.PI / 2 : -Math.PI / 2, ux = Math.cos(dir), uy = Math.sin(dir); return { mx, my, ux, uy, dir, tx: mx + ux * 30, ty: my + uy * 24 };
}
/** Where the fire goes next: an arrow through the wall and the time it takes. */
function spread(c: Ctx, id: string, x: { from: string | null; t: number }, clock: boolean): void {
  const b = c.b, d = compDef(id), v = c.V[d.level], r = box(v, d), beat = c.game.settings.reducedMotion ? 0.9 : 0.65 + 0.35 * Math.sin(c.now * 4), a = x.t < 60 ? beat : clock ? 0.85 : 0.5; b.dashed([{ x: r.x + 2, y: r.y + 2 }, { x: r.x + r.w - 2, y: r.y + 2 }, { x: r.x + r.w - 2, y: r.y + r.h - 2 }, { x: r.x + 2, y: r.y + r.h - 2 }], 2, C.bad, a, 6, 4, 0, true);
  const m = arrowAt(c, id, x); if (!m) { if (clock) b.plate(`FIRE IN ${mmss(x.t)}`, r.x + r.w / 2, r.y + r.h - 9, C.bad, { size: 10, face: 'bold', align: 'c', edge: C.bad }); return; }
  b.line(m.mx - m.ux * 13, m.my - m.uy * 13, m.mx + m.ux * 6, m.my + m.uy * 6, 5, C.ground); b.line(m.mx - m.ux * 13, m.my - m.uy * 13, m.mx + m.ux * 6, m.my + m.uy * 6, 3, C.bad); b.arrow(m.mx + m.ux * 15, m.my + m.uy * 15, m.dir, 11, C.bad); if (clock) b.plate(mmss(x.t), m.tx, m.ty, C.bad, { size: 10, face: 'bold', align: 'c', edge: C.bad });
}

const upright = (d: DoorDef): boolean => { const a = compDef(d.a), b = compDef(d.b); return Math.abs(a.x1 - b.x0) < 0.2 || Math.abs(b.x1 - a.x0) < 0.2; };
/** A gap in the wall, a bar across it, or a bar with clamps. Ladders have rungs. */
function doors(c: Ctx, w: Watch): void {
  const b = c.b, s = c.s, jail = new Set(w.trapped.map((x) => x.door));
  for (const d of DOORS) {
    const st = s.doors.find((x) => x.id === d.id); if (!st || (compDef(d.a).level === 0 && compDef(d.b).level === 0)) continue; const hot = sameRef(c.game.ui.hover, { kind: 'door', id: d.id }) || c.act.selected({ kind: 'door', id: d.id }), col = jail.has(d.id) ? C.bad : hot ? C.select : C.ink;
    for (const l of c.act.doorLevels(d.a, d.b).filter((x, i, xs) => xs.indexOf(x) === i)) {
      const v = c.V[l as 0 | 1 | 2]; if (v.a < 0.5) continue; const x = v.x + d.x * v.s, y = v.y + d.y * v.s, k = d.ladder ? 5 : 6;
      if (d.ladder) { b.rect(x - 5, y - 6, 10, 12, C.ground); if (st.state === 'open') { b.line(x - 4, y - 6, x - 4, y + 6, 1.25, col); b.line(x + 4, y - 6, x + 4, y + 6, 1.25, col); for (const i of [-3.5, 0, 3.5]) b.line(x - 4, y + i, x + 4, y + i, 1, col); } else b.rect(x - 5, y - 6, 10, 12, col); }
      else { const vert = upright(d), t = st.state === 'open' ? 6 : 4, q0 = (along: number, across: number): [number, number, number, number] => vert ? [x - across / 2, y - along / 2, across, along] : [x - along / 2, y - across / 2, along, across]; b.rect(...q0(k * 2 + 2, t + 3), C.ground); if (st.state === 'open') { for (const i of [-k - 1, k + 1]) if (vert) b.line(x - 4, y + i, x + 4, y + i, 2, col); else b.line(x + i, y - 4, x + i, y + 4, 2, col); } else b.rect(...q0(k * 2 + 2, t), col); }
      if (st.cause?.by === 'rule') flagAt(c, st.cause, x + 11, y);
      if (st.state === 'sealed') b.frame(x - 9, y - 9, 18, 18, 2, col); else if (hot) b.ring(x, y, 11, 1.5, C.select);
    }
  }
  bulkheads(c);
}
/** The big hangar doors run right across. */
function bulkheads(c: Ctx): void { const v = c.V[1]; if (v.a < 0.5) return; for (const h of BULKHEADS) { const st = c.s.doors.find((x) => x.id === h.door)?.state; if (!st || st === 'open') continue; const x = v.x + h.x * v.s; c.b.line(x, v.y + HANGAR.y0 * v.s, x, v.y + HANGAR.y1 * v.s, st === 'sealed' ? 6 : 4, C.ink); } }

// ---------------------------------------------------------------- people

export const code = (t: Team): string => t.callsign.charAt(0) + t.callsign.slice(-1);
const BUSY = ['firefight', 'patch', 'fix', 'treat', 'clear', 'abandon'];
/** The twelve teams. Solid when they are at work on damage or running to it, red when they cannot get out. */
function crew(c: Ctx): void {
  const b = c.b;
  for (const t of c.s.teams) {
    const p = c.act.teamAt(t.id); if (!p) continue; const ref: Ref = { kind: 'team', id: t.id }, on = c.act.selected(ref), hot = sameRef(c.game.ui.hover, ref); if (c.game.ui.layer !== 'comps' && !on && !hot && !BUSY.includes(t.task.kind) && !t.trapped) continue;
    const busy = BUSY.includes(t.task.kind), held = c.act.drag?.kind === 'team' && c.act.drag.ids[0] === t.id; if (t.route.length && !held) walk(c, t.comp, p, t.route, on || hot ? C.select : C.ink, on || hot ? 1 : busy ? 0.6 : 0.3, false);
    token(c, p.x, p.y, code(t), { busy, on: on || hot, trapped: t.trapped, a: held ? 0.35 : 1 }); if (t.taskSource.by === 'rule' && !held) flagAt(c, t.taskSource, p.x + 13, p.y); const hurt = t.members.filter((m) => m.state === 'hurt' && m.care === 'team').length; if (hurt) b.plate(`${hurt} hurt`, p.x, p.y + 15, C.caution, { size: 9, face: 'bold', align: 'c' });
  }
}
export function token(c: Ctx, x: number, y: number, name: string, o: { busy: boolean; on: boolean; trapped: boolean; a?: number }): void {
  const b = c.b, a = o.a ?? 1, fill = o.trapped ? C.bad : o.busy ? C.ink : C.ground; b.disc(x, y, 11.5, C.ground, a); b.disc(x, y, 9.5, fill, a); b.ring(x, y, 9.5, o.on ? 2.5 : 1.5, o.on ? C.select : o.trapped ? C.bad : C.ink, a); b.text(name, x, y + 0.5, fill === C.ground ? C.ink : C.ground, { size: 10, face: 'bold', align: 'c', a });
}
/** The way through the doors, deck by deck. */
export function walk(c: Ctx, from: string, at: { x: number; y: number }, rooms: readonly string[], col: number, a: number, strong: boolean): { x: number; y: number } {
  const b = c.b; let comp = from, p = { x: at.x, y: at.y }; const sheet = (l: 0 | 1 | 2, x: number, y: number): { x: number; y: number } | null => { const v = c.V[l]; return v.a > 0.5 ? { x: v.x + x * v.s, y: v.y + y * v.s } : null; }, go = (n: { x: number; y: number }, link = false): void => { b.dashed([p, n], strong ? 2.5 : 1.5, col, link ? a * 0.6 : a, link ? 2 : 7, 5); p = n; };
  for (const r of rooms) { const d = DOORS.find((x) => (x.a === comp && x.b === r) || (x.b === comp && x.a === r)); if (d) for (const id of [comp, r]) { const n = sheet(compDef(id).level, d.x, d.y); if (n && Math.hypot(n.x - p.x, n.y - p.y) > 1) go(n, id === r); } comp = r; }
  if (rooms.length) { const d = compDef(comp), st = c.s.comps.find((x) => x.id === comp)!, big = d.x1 - d.x0 > 40, n = sheet(d.level, big && st.fire > 0 ? st.seat.x : (d.x0 + d.x1) / 2, big && st.fire > 0 ? st.seat.y : (d.y0 + d.y1) / 2); if (n) go(n); } return p;
}

// ---------------------------------------------------------------- on the flight deck and hangar layers

type Box = { x: number; y: number; w: number; h: number };
/** What is already written on the flight deck and must stay readable: the launch and landing plates, and the airframes. */
function taken(c: Ctx): Box[] {
  const v = c.V[0], out: Box[] = [{ x: v.x - 93 * v.s, y: v.y - 23 * v.s, w: 215, h: 74 }], at = c.act.placed; for (const id of ['C1', 'C2'] as const) { const g = CATS[id].from; out.push({ x: v.x + (g.x - 8) * v.s, y: v.y + g.y * v.s - 17, w: c.act.plateW[id] ? 30 * v.s : 14 * v.s, h: 46 }, { x: v.x + 74 * v.s, y: v.y + g.y * v.s - 17, w: 90, h: 34 }); }
  for (const list of at.values()) { const p = list[0]!; if (p.a > 0.2) out.push({ x: p.x - 24, y: p.y - 24, w: 48, h: 48 }); } return out;
}
/** Write beside a point without covering anything, with a line back to it when it had to move. */
function beside(c: Ctx, list: Line[], p: { x: number; y: number }, size: number, busy: Box[], edge?: number): Box {
  const b = c.b, w = Math.max(...list.map((l) => b.textWidth(l.t, size, l.bold ? 'bold' : 'sans'))) + 12, h = list.length * (size + 3) + 4, m = c.L.main; let best: Box = { x: p.x - w / 2, y: p.y - h / 2, w, h }, cost = Infinity;
  for (const dy of [0, 34, -34, 62, -62, 92, -92]) for (const dx of [0, 70, -70, 130, -130, 190, -190]) {
    const q = { x: clamp(p.x + dx - w / 2, m.x + 4, m.x + m.w - w - 4), y: clamp(p.y + dy - h / 2, m.y + 4, m.y + m.h - h - 4), w, h }; let k = Math.hypot(dx, dy * 1.4) + (dx === 0 && dy === 0 ? 25 : 0); for (const t of busy) k += Math.max(0, Math.min(q.x + w, t.x + t.w) - Math.max(q.x, t.x)) * Math.max(0, Math.min(q.y + h, t.y + t.h) - Math.max(q.y, t.y)) * 0.6; if (k < cost) { cost = k; best = q; }
  }
  const cx = best.x + w / 2, cy = best.y + h / 2; if (Math.hypot(cx - p.x, cy - p.y) > 30) b.line(p.x, p.y, cx, cy, 1.25, list[0]!.col, 0.9); if (edge !== undefined) { b.rect(best.x, best.y, w, h, C.ground, 0.9); b.frame(best.x, best.y, w, h, 1, edge); }
  lines(c, list, cx, cy, size); busy.push(best); return best;
}

/** Trouble as seen from the plan of the decks: what burns there, what burns below, and what is broken. */
function decks(c: Ctx, w: Watch): void {
  const { b, s } = c, layer = c.game.ui.layer, below = c.act.below; below.length = 0; if (layer === 'sea') return; bulkheads(c); const busy = taken(c);
  COMPS.forEach((d, n) => { if (d.level === 2 || c.V[d.level].a < 0.5) return; const st = s.comps[n]!, x = w.by.get(d.id), cat = w.catches.get(d.id), v = c.V[d.level], r = box(v, d), at = { x: v.x + st.seat.x * v.s, y: v.y + st.seat.y * v.s }, say = roomLines(w, st).slice(0, 3); if (x && say.length) { busy.push({ x: at.x - 26, y: at.y - 26, w: 52, h: 52 }); beside(c, say, at, 12, busy, x.fire > 0 ? C.bad : C.dim); } else if (cat && cat.t < 420) b.plate(`FIRE IN ${mmss(cat.t)}`, r.x + r.w / 2, r.y + 14, C.bad, { size: 11, face: 'bold', align: 'c', edge: C.bad }); });
  // Rooms further down cannot be seen from here, so they are marked where they lie.
  const v = c.V[1]; if (v.a > 0.5) for (const x of w.list) {
    const d = compDef(x.comp); if (d.level !== 2 || below.length >= 4 || !(x.fire > 0 || x.water > 0.08 || w.catches.has(x.comp))) continue; const r = box(v, d), col = x.fire > 0 ? C.bad : x.water > 0.08 ? C.wind : C.caution;
    // The words stand under the room, one row higher for every mark they would run into.
    const mag = w.mags[x.comp], up = mag && !mag.valves ? mag.seconds : null, what = up !== null ? `GOES UP IN ${mmss(up)}` : x.fire > 0 ? `FIRE ${pct(x.fire)}` : x.water > 0.08 ? `WATER ${pct(x.water)}` : 'HEATING UP', t = `BELOW: ${what}, ${roomName(x.comp)}`, half = b.textWidth(t, 11, 'bold') / 2 + 6, px = clamp(r.x + r.w / 2, c.L.main.x + half, c.L.main.x + c.L.main.w - half); let py = v.y + (HANGAR.y1 - 3) * v.s; while (below.some((o) => Math.abs(o.y + o.h / 2 - py) < 18 && o.x < px + half && o.x + o.w > px - half)) py -= 19;
    b.dashed([{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }], 1.5, col, 0.9, 5, 4, 0, true);
    const p = b.plate(t, px, py, col, { size: 11, face: 'bold', align: 'c', edge: col, bgA: 0.92 }); below.push({ id: x.comp, ...p });
  }
  broken(c, busy); crew(c);
}
/** Lifts, catapults and wires that work badly or not at all, and who is seeing to them. */
function broken(c: Ctx, busy: Box[]): void {
  for (const g of gearOn(c.s, 0)) {
    if (g.health > 0.95 || !['lift', 'cat'].includes(g.ref.kind)) continue; const v = c.V[0], id = String(g.ref.id), p = g.ref.kind === 'lift' ? LIFTS[id as 'L1'] : { x: CATS[id as 'C1'].from.x + 34, y: CATS[id as 'C1'].from.y }, down = g.health <= g.dead, who = c.s.teams.find((t) => t.task.kind === 'fix' && g.comps.includes(t.task.comp));
    const col = down ? C.bad : C.caution; beside(c, [{ t: `${g.name} ${down ? 'is down' : `at ${pct(g.health)}`}`, col, bold: true }, ...(who ? [{ t: `${who.callsign} is on it`, col: C.ink, bold: false }] : [])], { x: v.x + p.x * v.s, y: v.y + p.y * v.s }, 11, busy, col);
  }
}
/** The team in the hand: where it would go, how, and into what. */
export function crewInHand(c: Ctx, id: number): void {
  const t = c.s.teams.find((x) => x.id === id), d = c.act.drag; if (!t || !d) return; const p = c.act.teamAt(id), bad = d.chip?.tone === 'no'; if (p && d.crew?.ok && d.crew.rooms.length) walk(c, t.comp, p, d.crew.rooms, bad ? C.dim : C.select, 0.95, true);
  token(c, d.x, d.y, code(t), { busy: !bad, on: true, trapped: t.trapped });
}
