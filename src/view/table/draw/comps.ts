import { COMPS, DOORS } from '../../../sim/data/layout.ts';
import { sameRef, type Ctx } from '../ctx.ts';
import { C } from '../theme.ts';

/** Short names for rooms too narrow for the full one. */
const SHORT: Record<string, string> = { STG: 'Steering', ENP: 'Engines port', ENS: 'Engines stbd', RCT: 'Reactor', PMP: 'Pumps', CHG: 'Chargers', MGA: 'Aft mag.', LIF: 'Life supp.', SCK: 'Sick bay', OPS: 'Ops', QTR: 'Quarters', MGF: 'Fwd mag.', STR: 'Stores', WKS: 'Shop', SEN: 'Sensors', CAT: 'Capacitors' };

/** Layer 3: every compartment on its deck, with doors, fire, smoke, water and people. */
export function comps(c: Ctx): void {
  if (c.game.ui.layer !== 'comps') return; const b = c.b, s = c.s, ui = c.game.ui;
  for (const d of COMPS) {
    const v = c.V[d.level]; if (v.a < 0.5) continue; const st = s.comps.find((x) => x.id === d.id)!, x = v.x + d.x0 * v.s, y = v.y + d.y0 * v.s, w = (d.x1 - d.x0) * v.s, h = (d.y1 - d.y0) * v.s, on = c.act.selected({ kind: 'comp', id: d.id }), hot = sameRef(ui.hover, { kind: 'comp', id: d.id });
    if (d.level === 2) b.rect(x, y, w, h, C.ground, 0.6);
    if (st.water > 0.02) { b.rect(x, y + h * (1 - st.water), w, h * st.water, C.wind, 0.55); b.line(x, y + h * (1 - st.water), x + w, y + h * (1 - st.water), 1.5, C.wind); }
    if (st.smoke > 0.05) b.rect(x, y, w, h, C.dim, Math.min(0.6, st.smoke * 0.7), 'hatch', 9, 3); if (st.fire > 0.01) b.rect(x, y, w, h, C.bad, 0.35 + st.fire * 0.6, 'cross');
    b.frame(x, y, w, h, on || hot ? 2 : 1, on ? C.select : hot ? C.ink : C.deckLine, d.level === 0 ? 0.6 : 1);
    if (d.level === 2 || st.fire > 0.01 || st.water > 0.02 || hot || on) { const small = w < 90; b.plate(b.textWidth(d.name, 11) < w - 10 ? d.name : SHORT[d.id] ?? d.name, x + w / 2, y + h / 2 - (st.fire > 0.01 ? 7 : 0), st.health < 0.5 ? C.bad : C.ink, { size: small ? (w < 48 ? 8.5 : 10) : 11, align: 'c', bgA: 0.7 }); if (st.fire > 0.01) b.plate(`FIRE ${Math.round(st.fire * 100)}%`, x + w / 2, y + h / 2 + 9, C.bad, { size: 11, face: 'bold', align: 'c' }); }
  }
  for (const d of DOORS) {
    const a = COMPS.find((x) => x.id === d.a)!, v = c.V[a.level]; if (v.a < 0.5) continue; const st = s.doors.find((x) => x.id === d.id); if (!st) continue; const x = v.x + d.x * v.s, y = v.y + d.y * v.s, hot = sameRef(ui.hover, { kind: 'door', id: d.id }), col = hot ? C.select : C.ink;
    if (st.state === 'open') b.frame(x - 4, y - 4, 8, 8, 1.25, col, 0.9); else b.rect(x - 4, y - 4, 8, 8, col); if (st.state === 'sealed') b.frame(x - 7, y - 7, 14, 14, 1.5, col); if (d.ladder) b.line(x - 2.5, y, x + 2.5, y, 1.25, st.state === 'open' ? col : C.ground);
  }
  for (const t of s.teams) { const p = c.act.teamAt(t.id); if (!p) continue; const on = c.act.selected({ kind: 'team', id: t.id }), col = on ? C.select : C.ink; b.disc(p.x, p.y, 8, C.ground); b.ring(p.x, p.y, 8, on ? 2.5 : 1.75, t.trapped ? C.bad : col); b.text(t.kind.charAt(0).toUpperCase(), p.x, p.y, col, { size: 10, face: 'bold', align: 'c' }); }
}
