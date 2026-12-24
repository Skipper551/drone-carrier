import type { Drone, SpotId } from '../../../sim/index.ts';
import { airborne, findDrone, spotDef } from '../../../sim/index.ts';
import { wrapPi } from '../../../sim/core/math.ts';
import { STRIP } from '../../../sim/data/layout.ts';
import { freeSpots } from '../actions.ts';
import { clamp, halfSpan, lerp, onStrip, STRIP_ANGLE, STRIP_LEN, type Ctx } from '../ctx.ts';
import { missionFor, type Drag } from '../interact.ts';
import { toSheet } from '../layout.ts';
import { drawAirframe } from '../silhouettes.ts';
import { C } from '../theme.ts';
import { crewInHand } from './comps.ts';
import { route } from './deck.ts';
import { blocker, ghost } from './drones.ts';

/** What is in the hand has weight: it trails a little, turns to fit, and leans into a spot that will take it. */
const held = { on: false, x: 0, y: 0, h: 0, s: 1, lift: 0 };

/** The spot a drop would use, when the target is a spot or a zone. */
function landing(c: Ctx, a: Drone, d: Drag): SpotId | null {
  const t = d.target; if (!t) return null; if (t.kind === 'spot') return t.spot; if (t.kind === 'zone') return t.spots.find((x) => freeSpots(c.s, a, spotDef(x).level).includes(x)) ?? null; return null;
}

export function hand(c: Ctx): void {
  const { b, act, s } = c, d = act.drag; if (!d || d.kind === 'pan') { held.on = false; return; } b.lum = 1;
  if (d.kind !== 'drone') { if (d.kind === 'team') crewInHand(c, d.ids[0]!); else if (d.kind === 'mount' && d.target?.kind !== 'sea') b.ring(d.x, d.y, 12, 1.5, C.select, 0.8); else { b.disc(d.x, d.y, 10, C.ground); b.ring(d.x, d.y, 10, 2, C.select); b.disc(d.x, d.y, 3, C.select); } return; }
  const a = findDrone(s, d.ids[0]!); if (!a) return; const t = d.target, tone = d.chip?.tone, bad = tone === 'no', up = airborne(a), spot = landing(c, a, d), chart = act.overChart(d.x, d.y);
  const from = act.placed.get(a.id)?.[0]; let wx = d.x + d.gx, wy = d.y + d.gy, wh = a.pose.h, ws = held.on ? held.s : from?.s ?? 5; const deck = act.deckAt(d.x, d.y, 30);

  // The way there, and the footprint it would stand on.
  if (d.preview && d.preview.legs.length) route(c, d.preview.legs, halfSpan({ ...a, fold: 1 }) + 0.6, { held: false, strong: true, via: d.preview.via, color: bad ? C.dim : C.ink, a: bad ? 0.6 : 1 });
  if (spot) {
    const sp = spotDef(spot), v = c.V[sp.level], p = toSheet(v, sp.x, sp.y); ghost(c, a, p.x, p.y, sp.h, v.s, 1, bad ? C.dim : C.select, bad || tone === 'wait');
    // A light pull, never enough to hide where the pointer is.
    if (t?.kind === 'spot' && !bad) { const k = clamp(1.25 - Math.hypot(p.x - wx, p.y - wy) / (11 * v.s), 0, 0.72); wx = lerp(wx, p.x, k); wy = lerp(wy, p.y, k); } if (!bad) wh = sp.h; ws = v.s;
  } else if (deck && deck.level !== 2) ws = c.V[deck.level].s;
  if (t?.kind === 'strip') { const v = c.V[0], w = STRIP.width / 2, q = [onStrip(0, -w), onStrip(STRIP_LEN, -w), onStrip(STRIP_LEN, w), onStrip(0, w)].map((p) => toSheet(v, p.x, p.y)); b.polyline(q, 2.5, C.select, 1, true); wh = STRIP_ANGLE; }
  if (chart) {
    ws = 1.4; const m = t?.kind === 'sea' ? missionFor(s, a, t) : null;
    if (m && typeof m !== 'string') { const at = up ? a.pose : s.ship, o = chart.toSheet(at.x, at.y); b.clip(chart.rect.x, chart.rect.y, chart.rect.w, chart.rect.h); b.dashed([o, { x: d.x, y: d.y }], 1.5, C.select, 0.9, 6, 5); if ('r' in m) b.dashedRing(d.x, d.y, Math.max(8, m.r * chart.scale), 1.5, C.select, 1, 5, 4); b.unclip(); wh = Math.atan2(d.y - o.y, d.x - o.x); }
  }
  for (const r of d.chip?.refs ?? []) if (r.kind === 'drone' && Number(r.id) !== a.id) { blocker(c, Number(r.id)); }

  if (!held.on) Object.assign(held, { on: true, x: from?.x ?? wx, y: from?.y ?? wy, h: from?.h ?? a.pose.h, s: from?.s ?? ws, lift: 0 });
  const quick = c.game.settings.reducedMotion ? 1 : 1 - Math.exp(-c.dt * 38), soft = c.game.settings.reducedMotion ? 1 : 1 - Math.exp(-c.dt * 13);
  held.x += (wx - held.x) * quick; held.y += (wy - held.y) * quick; held.h += wrapPi(wh - held.h) * soft; held.s += (ws - held.s) * soft; held.lift += (1 - held.lift) * soft;
  const look = { type: a.type, h: held.h, fold: chart || up ? 0 : a.fold, units: a.units }, k = held.s * (1 + 0.07 * held.lift), sh = 5 * held.lift;
  // Over a panel the page draws the airframe, since the page lies above the glass.
  for (let i = Math.min(3, d.ids.length) - 1; i > 0; i--) drawAirframe(b, { ...look, x: held.x + i * 7, y: held.y + i * 7, s: k, style: 'solid', color: C.dim, a: 0.8, halo: 2 });
  drawAirframe(b, { ...look, x: held.x + sh, y: held.y + sh, s: k, style: 'solid', color: C.ground, a: 0.55 }); drawAirframe(b, { ...look, x: held.x, y: held.y, s: k, style: 'solid', color: bad ? C.dim : C.select, a: 1, halo: 2 });
  if (d.ids.length > 1) b.plate(String(d.ids.length), held.x + 4 * k, held.y - 4 * k, C.select, { size: 12, face: 'bold', edge: C.select });

}
