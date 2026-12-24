import type { Alarm, LampId } from '../../game/alarm.ts';
import { LAMPS } from '../../game/alarm.ts';
import { compDef, q, type SimState } from '../../sim/index.ts';
import { COMPS, DECK, DOORS, HULL_LINES } from '../../sim/data/layout.ts';
import type { Trouble } from '../../sim/systems/damage/forecast.ts';
import { C, css } from '../table/theme.ts';

type G2 = CanvasRenderingContext2D;
/** The damage control plot: a tall board, three decks side by side, bow up. */
export const PLOT = { w: 512, h: 806 };
const K = 2.88, TOP = 158, COL = [90, 256, 422] as const, NAMES = ['FLIGHT', 'HANGAR', 'BELOW'];
const font = (g: G2, px: number, bold = false, mono = false): void => { g.font = `${bold ? 700 : 400} ${px}px ${mono ? '"B612 Mono", monospace' : '"B612", sans-serif'}`; };
const px = (lv: 0 | 1 | 2, y: number): number => COL[lv] + y * K, py = (x: number): number => TOP + (DECK.x1 - x) * K;

let asked = -1, worst: Trouble | null = null, count = 0;
/** What matters most, asked once a second because looking ahead is not free. */
function headline(s: Readonly<SimState>): void { if (Math.abs(s.time - asked) < 1) return; asked = s.time; const t = q.troubles(s as SimState); worst = t[0] ?? null; count = t.length; }

function wrap(g: G2, text: string, x: number, y: number, w: number, step: number, lines: number): void {
  let line = ''; for (const word of text.split(' ')) { const next = line ? `${line} ${word}` : word; if (g.measureText(next).width > w && line) { g.fillText(line, x, y); y += step; line = word; if (--lines <= 0) return; } else line = next; } g.fillText(line, x, y);
}

/** Rooms as they are now: red burns, blue is under water, grey is smoke, an amber edge is heat from next door. */
export function plot(g: G2, s: Readonly<SimState>, now: number): void {
  g.fillStyle = css(C.ground); g.fillRect(0, 0, PLOT.w, PLOT.h); g.textAlign = 'left'; g.fillStyle = css(C.dim); font(g, 17, true); g.fillText('DAMAGE CONTROL', 14, 24); g.fillRect(14, 126, PLOT.w - 28, 2);
  const busy = s.comps.some((c) => c.fire > 0 || c.breach > 0 || c.water > 0.05 || c.heat > 0.25 || c.smoke > 0.15); if (busy) headline(s); else { worst = null; count = 0; asked = -1; }
  g.lineWidth = 2; for (const lv of [0, 1, 2] as const) { const o = lv === 0 ? DECK.outline : HULL_LINES[lv]; g.beginPath(); o.forEach(([x, y], i) => { if (i) g.lineTo(px(lv, y), py(x)); else g.moveTo(px(lv, y), py(x)); }); g.closePath(); g.fillStyle = css(C.panel); g.fill(); g.strokeStyle = css(C.deckLine); g.stroke(); g.textAlign = 'center'; font(g, 14); g.fillStyle = css(C.dim); g.fillText(NAMES[lv]!, COL[lv], 148); }
  s.comps.forEach((c, i) => {
    const d = COMPS[i]!, x = px(d.level, d.y0), y = py(d.x1), w = (d.y1 - d.y0) * K, h = (d.x1 - d.x0) * K; g.save(); g.beginPath(); g.rect(x + 1, y + 1, w - 2, h - 2); g.clip(); g.fillStyle = css(C.deck, 0.75); g.fillRect(x, y, w, h);
    if (c.smoke > 0.05) { g.strokeStyle = css(C.edge, 0.25 + 0.6 * Math.min(1, c.smoke)); g.lineWidth = 3; g.beginPath(); for (let k = -h; k < w; k += 11) { g.moveTo(x + k, y + h); g.lineTo(x + k + h, y); } g.stroke(); }
    // Water stands on the low side.
    if (c.water > 0.01) { const deep = Math.max(3, w * Math.min(1, c.water)), low = s.ship.list >= 0; g.fillStyle = css(C.wind, 0.85); g.fillRect(low ? x + w - deep : x, y, deep, h); }
    if (c.fire > 0) { g.fillStyle = css(C.bad, 0.55 + 0.45 * Math.min(1, c.fire * 1.3)); g.fillRect(x, y, w, h); }
    if (c.health < 0.15) { g.strokeStyle = css(C.ink, 0.9); g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y + h); g.moveTo(x + w, y); g.lineTo(x, y + h); g.stroke(); }
    g.restore(); g.strokeStyle = css(c.fire > 0 ? C.bad : c.heat > 0.25 ? C.caution : C.deckLine, 1); g.lineWidth = c.fire > 0 || c.heat > 0.25 ? 4 : 1; g.strokeRect(x + 1, y + 1, w - 2, h - 2);
    if (c.breach > 0) { const e = (d.y0 + d.y1) / 2 >= 0 ? x + w : x, k = (d.y0 + d.y1) / 2 >= 0 ? 1 : -1, m = y + h / 2; g.fillStyle = css(C.ink); g.beginPath(); g.moveTo(e - k * 15, m); g.lineTo(e + k * 3, m - 9); g.lineTo(e + k * 3, m + 9); g.fill(); }
    if (d.level > 0) { const lit = c.fire > 0.25 || c.water > 0.5; font(g, 15, lit, true); g.fillStyle = css(lit ? C.ground : c.fire > 0 || c.water > 0.05 || c.smoke > 0.1 ? C.ink : C.dim); g.fillText(d.id, x + w / 2, y + h / 2 + 5); }
  });
  for (let i = 0; i < s.doors.length; i++) { const st = s.doors[i]!.state, d = DOORS[i]!; if (st === 'open' || d.ladder) continue; const lv = compDef(d.a).level, across = Math.abs(compDef(d.a).x0 - compDef(d.b).x1) < 0.5 || Math.abs(compDef(d.a).x1 - compDef(d.b).x0) < 0.5, x = px(lv, d.y), y = py(d.x), n = st === 'sealed' ? 7 : 4; g.fillStyle = css(st === 'sealed' ? C.select : C.edge); if (across) g.fillRect(x - 11, y - n / 2, 22, n); else g.fillRect(x - n / 2, y - 11, n, 22); }
  for (const t of s.teams) if (t.members.some((m) => m.state === 'fit')) { const lv = compDef(t.comp).level; g.fillStyle = css(t.trapped ? C.caution : C.select); g.beginPath(); g.arc(px(lv, t.pose.y), py(t.pose.x), 5, 0, 7); g.fill(); g.strokeStyle = css(C.ground); g.lineWidth = 2; g.stroke(); }
  g.textAlign = 'left'; if (worst) { font(g, 31, true); g.fillStyle = css(worst.kind === 'fire' ? C.bad : worst.kind === 'flood' ? C.wind : C.caution); g.fillText(compDef(worst.comp).name, 14, 60); if (count > 1) { font(g, 19); g.fillStyle = css(C.dim); g.textAlign = 'right'; g.fillText(`+${count - 1} more`, PLOT.w - 14, 60); g.textAlign = 'left'; } font(g, 23); g.fillStyle = css(C.ink); wrap(g, worst.text, 14, 88, PLOT.w - 28, 27, 1); }
  else { font(g, 23); g.fillStyle = css(C.dim); const lean = Math.abs(s.ship.list) * 57.3; g.fillText(lean > 0.7 ? `Dry and cold. ${lean.toFixed(0)}° of list.` : 'Dry and cold', 14, 74); } void now;
}

/** The warning panel: engraved windows with a lamp behind each. Dark is fine, steady is known, blinking is new. */
export const PANEL = { w: 720, h: 120 };
const LABEL: Record<LampId, string> = { fire: 'FIRE', flood: 'FLOOD', magazine: 'MAG', list: 'LIST', power: 'POWER', raid: 'RAID' };
export function panel(g: G2, a: Alarm, now: number): void {
  g.fillStyle = '#07090a'; g.fillRect(0, 0, PANEL.w, PANEL.h); g.textAlign = 'center';
  LAMPS.forEach((l, i) => { const st = a.lamps[l], x = 6 + i * 119, on = st === 1 || (st === 2 && now % 0.9 < 0.58), col = st === 2 || l === 'magazine' || l === 'raid' ? C.bad : C.caution; g.fillStyle = on ? css(col) : '#141b1d'; g.fillRect(x, 8, 113, PANEL.h - 16); g.fillStyle = on ? '#0a0d0e' : css(C.deckLine, 0.75); g.font = '700 27px "B612", sans-serif'; g.fillText(LABEL[l], x + 56.5, PANEL.h / 2 + 10); });
}
