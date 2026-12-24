import type { DroneTypeId, SimState } from '../../sim/index.ts';
import { DECK } from '../../sim/data/layout.ts';
import { cssFont } from '../table/font.ts';
import { C, css } from '../table/theme.ts';
import { deg3, KN, kn, STRIP_ANGLE } from '../table/ctx.ts';
import { margin, windAt, type Mode } from './craft.ts';

export const TOP_KN = 30;
const TAU = Math.PI * 2, HEADINGS = 96, SPEEDS = 20;

/**
 * The region of courses and speeds that keep one airframe inside its limits. Built north up in
 * units of top speed, so it only has to be made again when the wind or the airframe changes.
 */
export interface Patch { key: string; val: Float32Array; mode: Mode; type: DroneTypeId; fill: Path2D; edge: Path2D; empty: boolean; best: { heading: number; speed: number; score: number } | null }

export function buildPatch(s: SimState, mode: Mode, type: DroneTypeId): Patch {
  const top = TOP_KN * KN, val = new Float32Array((HEADINGS + 1) * (SPEEDS + 1)), fill = new Path2D(), edge = new Path2D(); let best: Patch['best'] = null, any = false;
  for (let i = 0; i <= HEADINGS; i++) for (let j = 0; j <= SPEEDS; j++) {
    const heading = (i / HEADINGS) * TAU, speed = (j / SPEEDS) * top, w = windAt(s, heading, speed), m = margin(s, mode, type, w, heading, speed); val[i * (SPEEDS + 1) + j] = m;
    // Best: enough margin on every limit, for the least speed.
    if (m > 0) { const score = Math.min(m, 0.6) - 0.35 * (j / SPEEDS); if (!best || score > best.score) best = { heading, speed, score }; }
  }
  const at = (i: number, j: number): [number, number, number] => { const a = (i / HEADINGS) * TAU, r = j / SPEEDS; return [r * Math.sin(a), -r * Math.cos(a), val[i * (SPEEDS + 1) + j]!]; };
  for (let i = 0; i < HEADINGS; i++) for (let j = 0; j < SPEEDS; j++) {
    const q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)], out: [number, number, boolean][] = [];
    for (let k = 0; k < 4; k++) {
      const a = q[k]!, b = q[(k + 1) % 4]!; if (a[2] > 0) out.push([a[0], a[1], false]);
      if (a[2] > 0 !== b[2] > 0) { const t = a[2] / (a[2] - b[2]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, true]); }
    }
    if (out.length < 3) continue; any = true; out.forEach(([x, y], k) => k ? fill.lineTo(x, y) : fill.moveTo(x, y)); fill.closePath();
    for (let k = 0; k < out.length; k++) { const a = out[k]!, b = out[(k + 1) % out.length]!; if (a[2] && b[2]) { edge.moveTo(a[0], a[1]); edge.lineTo(b[0], b[1]); } }
    if (j === SPEEDS - 1 && q[2]![2] > 0 && q[3]![2] > 0) { edge.moveTo(q[2]![0], q[2]![1]); edge.lineTo(q[3]![0], q[3]![1]); }
  }
  return { key: '', val, mode, type, fill, edge, empty: !any, best };
}
/** A word on the part of the dial it is true for. */
export interface ZoneLabel { lines: string[]; heading: number; speed: number; quiet: boolean }
/**
 * Name the regions, not the patches: where only one job works it says which, where both do it says both.
 * Running from the wind faster than it blows also brings it over the bow. That far crescent gets its own word.
 */
export function zoneLabels(launch: Patch, land: Patch, windFrom: number): ZoneLabel[] {
  const kinds = [{ lines: ['LAUNCH', '+ LAND'], quiet: false }, { lines: ['LAUNCH'], quiet: false }, { lines: ['LAND'], quiet: false }, { lines: ['faster than', 'the wind'], quiet: true }], sum = kinds.map(() => ({ x: 0, y: 0, w: 0 }));
  const each = (f: (k: number, x: number, y: number, i: number, j: number) => void): void => { for (let i = 0; i < HEADINGS; i++) for (let j = 1; j <= SPEEDS; j++) { const n = i * (SPEEDS + 1) + j, a = launch.val[n]! > 0, b = land.val[n]! > 0; if (!a && !b) continue; const h = (i / HEADINGS) * TAU, off = Math.abs(Math.atan2(Math.sin(h - windFrom), Math.cos(h - windFrom))); each1(f, off > 1.75 ? 3 : a && b ? 0 : a ? 1 : 2, h, i, j); } };
  const each1 = (f: (k: number, x: number, y: number, i: number, j: number) => void, k: number, h: number, i: number, j: number): void => f(k, (Math.sin(h) * j) / SPEEDS, (-Math.cos(h) * j) / SPEEDS, i, j);
  each((k, x, y, _i, j) => { const s = sum[k]!; s.x += x * j; s.y += y * j; s.w += j; }); const total = (HEADINGS * SPEEDS * (SPEEDS + 1)) / 2, near = kinds.map(() => ({ d: 9, i: 0, j: 0 }));
  each((k, x, y, i, j) => { const s = sum[k]!, d = Math.hypot(x - s.x / s.w, y - s.y / s.w); if (d < near[k]!.d) near[k] = { d, i, j }; });
  return kinds.map((k, n) => ({ ...k, heading: (near[n]!.i / HEADINGS) * TAU, speed: (near[n]!.j / SPEEDS) * TOP_KN * KN, share: sum[n]!.w / total })).filter((k) => k.share > (k.quiet ? 0.03 : 0.022));
}
/** Best course and speed for both jobs at once, if there is one. */
export function bestForBoth(s: SimState, a: DroneTypeId, b: DroneTypeId): { heading: number; speed: number } | null {
  let best: { heading: number; speed: number; score: number } | null = null;
  for (let i = 0; i < 180; i++) for (let j = 2; j <= 30; j++) { const heading = (i / 180) * TAU, speed = j * KN, w = windAt(s, heading, speed), m = Math.min(margin(s, 'launch', a, w, heading, speed), margin(s, 'land', b, w, heading, speed)); if (m > 0) { const score = Math.min(m, 0.5) - 0.012 * j; if (!best || score > best.score) best = { heading, speed, score }; } }
  return best;
}

export interface PolarView {
  cx: number; cy: number; /** Radius of the top speed ring. */ R: number;
  /** 0 in the dock, 1 while it is held. */ grown: number;
  /** The heading that points right. */ frame: number;
  heading: number; speed: number; ordered: { heading: number; speed: number }; vmax: number;
  wind: { from: number; speed: number };
  /** Masthead vane: angle off the bow the wind comes from, and its strength. */
  vane: { from: number; speed: number };
  /** Between the tabs is good. Centre line of the tabs and half their opening. */
  tabs: { axis: number; half: number; ok: boolean } | null;
  patches: Patch[]; labels: ZoneLabel[]; both: { heading: number; speed: number } | null;
  ghost: { heading: number; speed: number; from: number; wind: number; ok: boolean } | null;
  hot: boolean; reversed?: boolean;
}

/** Draw the wind polar. Used by the dock and by the helm display on the bridge. */
export function drawPolar(g: CanvasRenderingContext2D, v: PolarView): void {
  const { cx, cy, R } = v, big = v.grown > 0.5, turn = Math.PI / 2 - v.frame, card = R + (big ? 24 : 17), pt = (heading: number, speed: number): [number, number] => { const a = heading - v.frame, r = (kn(speed) / TOP_KN) * R; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; };
  g.save(); g.lineCap = 'butt'; g.lineJoin = 'round'; g.textBaseline = 'middle';
  const line = (x0: number, y0: number, x1: number, y1: number, w: number, c: string, dash: number[] = []): void => { g.beginPath(); g.setLineDash(dash); g.moveTo(x0, y0); g.lineTo(x1, y1); g.lineWidth = w; g.strokeStyle = c; g.stroke(); g.setLineDash([]); };
  const ring = (r: number, w: number, c: string, dash: number[] = []): void => { g.beginPath(); g.setLineDash(dash); g.arc(cx, cy, r, 0, TAU); g.lineWidth = w; g.strokeStyle = c; g.stroke(); g.setLineDash([]); };
  g.beginPath(); g.arc(cx, cy, card, 0, TAU); g.fillStyle = css(C.ground); g.fill();

  // Patches: launch is ruled along the deck, landing at 45 degrees. Where the two rulings cross, both work.
  for (const p of v.patches) {
    if (p.empty) continue;
    g.save(); g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.clip(); g.save(); g.translate(cx, cy); g.rotate(turn); g.scale(R, R); g.restore(); const inside = new Path2D(), cs = Math.cos(turn) * R, sn = Math.sin(turn) * R; inside.addPath(p.fill, new DOMMatrix([cs, sn, -sn, cs, cx, cy])); g.fillStyle = css(C.ink, 0.1); g.fill(inside); g.clip(inside);
    g.beginPath(); const gap = big ? 7 : 5; if (p.mode === 'launch') for (let y = cy - R; y < cy + R; y += gap) { g.moveTo(cx - R, y); g.lineTo(cx + R, y); } else for (let k = -2 * R; k < 2 * R; k += gap * 1.41) { g.moveTo(cx + k, cy - R); g.lineTo(cx + k + 2 * R, cy + R); }
    g.lineWidth = 1; g.strokeStyle = css(C.ink, 0.42); g.stroke(); g.restore();
    g.save(); g.translate(cx, cy); g.rotate(turn); g.scale(R, R); g.lineWidth = 1.5 / R; g.strokeStyle = css(C.ink, 0.85); if (p.mode === 'land') g.setLineDash([5 / R, 3 / R]); g.stroke(p.edge); g.restore();
  }
  // Rings of speed.
  for (const k of [10, 20]) ring((k / TOP_KN) * R, 1, css(C.deckLine, 0.55), [2, 4]); ring(R, 1, css(C.deckLine, 0.9));
  const lim = kn(v.vmax); if (lim < TOP_KN - 0.4) { ring((lim / TOP_KN) * R, 1.25, css(C.dim, 0.9), [7, 3]); }
  g.fillStyle = css(C.dim); g.font = cssFont('mono', big ? 11 : 9); g.textAlign = 'center';
  if (big) { const a = Math.PI * 0.78; for (const k of [10, 20, 30]) { const r = (k / TOP_KN) * R - 8; g.fillText(String(k), cx + Math.cos(a) * r, cy + Math.sin(a) * r); } if (lim < TOP_KN - 0.4) { const r = (lim / TOP_KN) * R + 8, clear = (a: number): boolean => v.labels.every((l) => { const [x, y] = pt(l.heading, l.speed); return Math.abs(x - cx - Math.cos(a) * r) > 72 || Math.abs(y - cy - Math.sin(a) * r) > 24; }), b = [0.62, 0.45, 0.8, 0.3, 1.35, 1.6, 1.8].map((a) => a * Math.PI).find(clear) ?? Math.PI * 0.62; word(g, 'power limit', cx + Math.cos(b) * r, cy + Math.sin(b) * r, C.dim, 10); } }

  // Compass card, turning under the ship.
  for (let d = 0; d < 360; d += 10) { const a = (d * Math.PI) / 180 - v.frame, major = d % 30 === 0, r0 = R + 2, r1 = R + (major ? 7 : 4); line(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0, cx + Math.cos(a) * r1, cy + Math.sin(a) * r1, major ? 1.25 : 1, css(C.edge, major ? 0.9 : 0.5)); }
  g.font = cssFont('bold', big ? 12 : 10); g.fillStyle = css(C.ink);
  for (let d = 0; d < 360; d += big ? 30 : 90) { const a = (d * Math.PI) / 180 - v.frame, r = R + (big ? 15 : 12), name = ['N', 'E', 'S', 'W'][d / 90]; g.fillStyle = css(name ? C.ink : C.dim); g.font = name ? cssFont('bold', big ? 13 : 10) : cssFont('mono', 10); g.fillText(name ?? String(d).padStart(3, '0'), cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
  // Lubber line: the bow.
  g.beginPath(); g.moveTo(cx + R + 1, cy); g.lineTo(cx + R + 9, cy - 5); g.lineTo(cx + R + 9, cy + 5); g.closePath(); g.fillStyle = css(C.ink); g.fill();

  // The ship herself, faint, with her strip: it is the reason there are two patches.
  const L = R * 0.62, k = L / (DECK.x1 - DECK.x0); g.save(); g.translate(cx, cy); g.beginPath(); DECK.outline.forEach(([x, y], i) => i ? g.lineTo(x * k, y * k) : g.moveTo(x * k, y * k)); g.closePath(); g.fillStyle = css(C.deck, 0.55); g.fill(); g.lineWidth = 1; g.strokeStyle = css(C.edge, 0.55); g.stroke(); g.rotate(STRIP_ANGLE); g.beginPath(); g.setLineDash([3, 3]); g.moveTo(-L * 0.48, 0); g.lineTo(L * 0.2, 0); g.strokeStyle = css(C.edge, 0.5); g.stroke(); g.restore(); g.setLineDash([]);

  // True wind: a barb on the rim, blowing in.
  barb(g, cx, cy, v.wind.from - v.frame, R + (big ? 8 : 5), big ? 34 : 24, kn(v.wind.speed), big);

  if (v.ghost) triangle(g, v, pt); else {
    // Tabs and vane.
    if (v.tabs) tabs(g, cx, cy, R, v.tabs, 1); vane(g, cx, cy, R, v.vane.from, v.vane.speed, v.tabs && !v.tabs.ok ? C.caution : C.wind, 1);
  }
  // Her way through the water, and what was ordered.
  const [sx, sy] = pt(v.heading, v.speed), [ox, oy] = v.ghost ? pt(v.ghost.heading, v.ghost.speed) : pt(v.ordered.heading, v.ordered.speed);
  if (!v.ghost) { line(cx, cy, sx, sy, big ? 3.5 : 3, css(C.ink)); const a = Math.atan2(sy - cy, sx - cx); if (kn(v.speed) > 1) { g.beginPath(); g.moveTo(sx + Math.cos(a) * 5, sy + Math.sin(a) * 5); g.lineTo(sx - Math.cos(a) * 5 - Math.sin(a) * 4.5, sy - Math.sin(a) * 5 + Math.cos(a) * 4.5); g.lineTo(sx - Math.cos(a) * 5 + Math.sin(a) * 4.5, sy - Math.sin(a) * 5 - Math.cos(a) * 4.5); g.closePath(); g.fillStyle = css(C.ink); g.fill(); } }
  if (!v.ghost && Math.hypot(ox - sx, oy - sy) > 10) line(sx, sy, ox, oy, 1, css(C.ink, 0.7), [3, 3]);
  if (v.ghost) line(cx, cy, sx, sy, 2, css(C.ink, 0.35));
  const r = v.ghost ? 9 : v.hot ? 8.5 : 7; g.beginPath(); g.arc(ox, oy, r, 0, TAU); g.fillStyle = v.ghost ? css(C.select) : css(C.ground); g.fill(); g.lineWidth = v.hot || v.ghost ? 2.5 : 2; g.strokeStyle = css(C.select); g.stroke();
  if (v.ghost) { g.beginPath(); g.arc(ox, oy, 3, 0, TAU); g.fillStyle = css(C.ground); g.fill(); } else { g.beginPath(); g.arc(ox, oy, 1.8, 0, TAU); g.fillStyle = css(C.select); g.fill(); }

  const size = big ? 10 : 9, lead = size + 3, put: { x: number; y: number }[] = [{ x: ox, y: oy }];
  for (const l of v.labels) { const [x, y] = pt(l.heading, l.speed); if (put.some((p) => Math.abs(p.x - x) < 44 && Math.abs(p.y - y) < lead * 1.6)) continue; put.push({ x, y }); l.lines.forEach((t, i) => { word(g, t, x, y + (i - (l.lines.length - 1) / 2) * lead, l.quiet ? C.dim : C.ink, size); }); }
  g.restore();
}

/**
 * The triangle every sailor draws: own wind + true wind = apparent wind. With the true wind drawn
 * from the centre its tip never moves, so the apparent wind is simply the line from the handle to
 * that tip.
 */
function triangle(g: CanvasRenderingContext2D, v: PolarView, pt: (h: number, s: number) => [number, number]): void {
  const { cx, cy, R } = v, h = v.ghost!, [hx, hy] = pt(h.heading, h.speed), k = R / (TOP_KN * KN), a = v.wind.from - v.frame + Math.PI, tx = cx + Math.cos(a) * v.wind.speed * k, ty = cy + Math.sin(a) * v.wind.speed * k;
  const arrow = (x0: number, y0: number, x1: number, y1: number, w: number, c: string, head: number): void => { const d = Math.atan2(y1 - y0, x1 - x0), l = Math.hypot(x1 - x0, y1 - y0); if (l < 3) return; g.lineWidth = w; g.strokeStyle = g.fillStyle = c; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1 - Math.cos(d) * head * 0.8, y1 - Math.sin(d) * head * 0.8); g.stroke(); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x1 - Math.cos(d) * head - Math.sin(d) * head * 0.42, y1 - Math.sin(d) * head + Math.cos(d) * head * 0.42); g.lineTo(x1 - Math.cos(d) * head + Math.sin(d) * head * 0.42, y1 - Math.sin(d) * head - Math.cos(d) * head * 0.42); g.closePath(); g.fill(); };
  // Heading line through the handle: apparent wind parallel to it means no crosswind for the catapults.
  arrow(hx, hy, cx, cy, 2, css(C.ink, 0.75), 9); arrow(cx, cy, tx, ty, 2, css(C.wind, 0.85), 9); arrow(hx, hy, tx, ty, 4, css(h.ok ? C.select : C.wind), 13);
  word(g, 'ship', (hx + cx) / 2, (hy + cy) / 2 + 11, C.dim, 10); word(g, `true ${Math.round(kn(v.wind.speed))}`, (cx + tx) / 2, (cy + ty) / 2 + 12, C.wind, 10); word(g, `over deck ${Math.round(kn(h.wind))}`, (hx + tx) / 2, (hy + ty) / 2 - 11, C.ink, 11);
}
function word(g: CanvasRenderingContext2D, t: string, x: number, y: number, c: number, size: number): void { g.font = cssFont('bold', size); g.textAlign = 'center'; const w = g.measureText(t).width + 6; g.fillStyle = css(C.ground, 0.82); g.fillRect(x - w / 2, y - size * 0.7, w, size * 1.4); g.fillStyle = css(c); g.fillText(t, x, y + 0.5); }

function barb(g: CanvasRenderingContext2D, cx: number, cy: number, dir: number, r: number, len: number, knots: number, big: boolean): void {
  // Drawn along the staff from the rim towards the ship; feathers sit at the far end.
  g.save(); g.translate(cx + Math.cos(dir) * r, cy + Math.sin(dir) * r); g.rotate(dir + Math.PI); g.strokeStyle = g.fillStyle = css(C.wind); g.lineWidth = big ? 2.5 : 2; const out = -len * 0.42;
  g.beginPath(); g.moveTo(out, 0); g.lineTo(len * 0.6, 0); g.stroke(); g.beginPath(); g.moveTo(len * 0.6 + 7, 0); g.lineTo(len * 0.6 - 2, 4.5); g.lineTo(len * 0.6 - 2, -4.5); g.closePath(); g.fill();
  let k = Math.round(knots / 5), x = out; const step = big ? 5.5 : 4.2, f = big ? 13 : 9.5; g.lineWidth = big ? 2 : 1.75; if (k === 1) x += step;
  while (k >= 10) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + step * 0.5, -f); g.lineTo(x + step, 0); g.closePath(); g.fill(); x += step * 1.4; k -= 10; }
  while (k > 0) { const l = k >= 2 ? 1 : 0.55; g.beginPath(); g.moveTo(x, 0); g.lineTo(x - step * 0.6 * l, -f * l); g.stroke(); x += step; k -= 2; }
  g.restore();
}
/** A masthead vane: point into the wind, forked tail downwind. */
function vane(g: CanvasRenderingContext2D, cx: number, cy: number, R: number, from: number, speed: number, color: number, a: number): void {
  const f = R * 0.3, t = R * 0.56, w = R * 0.075; g.save(); g.translate(cx, cy); g.rotate(from); g.strokeStyle = g.fillStyle = css(color, a); g.lineWidth = Math.max(2, R * 0.026); const calm = kn(speed) < 1.5; if (calm) g.globalAlpha = 0.4;
  g.beginPath(); g.moveTo(f * 0.8, 0); g.lineTo(-t * 0.72, 0); g.stroke(); g.beginPath(); g.moveTo(f, 0); g.lineTo(f * 0.6, w * 0.62); g.lineTo(f * 0.6, -w * 0.62); g.closePath(); g.fill();
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(-t * 0.66, 0); g.lineTo(-t * 0.78, s * w * 0.55); g.lineTo(-t, s * w * 1.5); g.lineTo(-t * 0.9, s * w * 0.35); g.closePath(); g.fill(); }
  g.beginPath(); g.arc(0, 0, Math.max(2.5, R * 0.035), 0, TAU); g.fillStyle = css(C.ground); g.fill(); g.stroke(); g.restore();
}
/** Two paddles fixed to the ship. The tail between them means the wind is inside the limit. */
function tabs(g: CanvasRenderingContext2D, cx: number, cy: number, R: number, t: { axis: number; half: number; ok: boolean }, a: number): void {
  const r = R * 0.6; g.save(); g.translate(cx, cy); g.rotate(t.axis + Math.PI); g.strokeStyle = g.fillStyle = css(t.ok ? C.ink : C.caution, a); g.lineWidth = 1; const half = Math.min(1.45, t.half);
  g.beginPath(); g.arc(0, 0, r, -half, half); g.globalAlpha = 0.35; g.stroke(); g.globalAlpha = 1;
  for (const s of [-1, 1]) { g.save(); g.rotate(s * half); g.beginPath(); g.moveTo(R * 0.2, 0); g.lineTo(r - R * 0.09, 0); g.globalAlpha = 0.6; g.stroke(); g.globalAlpha = 1; const w = R * 0.05; g.fillRect(r - R * 0.09, s > 0 ? 0 : -w * 1.6, R * 0.18, w * 1.6); g.restore(); }
  g.restore();
}
export const hdg = deg3;
