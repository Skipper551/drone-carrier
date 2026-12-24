import type { SimState } from '../../sim/index.ts';
import { q } from '../../sim/index.ts';
import type { HelmPreview } from '../../sim/queries.ts';
import { wrapPi, wrapTau } from '../../sim/core/math.ts';
import { cssFont } from '../table/font.ts';
import { clamp, deg3, KN, kn, lerp, mmss, STRIP_ANGLE } from '../table/ctx.ts';
import type { Interact } from '../table/interact.ts';
import type { Layout } from '../table/layout.ts';
import { C, css } from '../table/theme.ts';
import { catOf, focusMode, landCraft, launchCraft, margin, windAt, type Craft, type Mode } from './craft.ts';
import { cue } from './cue.ts';
import { attr, h, show, style, text } from './dom.ts';
import { bestForBoth, buildPatch, drawPolar, TOP_KN, zoneLabels, type Patch, type PolarView, type ZoneLabel } from './polar-draw.ts';

const R1 = 146, CARD1 = 26, W1 = 372, H1 = 474, GROW = 0.14;
export const side = (c: number): string => Math.abs(kn(c)) < 0.5 ? '' : c > 0 ? ' S' : ' P';

interface Forecast { at: number; key: string; pv: HelmPreview; mode: Mode; craft: Craft; odds: number[]; inside: boolean[]; opens: number | null; closes: number | null; stop: string }

/** Vane with inertia: it lags the wind and shivers in gusts. Only for the eye. */
class Vane {
  a = NaN; v = 0; speed = 0;
  step(from: number, speed: number, gust: number, dt: number, now: number): void {
    if (Number.isNaN(this.a)) { this.a = from; this.speed = speed; } const n = Math.min(4, Math.ceil(dt / 0.02)), h1 = Math.min(dt, 0.08) / n;
    const shake = (0.012 + Math.min(0.09, Math.abs(gust) * 0.03)) * Math.min(1, speed / 4) * (Math.sin(now * 11.3) + 0.7 * Math.sin(now * 17.9 + 1) + 0.5 * Math.sin(now * 5.1));
    for (let i = 0; i < n; i++) { this.v += (wrapPi(from + shake - this.a) * 70 - this.v * 9) * h1; this.a += this.v * h1; } this.speed += (speed - this.speed) * Math.min(1, dt * 3);
  }
}

/**
 * Course and speed in one handle. The disc is a chart of every course and speed she can sail, with
 * the ones that let you launch or land ruled in. It grows while held, so a degree is worth aiming at.
 */
export class WindPolar {
  readonly canvas = h('canvas', 'polar'); readonly hand = h('div', 'hand'); readonly read = h('div', 'read');
  private g = this.canvas.getContext('2d')!; private grown = 0; private L!: Layout;
  private c0 = { x: 0, y: 0, r: 70 }; private c1 = { x: 0, y: 0, r: R1 }; private box = { x: 0, y: 0 };
  private grab: { px: number; py: number; ox: number; oy: number; frame: number; x: number; y: number; moved: boolean; id: number } | null = null;
  private want: { heading: number; speed: number } | null = null; private onBest = false;
  private patches: Patch[] = []; private patchAt = -9; private both: { heading: number; speed: number } | null = null; private vane = new Vane();
  private labels: ZoneLabel[] = []; private mini = h('canvas', 'mini'); private miniAt = 0;
  private forecast: Forecast | null = null; private hot = false; private frameEase = 0; private drawn = 0;
  private cells: Record<string, HTMLElement> = {};

  constructor(private act: Interact, parent: HTMLElement, private root: HTMLElement) {
    parent.append(this.read, this.hand); root.append(this.canvas);
    attr(this.hand, 'role', 'slider'); attr(this.hand, 'aria-label', 'Course and speed'); this.hand.tabIndex = 0;
    const e = this.hand;
    e.addEventListener('pointerdown', (ev) => { if (ev.button !== 0) return; e.setPointerCapture(ev.pointerId); const p = this.local(ev); this.start(p.x, p.y, ev.pointerId); ev.preventDefault(); e.focus({ preventScroll: true }); });
    e.addEventListener('pointermove', (ev) => { if (this.grab) { const p = this.local(ev); this.move(p.x, p.y); } });
    e.addEventListener('pointerup', () => this.release()); e.addEventListener('pointercancel', () => this.cancel()); e.addEventListener('lostpointercapture', () => { if (this.grab) this.cancel(); });
    e.addEventListener('pointerenter', () => { this.hot = true; }); e.addEventListener('pointerleave', () => { this.hot = false; }); e.addEventListener('contextmenu', (ev) => ev.preventDefault());
    e.addEventListener('keydown', (ev) => { const d: Record<string, [number, number]> = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 2], ArrowDown: [0, -2] }, k = d[ev.key]; if (k) { act.steer(k[0], k[1]); ev.preventDefault(); ev.stopPropagation(); } });
    for (const [k, label, big] of [['hdg', 'Heading', 1], ['spd', 'Speed', 1], ['wind', 'True wind', 0], ['cat', 'At the catapults', 0], ['strip', 'Down the strip', 0], ['win', 'Next 90 seconds', 0], ['fore', 'Forecast', 0]] as const) { const v = h('div', 'v' + (big ? ' big' : '')); const box = h('div', big ? 'half' : '', h('div', 'k', label), ...(k === 'win' ? [this.mini] : []), v); this.read.append(box); this.cells[k] = v; }
    this.mini.width = 212; this.mini.height = 32;
  }
  get held(): boolean { return !!this.grab; }

  resize(L: Layout): void {
    this.L = L; const p = L.helm, d = Math.min(p.h - 12, p.w - 126), r = d / 2 - (d > 250 ? 25 : 18); this.c0 = { x: p.x + p.w - d / 2 - 6, y: p.y + p.h / 2, r };
    // A dial that is large enough already stays where it is, and only the odds rise above it. A small one grows.
    this.stay = r >= 112; const w = this.stay ? p.w : Math.min(W1, L.W - 8), hh = this.stay ? 116 : Math.min(H1, L.H - 8), r1 = this.stay ? r : Math.min(R1, w / 2 - CARD1 - 14, (hh - 122) / 2 - CARD1); this.box = { x: Math.max(4, Math.min(p.x, L.W - w - 4)), y: this.stay ? p.y - hh - 6 : L.H - 8 - hh };
    this.c1 = this.stay ? this.c0 : { x: this.box.x + w / 2, y: this.box.y + hh - r1 - CARD1 - 8, r: r1 }; const x = Math.min(this.box.x, p.x), y = Math.min(this.box.y, p.y), W = Math.max(this.box.x + w, p.x + p.w) - x, H = L.H - y, dpr = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = Math.round(W * dpr); this.canvas.height = Math.round(H * dpr); this.canvas.style.cssText = `left:${x}px;top:${y}px;width:${W}px;height:${H}px`; this.org = { x, y, W, H, dpr, w, hh };
    const hd = d / 2; style(this.hand, 'left', this.c0.x - p.x - hd - 1 + 'px'); style(this.hand, 'top', this.c0.y - p.y - hd - 1 + 'px'); style(this.hand, 'width', hd * 2 + 'px'); style(this.hand, 'height', hd * 2 + 'px');
  }
  private stay = false; private org = { x: 0, y: 0, W: 1, H: 1, dpr: 1, w: 1, hh: 1 };
  private local(e: PointerEvent): { x: number; y: number } { const b = this.root.getBoundingClientRect(), k = b.width / this.L.W || 1; return { x: (e.clientX - b.left) / k, y: (e.clientY - b.top) / k }; }
  private get s(): SimState { return this.act.s; }

  // ---- the drag --------------------------------------------------------------------------------

  /** Vector on the disc, in shares of top speed, for a course in the held frame. */
  private vec(o: { heading: number; speed: number }, frame: number): { x: number; y: number } { const a = o.heading - frame, r = kn(o.speed) / TOP_KN; return { x: Math.cos(a) * r, y: Math.sin(a) * r }; }
  start(px: number, py: number, id = 0): void {
    const sh = this.s.ship, frame = sh.heading, o = this.vec({ heading: sh.orderedHeading, speed: sh.orderedSpeed }, frame), now = this.vec(sh, frame), v = { x: (px - this.c0.x) / this.c0.r, y: (py - this.c0.y) / this.c0.r };
    // Taking the handle keeps the present order. Pressing anywhere else on the disc asks for that course.
    const near = Math.min(Math.hypot(v.x - o.x, v.y - o.y), Math.hypot(v.x - now.x, v.y - now.y)) * this.c0.r < 17, at = near ? o : v;
    this.grab = { px, py, ox: at.x - (px - this.c1.x) / this.c1.r, oy: at.y - (py - this.c1.y) / this.c1.r, frame, x: px, y: py, moved: !near, id }; this.onBest = false; this.act.select(this.act.game.ui.selection[0] ?? null); this.set(at.x, at.y); cue('lift');
  }
  move(px: number, py: number): void {
    const g = this.grab; if (!g) return; g.x = px; g.y = py; const far = Math.hypot(px - g.px, py - g.py); if (far > 2) g.moved = true;
    // The disc has grown under the hand. The gap between pointer and handle closes over the first
    // few centimetres (the pointer itself is hidden meanwhile), then the two are the same.
    const k = 1 - clamp(far / 90, 0, 1); this.set((px - this.c1.x) / this.c1.r + g.ox * k, (py - this.c1.y) / this.c1.r + g.oy * k);
  }
  private set(x: number, y: number): void {
    const g = this.grab!, r = Math.hypot(x, y), speed = Math.round(clamp(r, 0, 1) * TOP_KN), sh = this.s.ship, deg = 180 / Math.PI; let heading = r * TOP_KN < 1.5 ? this.want?.heading ?? sh.orderedHeading : wrapTau(Math.round((Math.atan2(y, x) + g.frame) * deg) / deg), sp = speed * KN;
    // A light detent where the patches are best.
    const b = this.both ?? this.patches.find((p) => p.mode === focusMode(this.s, this.act.game.ui))?.best ?? null; let on = false;
    if (b && g.moved) { const v = this.vec(b, g.frame); if (Math.hypot(v.x - x, v.y - y) * this.c1.r < 7) { heading = wrapTau(Math.round(b.heading * deg) / deg); sp = Math.round(kn(b.speed)) * KN; on = true; } }
    if (on && !this.onBest) cue('detent'); this.onBest = on;
    if (this.want && (Math.abs(this.want.heading - heading) > 1e-6 || Math.abs(this.want.speed - sp) > 1e-6)) cue('notch', 0.3);
    this.want = { heading, speed: sp }; const w = windAt(this.s, heading, sp); this.act.helm = { heading, speed: sp, from: w.from, wind: w.speed }; this.act.game.ui.helmGhost = { heading, speed: sp };
  }
  release(): void { const g = this.grab, w = this.want; if (!g) return; this.end(); if (g.moved && w) { this.act.order({ type: 'helm', heading: w.heading, speed: w.speed }, { kind: 'ship', id: 0 }); cue('drop'); } }
  cancel(): boolean { if (!this.grab) return false; this.end(); cue('tap'); return true; }
  private end(): void { const g = this.grab!; this.frameEase = wrapPi(g.frame - this.s.ship.heading); this.grab = null; this.want = null; this.act.helm = null; this.act.track = null; this.act.game.ui.helmGhost = null; this.forecast = null; try { this.hand.releasePointerCapture(g.id); } catch { /* already released */ } }

  /** Sheet positions of the handle and of the best course, for the coach's pointing hand. */
  handleAt(): { x: number; y: number } { const sh = this.s.ship, v = this.vec({ heading: sh.orderedHeading, speed: sh.orderedSpeed }, sh.heading); return { x: this.c0.x + v.x * this.c0.r, y: this.c0.y + v.y * this.c0.r }; }
  bestAt(): { x: number; y: number } | null { const b = this.patches.find((p) => p.mode === focusMode(this.s, this.act.game.ui))?.best; if (!b) return null; const v = this.vec(b, this.s.ship.heading); return { x: this.c0.x + v.x * this.c0.r, y: this.c0.y + v.y * this.c0.r }; }

  // ---- every frame -----------------------------------------------------------------------------

  update(dt: number, now: number, visible: boolean): void {
    const s = this.s, sh = s.ship, ui = this.act.game.ui, w = sh.wod, calm = this.act.game.settings.reducedMotion; this.vane.step(w.from, w.speed, s.env.gust, dt, now);
    const goal = this.grab ? 1 : 0; this.grown = calm ? goal : this.grown + clamp(goal - this.grown, -dt / GROW, dt / GROW); this.frameEase *= Math.exp(-dt * 7);
    if (now - this.patchAt > 0.5) { this.patchAt = now; this.repatch(); }
    const o = this.want ?? { heading: sh.orderedHeading, speed: sh.orderedSpeed }; this.foresee(o, now);
    const c = this.cells, turning = Math.abs(wrapPi(sh.orderedHeading - sh.heading)) > 0.012, speeding = Math.abs(sh.orderedSpeed - sh.speed) > 0.3;
    text(c.hdg!, deg3(sh.heading) + (turning ? '>' + deg3(sh.orderedHeading) : '')); text(c.spd!, Math.round(kn(sh.speed)) + (speeding ? '>' + Math.round(kn(sh.orderedSpeed)) : ' kn')); text(c.wind!, `${deg3(s.env.windFrom)}  ${Math.round(kn(s.env.windSpeed))} kn`);
    const term = (a: { head: number; cross: number }): string => `HD ${String(Math.round(kn(a.head))).padStart(2)} CR ${Math.round(Math.abs(kn(a.cross)))}${side(a.cross).trim()}`; text(c.cat!, term(w.cat)); text(c.strip!, term(w.strip)); const line = this.windowLine(); text(c.win!, this.L.helm.h > 285 ? line.text : line.brief); const next = this.L.helm.h > 320 ? q.outlook(s).find((x) => x.t > s.time) : undefined; show(c.fore!.parentElement!, !!next);
    if (next) { text(c.fore!.previousElementSibling as HTMLElement, `Forecast ${mmss(next.t)}`); style(c.fore!, 'white-space', 'pre'); text(c.fore!, `${next.windFrom !== undefined ? deg3(next.windFrom * Math.PI / 180) + ' ' : ''}${next.windSpeed ?? Math.round(kn(s.env.windSpeed))} kn${next.seaState !== undefined ? `\n${next.seaState} m waves` : ''}`); }
    attr(this.hand, 'aria-valuetext', `Heading ${deg3(sh.orderedHeading)}, ${Math.round(kn(sh.orderedSpeed))} knots`); style(this.hand, 'cursor', this.grab ? 'none' : 'grab');
    style(this.canvas, 'display', visible ? 'block' : 'none'); if (!visible) return;
    if (this.grown > 0 || now - this.drawn > 0.03) { this.drawn = now; this.paint(o, now); }
  }
  private repatch(): void {
    const s = this.s, ui = this.act.game.ui, a = launchCraft(s, ui).type, b = landCraft(s, ui).type, base = `${s.env.windFrom.toFixed(2)}/${s.env.windSpeed.toFixed(1)}/${s.env.seaState.toFixed(1)}/${s.env.waveFrom.toFixed(1)}`; let fresh = false;
    this.patches = ([['launch', a], ['land', b]] as const).map(([mode, type], i) => { const key = `${base}/${mode}/${type}`, old = this.patches[i]; if (old?.key === key) return old; fresh = true; return { ...buildPatch(s, mode, type), key }; }); if (fresh) { this.both = bestForBoth(s, a, b); this.labels = zoneLabels(this.patches[0]!, this.patches[1]!, s.env.windFrom); }
  }
  /** Sail the order ahead and see when the deck comes inside its limits. */
  private foresee(o: { heading: number; speed: number }, now: number): void {
    const s = this.s, ui = this.act.game.ui, mode = focusMode(s, ui), craft = mode === 'land' ? landCraft(s, ui) : launchCraft(s, ui), key = `${o.heading.toFixed(3)}/${o.speed.toFixed(2)}/${mode}/${craft.name}`, f = this.forecast, age = f ? now - f.at : 9;
    if (f && ((f.key === key && age < 0.5) || age < 0.08)) return;
    const pv = q.previewHelm(s, o.heading, o.speed), odds: number[] = [], inside: boolean[] = [];
    for (const p of pv.samples) {
      const at = { heading: p.heading, speed: p.speed }, w = windAt(s, p.heading, p.speed), m = margin(s, mode, craft.type, w, p.heading, p.speed); inside.push(m > 0);
      const d = craft.drone, k = d ? (mode === 'land' ? q.landCheck(s, d.id, at) : q.launchCheck(s, d.id, 'C1', at)).odds.good : m > 0 ? 1 : clamp(1 + m, 0, 1); odds.push(k);
    }
    // Wind is not the only thing that shuts a deck.
    const c0 = craft.drone ? (mode === 'land' ? q.landCheck(s, craft.drone.id) : q.launchCheck(s, craft.drone.id, catOf(craft.drone) ?? 'C1')).blocked[0] : undefined, dry = craft.drone && mode === 'land' && craft.drone.phase !== 'final' && q.marginSeconds(s, craft.drone) < 0, stop = c0?.text ?? (dry ? 'not enough battery to get here' : mode === 'land' && s.deck.strip.closed ? s.deck.strip.closed.text : '');
    const i0 = inside.indexOf(true), i1 = i0 < 0 ? -1 : inside.indexOf(false, i0); this.forecast = { at: now, key, pv, mode, craft, odds, inside, opens: i0 < 0 ? null : pv.samples[i0]!.t, closes: i1 < 0 ? null : pv.samples[i1]!.t, stop };
    this.act.track = pv.samples;
  }
  /** One line about the window, also used outside the disc. */
  private drawMini(): void {
    const f = this.forecast; if (!f || f.at === this.miniAt) return; this.miniAt = f.at; const g = this.mini.getContext('2d')!, W = 212, H = 32, bw = W / f.odds.length; g.clearRect(0, 0, W, H);
    f.odds.forEach((o, i) => { g.fillStyle = css(C.ground); g.fillRect(i * bw, 0, bw - 2, H); g.fillStyle = f.inside[i] && !f.stop ? css(C.ink) : css(C.deckLine, 0.7); const hh = Math.max(2, o * H); g.fillRect(i * bw, H - hh, bw - 2, hh); });
  }
  windowLine(): { text: string; brief: string; open: boolean } {
    const f = this.forecast; if (!f) return { text: '', brief: '', open: false }; const job = f.mode === 'land' ? 'landing' : 'launch', who = f.craft.name ? `${f.craft.name} ${job}` : job.charAt(0).toUpperCase() + job.slice(1);
    if (f.stop) return { text: `${who}: ${f.stop}`, brief: `${who}: no`, open: false };
    if (f.opens === null) return { text: `${who}: no window in the next 90 s`, brief: 'no window', open: false };
    const last = f.closes === null ? 'stays open' : `closes ${mmss(f.closes)}`; return f.opens === 0 ? { text: `${who} open now, ${last}`, brief: `open, ${last}`, open: true } : { text: `${who} opens ${mmss(f.opens)}, ${f.closes === null ? 'stays open' : 'lasts ' + mmss(f.closes - f.opens)}`, brief: `opens ${mmss(f.opens)}`, open: false };
  }
  /** Everything another screen needs to draw the same dial. */
  view(cx: number, cy: number, R: number): PolarView {
    const s = this.s, sh = s.ship, ui = this.act.game.ui, mode = focusMode(s, ui), craft = mode === 'land' ? landCraft(s, ui) : launchCraft(s, ui), lim = mode === 'land' ? q.landLimits(craft.type) : q.launchLimits(craft.type), axis = mode === 'land' ? STRIP_ANGLE : 0, dw = mode === 'land' ? sh.wod.strip : sh.wod.cat;
    const w = this.want, g = w ? windAt(s, w.heading, w.speed) : null;
    return {
      cx, cy, R, grown: 0, frame: sh.heading + this.frameEase, heading: sh.heading, speed: sh.speed, ordered: { heading: sh.orderedHeading, speed: sh.orderedSpeed }, vmax: q.maxSpeedFor(s, s.power.got.propulsion), wind: { from: s.env.windFrom, speed: s.env.windSpeed }, vane: { from: this.vane.a, speed: this.vane.speed },
      tabs: { axis, half: Math.asin(clamp(lim.cross / Math.max(0.5, sh.wod.speed), 0, 1)), ok: Math.abs(dw.cross) <= lim.cross && dw.head > 0 }, patches: this.patches, labels: this.labels, both: this.both,
      ghost: w && g ? { heading: w.heading, speed: w.speed, from: g.from, wind: g.speed, ok: margin(s, mode, craft.type, g, w.heading, w.speed) > 0 } : null, hot: this.hot,
    };
  }
  private paint(o: { heading: number; speed: number }, now: number): void {
    const g = this.g, { x, y, W, H, dpr, w, hh } = this.org, t = this.grown * this.grown * (3 - 2 * this.grown), cx = lerp(this.c0.x, this.c1.x, t) - x, cy = lerp(this.c0.y, this.c1.y, t) - y, R = lerp(this.c0.r, this.c1.r, t);
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    if (t > 0) {
      const p = this.L.helm, u = this.stay ? 1 : t, bx = lerp(p.x, this.box.x, u) - x, by = lerp(p.y, this.box.y, u) - y, bw = lerp(p.w, w, u), bh = lerp(p.h, hh, u); g.globalAlpha = this.stay ? t : 1; g.fillStyle = css(C.panel); g.fillRect(bx, by, bw, bh); g.lineWidth = 1; g.strokeStyle = css(C.edge); g.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1); g.globalAlpha = 1;
      if (t > 0.85) { g.globalAlpha = (t - 0.85) / 0.15; this.strip(g, bx + 14, by + 10, bw - 28, o); g.globalAlpha = 1; }
    }
    const v = this.view(cx, cy, R); v.grown = this.stay ? 1 : t; if (this.grab) v.frame = this.grab.frame; drawPolar(g, v); void now;
  }
  /** Header, ninety seconds of odds with her heel under them, and the figures for the settled course. */
  private strip(g: CanvasRenderingContext2D, x: number, y: number, w: number, o: { heading: number; speed: number }): void {
    const f = this.forecast; if (!f) return; const n = f.odds.length, line = this.windowLine(), top = y + 22, hh = 34, bw = w / n; g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.setLineDash([]);
    g.font = cssFont('bold', 13); g.fillStyle = css(C.ink); g.fillText(line.text, x, y + 11); const need = f.pv.notches, have = this.s.power.want.propulsion; g.font = cssFont('sans', 11); g.textAlign = 'right'; g.fillStyle = css(need > have ? C.caution : C.dim); g.fillText(`power ${need}${need > have ? `, has ${have}` : ''}`, x + w, y + 11); g.textAlign = 'left';
    for (let i = 0; i < n; i++) {
      const bx = x + i * bw, bh = Math.max(1, f.odds[i]! * hh); g.fillStyle = css(C.ground); g.fillRect(bx, top, bw - 1, hh);
      if (f.inside[i] && !f.stop) { g.fillStyle = css(C.ink); g.fillRect(bx, top + hh - bh, bw - 1, bh); } else { g.fillStyle = css(C.deckLine, 0.7); g.fillRect(bx, top + hh - bh, bw - 1, bh); }
    }
    // Heel: a thin line about the middle, five degrees to the edge.
    g.beginPath(); f.pv.samples.forEach((p, i) => { const px = x + (i + 0.5) * bw, py = top + hh + 9 + clamp((p.heel * 57.3) / 6, -1, 1) * 7; if (i) g.lineTo(px, py); else g.moveTo(px, py); }); g.lineWidth = 1.5; g.strokeStyle = css(C.dim); g.stroke();
    g.font = cssFont('mono', 10); g.fillStyle = css(C.dim); for (const t of [0, 30, 60, 90]) { g.textAlign = t === 0 ? 'left' : t === 90 ? 'right' : 'center'; g.fillText(t ? `${t} s` : 'now', x + (t / 90) * w, top + hh + 28); } g.textAlign = 'left'; g.fillText('', x, y);
    const a = f.mode === 'land' ? f.pv.steady.strip : f.pv.steady.cat, cr = Math.round(Math.abs(kn(a.cross))); g.font = cssFont('mono', 12); let at = x; const yy = top + hh + 46;
    const put = (t: string, c: number): void => { g.fillStyle = css(c); g.fillText(t, at, yy); at += g.measureText(t).width; };
    put(`HDG ${deg3(o.heading)}  ${Math.round(kn(o.speed))} kn`, C.select); put('  ', C.dim); put(`${f.mode === 'land' ? 'strip' : 'cats'} HEAD ${Math.round(kn(a.head))} CROSS ${cr}${cr ? side(a.cross) : ''}`, C.ink);
  }
}
