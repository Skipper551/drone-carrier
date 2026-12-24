import type { Order, Ref, SimState } from '../../sim/index.ts';
import { secondsToTouch } from '../../sim/systems/flight/api.ts';
import { findDrone, q } from '../../sim/index.ts';
import { CATS, COMPS, DECK, DOORS } from '../../sim/data/layout.ts';
import { watch } from '../table/damage.ts';
import { actionsFor, nameOf } from '../table/actions.ts';
import { numbered, placeOf, ruleLine } from '../table/rulewords.ts';
import { clamp, lerp, mmss, stripStatus } from '../table/ctx.ts';
import type { Interact } from '../table/interact.ts';
import type { Layout, LevelView } from '../table/layout.ts';
import { C, css } from '../table/theme.ts';
import { catOf, nextLander } from './craft.ts';
import { cue } from './cue.ts';
import { fixLabel, lower, oddsLine, pct, tipLines } from './describe.ts';
import type { WindPolar } from './polar.ts';
import { icon } from './icon.ts';
import { at, attr, button, h, holdButton, show, style, text, toggle } from './dom.ts';

/** Seconds a refusal stays beside the object it is about. */
const STAY = 4;

/** Everything that floats beside objects on the plan: launch and landing plates, chips, tips, the menu. */
export class Overlay {
  private chipText = h('span'); private chipIcon = h('img'); private chip = h('div', 'float chip', this.chipIcon, this.chipText); private no = h('div', 'float chip long'); private noText = h('span'); private noFix: HTMLButtonElement; private fix: Order | null = null; private noKey = 0;
  private tip = h('div', 'float chip long tip'); private menu = h('div', 'menu'); private menuKey = ''; private coach = h('div', 'float coach');
  private cats: Record<'C1' | 'C2', { el: HTMLElement; go: HTMLButtonElement; why: HTMLElement; ref: Ref | null; stop: boolean }>;
  private land = { el: h('div', 'float plate land'), who: h('div', 'cap'), odds: h('div', 'odds'), stop: h('b', 'stop'), num: h('span', 'n'), small: h('small'), go: button('LAND', 'go', () => { this.act.run({ kind: 'drone', id: this.land.id }, 'land'); }), said: h('div', 'said'), off: holdButton('WAVE OFF', 'wave', () => { this.act.run({ kind: 'drone', id: this.land.id }, 'waveOff'); }), id: 0 };
  private L!: Layout; dial: WindPolar | null = null;

  constructor(private act: Interact, root: HTMLElement) {
    this.noFix = button('', '', () => { if (this.fix) { act.order(this.fix); act.game.ui.refusal = null; } }); this.no.append(this.noText, this.noFix); this.no.style.pointerEvents = 'auto';
    const cat = (id: 'C1' | 'C2'): Overlay['cats']['C1'] => {
      const o = { el: h('div', 'float plate'), go: null as unknown as HTMLButtonElement, why: h('div', 'why'), ref: null as Ref | null, stop: false };
      o.go = button('LAUNCH', 'go', () => { if (o.ref) act.run(o.ref, o.stop ? 'abort' : 'launch'); }); o.el.append(o.go, o.why); void id; return o;
    };
    this.cats = { C1: cat('C1'), C2: cat('C2') };
    const l = this.land; l.odds.append(l.stop, l.num, l.small); l.el.append(l.who, l.odds, h('div', 'gorow', l.go, l.said, l.off));
    root.append(this.cats.C1.el, this.cats.C2.el, this.land.el, this.hint, this.coach, this.no, this.tip, this.chip, this.menu, ...this.clash.map((o) => o.el)); this.hint.append(this.lead, this.ringA, this.way, this.ringB, this.press, this.hand); this.menu.addEventListener('pointerdown', (e) => e.stopPropagation());
  }
  resize(L: Layout): void { this.L = L; }

  update(now: number, V: Record<0 | 1 | 2, LevelView>): void {
    const act = this.act, s = act.s, deckShown = (act.game.ui.layer === 'deck' || act.game.ui.layer === 'hangar') && !act.drag;
    this.plates = deckShown; this.catPlates(s, V[0], deckShown); this.landPlate(s, V[0], deckShown); this.dragChip(); this.refusal(); this.tooltip(s); this.contextMenu(s); this.coachLine(s, now); this.quarrels(s);
  }

  private catPlates(s: SimState, v: LevelView, on: boolean): void {
    for (const id of ['C1', 'C2'] as const) {
      const o = this.cats[id], d = s.drones.find((x) => { const c = catOf(x); return c === id || (id === 'C2' && c === 'PAD'); }), st = s.deck.cats.find((c) => c.id === id)!, tight = st.phase === 'tension' || d?.phase === 'launch', vis = on && !!d && v.s > 2 && st.phase !== 'firing'; show(o.el, vis); this.act.plateSays[id] = false; this.act.plateW[id] = 0; if (!vis || !d) { o.ref = null; continue; }
      const cat = catOf(d) ?? id, chk = q.launchCheck(s, d.id, cat), blocked = chk.blocked[0], good = chk.odds.good, risk = !blocked && good < 0.95; o.ref = { kind: 'drone', id: d.id }; o.stop = tight;
      text(o.go, tight ? 'STOP' : risk ? `LAUNCH ${pct(good)}` : 'LAUNCH'); toggle(o.go, 'go', !risk && !blocked && !tight); toggle(o.go, 'risk', risk && !tight); toggle(o.go, 'off', !!blocked && !tight); o.go.title = `${tight ? 'Stop the launch of' : 'Launch'} ${d.tail}`;
      const why = tight ? 'Building up' : blocked ? blocked.text : oddsLine(good, chk.factors[0]); text(o.why, why); show(o.why, !!why); this.act.plateSays[id] = !!why; this.act.plateW[id] = o.go.offsetWidth; const heavy = cat === 'PAD';
      const room = this.L.main.x + this.L.main.w - o.el.offsetWidth - 2; at(o.el, Math.min(room, v.x + (CATS[id].from.x + (heavy ? 34 : 13.4)) * v.s), v.y + CATS[id].from.y * v.s - 15 - (id === 'C2' && why && !heavy ? o.why.offsetHeight + 2 : 0)); style(o.el, 'flex-direction', id === 'C2' && !heavy ? 'column-reverse' : 'column');
    }
  }
  /**
   * Who is next, what stands in the way, the odds, and one button. Every line keeps its place whatever
   * it says. LAND turns into plain words once given, and WAVE OFF lives elsewhere and has to be held.
   */
  private landPlate(s: SimState, v: LevelView, on: boolean): void {
    const o = this.land, st = stripStatus(s), d = nextLander(s), vis = on && v.s > 2 && (!this.L.compact || !!d); show(o.el, vis); if (!vis) return; at(o.el, v.x + (DECK.x0 + 17) * v.s, v.y - 23 * v.s);
    if (!d) { const w = st.status === 'clear' ? 'Clear' : st.status === 'use' ? 'In use' : ''; text(o.who, 'Landing strip'); text(o.stop, ''); text(o.num, ''); text(o.small, w); show(o.go, false); show(o.said, false); show(o.off, false); return; }
    o.id = d.id; const chk = q.landCheck(s, d.id), good = chk.odds.good, final = d.phase === 'final', round = d.phase === 'waveOff' || d.phase === 'bolter', short = q.marginSeconds(s, d), blocked = chk.blocked[0]?.text ?? (short < 0 && !final ? `Battery runs out ${mmss(-short)} short of the deck` : ''), given = d.cleared || final;
    text(o.who, `${d.tail} ${round ? 'going round' : final ? 'on final' : given ? 'cleared' : d.phase === 'marshal' ? 'next to land' : 'coming home'}`);
    // An obstacle comes first and the odds turn grey: they only hold once it is gone.
    text(o.stop, blocked); text(o.num, pct(good)); text(o.small, blocked ? 'once that is solved' : oddsLine(good, chk.factors[0]) || 'to land clean'); toggle(o.odds, 'grey', !!blocked); toggle(o.odds, 'warn', !blocked && good < 0.9 && good >= 0.6); toggle(o.odds, 'bad', !blocked && good < 0.6);
    const can = !given && !round && (d.phase === 'marshal' || d.phase === 'return'); show(o.go, can); toggle(o.go, 'go', !blocked && good >= 0.9); toggle(o.go, 'risk', !blocked && good < 0.9); toggle(o.go, 'off', !!chk.blocked[0]);
    show(o.said, given || round); const sec = given ? secondsToTouch(s, d) : 0; text(o.said, round ? 'Going round' : `CLEARED${Number.isFinite(sec) && sec > 0 ? `, wires in ${mmss(sec)}` : ''}`); show(o.off, final);
  }

  private put(el: HTMLElement, x: number, y: number, dx = 16, dy = 18): void {
    const w = el.offsetWidth, hh = el.offsetHeight, L = this.L; let px = x + dx, py = y + dy; if (px + w > L.W - 6) px = x - w - dx; if (py + hh > L.H - 6) py = y - hh - 12; at(el, clamp(px, 6, L.W - w - 6), clamp(py, 6, L.H - hh - 6));
  }
  private dragChip(): void {
    const d = this.act.drag, c = d?.chip; show(this.chip, !!c); if (!d || !c) return; text(this.chipText, c.text); const a = d.kind === 'drone' && (d.target?.kind === 'stack' || d.target?.kind === 'tasking') ? findDrone(this.act.s, d.ids[0]!) : null; show(this.chipIcon, !!a); if (a) attr(this.chipIcon, 'src', icon(a.type, 26, C.select)); for (const t of ['ok', 'wait', 'risk', 'no']) toggle(this.chip, t, c.tone === t); toggle(this.chip, 'long', c.text.length > 46); this.put(this.chip, d.x, d.y, 22, 24);
  }
  /** Where on the sheet a thing is, for notes that sit beside it. */
  anchor(r: Ref | null): { x: number; y: number } | null {
    const act = this.act, V = act.V; if (!r) return null; const L = this.L;
    switch (r.kind) {
      case 'drone': { const id = typeof r.id === 'number' ? r.id : act.s.drones.find((d) => d.tail === r.id)?.id ?? -1, p = act.placed.get(id)?.[0]; if (p && p.a > 0.2) return { x: p.x, y: p.y }; const row = document.querySelector<HTMLElement>(`[data-drone="${id}"]`); return row ? this.mid(row) : null; }
      case 'spot': case 'cat': { const sp = act.spotPoint(String(r.id)); return sp; } case 'lift': return act.spotPoint(String(r.id));
      case 'strip': { const v = V[0]; return { x: v.x - 40 * v.s, y: v.y - 5 * v.s }; } case 'env': case 'ship': return this.dial?.handleAt() ?? { x: L.helm.x + L.helm.w - 104, y: L.helm.y + L.helm.h / 2 };
      case 'bus': { const e = document.querySelector<HTMLElement>(`[data-bus="${r.id}"]`); return e ? this.mid(e) : null; } case 'tasking': { const e = document.querySelector<HTMLElement>(`[data-tasking="${r.id}"]`); return e ? this.mid(e) : null; } case 'mount': { const e = document.querySelector<HTMLElement>(`[data-mount="${r.id}"]`); return e ? this.mid(e) : null; }
      case 'door': { const d = DOORS.find((x) => x.id === r.id), l = d && act.doorLevels(d.a, d.b).find((x) => V[x as 0].a > 0.5); if (!d || l === undefined) return null; const v = V[l as 0]; return { x: v.x + d.x * v.s, y: v.y + d.y * v.s }; }
      case 'comp': { const c = COMPS.find((x) => x.id === r.id), v = c && V[c.level]; return c && v && v.a > 0.5 ? { x: v.x + ((c.x0 + c.x1) / 2) * v.s, y: v.y + ((c.y0 + c.y1) / 2) * v.s } : null; }
      case 'team': return act.teamAt(Number(r.id)); case 'contact': { const c = act.s.contacts.find((x) => x.id === r.id), ch = act.game.ui.layer === 'sea' ? act.chart : act.inset; return c && ch ? ch.toSheet(c.x, c.y) : null; } default: return null;
    }
  }
  /** Two rules after the same thing: said right there, for as long as it is news. Press it to see the one that lost. */
  private clash = [0, 1, 2].map(() => { const o = { el: button('', 'float clashmark', () => this.act.openRule(o.loser)), loser: 0 }; return o; });
  private quarrels(s: SimState): void {
    const seen = new Set<string>(), list = s.clashes.filter((c) => c.winner !== 'player' && s.time - c.t < 12).reverse().filter((c) => { const k = c.ref.kind + c.ref.id; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 3);
    this.clash.forEach((o, i) => { const c = list[i], a = c && placeOf(s, c.winner as number), z = c && placeOf(s, c.loser), p = c && a && z ? this.anchor(c.ref) : null; show(o.el, !!p); if (!c || !p) return; o.loser = c.loser; text(o.el, `Rule ${a} over ${z}`); attr(o.el, 'title', numbered(s.rules, c.text)); // On the power panel it stays in its own row, everywhere else it sits above the thing.
      const row = c.ref.kind === 'bus'; at(o.el, clamp(p.x + (row ? 62 : 18), 4, this.L.W - 110), clamp(row ? p.y - 9 : p.y - 34 - i * 2, 44, this.L.H - 24)); });
  }
  private mid(e: HTMLElement): { x: number; y: number } { let x = e.offsetWidth / 2, y = e.offsetHeight / 2, n: HTMLElement | null = e; while (n && !n.classList.contains('dc')) { x += n.offsetLeft - n.scrollLeft; y += n.offsetTop - n.scrollTop; n = n.offsetParent as HTMLElement | null; } return { x, y }; }

  private refusal(): void {
    const ui = this.act.game.ui, r = ui.refusal, age = r ? performance.now() / 1000 - r.t : 9, on = !!r && age < STAY && !this.act.drag; show(this.no, on); if (!on || !r) { if (r && age >= STAY) ui.refusal = null; return; }
    if (this.noKey !== r.t) { this.noKey = r.t; this.fix = r.reason.fix ?? null; text(this.noText, r.reason.text); if (this.fix) text(this.noFix, fixLabel(this.act.s, this.fix)); show(this.noFix, !!this.fix); const p = this.anchor(r.at) ?? this.anchor(r.reason.refs[0] ?? null) ?? { x: this.act.x, y: this.act.y }; this.put(this.no, p.x, p.y, 26, 20); } style(this.no, 'opacity', String(clamp((STAY - age) * 3, 0, 1)));
  }
  /** The refused object and whoever is in its way, for outlining. */
  get culprits(): Ref[] { const r = this.act.game.ui.refusal; return r ? r.reason.refs : this.act.drag?.chip?.refs ?? []; }

  private tooltip(s: SimState): void {
    const t = this.act.tip, on = !!t && !this.act.menu && !this.act.drag; show(this.tip, on); if (!on || !t) return; const lines = [...tipLines(s, t.ref).filter(Boolean).slice(0, 3), ruleLine(s, t.ref)].filter(Boolean), key = lines.join('\n');
    if (this.tip.dataset.k !== key) { this.tip.dataset.k = key; this.tip.replaceChildren(...lines.map((l, i) => i ? h('div', 'dim', l) : h('b', '', l))); } // On a small screen it goes to the foot of the plan, clear of the panel beside it.
    if (this.L.compact) at(this.tip, 8, this.L.H - this.tip.offsetHeight - 6); else this.put(this.tip, t.x, t.y, 16, 20);
  }
  private menuNotes: HTMLElement[] = [];
  private contextMenu(s: SimState): void {
    const m = this.act.menu; show(this.menu, !!m); if (!m) { this.menuKey = ''; return; } const list = actionsFor(s, m.ref), key = m.ref.kind + m.ref.id + list.map((a) => a.id + a.label + (a.off ? 0 : 1) + (a.on ? 1 : 0) + (a.hold ? 1 : 0)).join();
    // Notes change by the second. The buttons stay, or a press would land on one that is no longer there.
    if (key === this.menuKey) { list.forEach((a, i) => { const n = this.menuNotes[i]; if (n) text(n, a.off ?? a.note ?? ''); }); return; }
    const fresh = this.menuKey === ''; this.menuKey = key; this.menuNotes = []; this.menu.replaceChildren(h('div', 'cap', nameOf(s, m.ref)), ...list.map((a) => {
      const run = (): void => { this.act.menu = null; this.act.run(m.ref, a.id); }, b = a.hold ? holdButton('', a.danger ? 'danger' : '', run) : button('', (a.off ? 'off' : '') + (a.danger ? ' danger' : '') + (a.on ? ' now' : ''), run), l = h('span', '', (a.on ? '● ' : '') + a.label + (a.hold ? ', hold to confirm' : '')), n = h('small', '', a.off ?? a.note ?? ''); this.menuNotes.push(n); l.append(n); b.append(l); if (a.key) b.append(h('kbd', '', a.key)); return b;
    })); if (!list.length) this.menu.append(h('div', 'cap', 'Nothing to do here')); if (fresh) { this.put(this.menu, m.x, m.y, 4, 4); cue('open'); }
  }
  private hint = svg('svg', { class: 'hint' }); private lead = svg('path', { stroke: css(C.select), 'stroke-width': '1.5', fill: 'none' }); private ringA = svg('circle', { fill: 'none', stroke: css(C.select), 'stroke-width': '2' }); private way = svg('path', { stroke: css(C.select), 'stroke-width': '1.25', 'stroke-dasharray': '3 6', opacity: '0.5', fill: 'none' }); private ringB = svg('circle', { fill: 'none', stroke: css(C.select), 'stroke-width': '1.5', r: '17', opacity: '0.6' }); private hand = svg('path', { d: 'M0 0V17L4 13.4 6.6 19.2 9.2 18 6.7 12.4 12 12Z', fill: css(C.select), stroke: css(C.ground), 'stroke-width': '1.25' }); private press = svg('circle', { r: '10', fill: css(C.select), opacity: '0.3' });
  /** A click lesson points at the button itself, not at the thing the button is about. */
  private pressable(r: Ref | null, gesture: string): { x: number; y: number } | null { if (gesture !== 'click' || !r) return null; const b = r.kind === 'cat' ? this.cats[r.id === 'C2' ? 'C2' : 'C1'].go : r.kind === 'strip' ? this.land.go : null, host = b?.closest<HTMLElement>('.plate'); if (!b || !host || host.hidden || b.hidden) return null; const m = /translate\((-?\d+)px, ?(-?\d+)px\)/.exec(host.style.transform); if (!m) return null; let x = Number(m[1]) + b.offsetWidth / 2, y = Number(m[2]) + b.offsetHeight / 2; for (let n: HTMLElement | null = b; n && n !== host; n = n.offsetParent as HTMLElement | null) { x += n.offsetLeft; y += n.offsetTop; } return { x, y }; }
  /** On a phone the thing may sit behind another tab: point at the tab first. */
  private hiddenTab(r: Ref | null): { x: number; y: number } | null {
    const lay = this.act.game.ui.layer; if (r && ['strip', 'cat', 'spot', 'lift'].includes(r.kind) && lay !== 'deck' && lay !== 'hangar') { const b = document.querySelector<HTMLElement>('.dc [data-layer="deck"]'); return b ? this.mid(b) : null; }
    if (!this.L.compact) return null; const id = r?.kind === 'env' || r?.kind === 'ship' ? 'helm' : r?.kind === 'bus' ? 'power' : r?.kind === 'tasking' ? 'orders' : ''; if (!id) return null; const e = document.querySelector<HTMLElement>(`.tabsbar [data-tab="${id}"]`); return e && e.getAttribute('aria-pressed') !== 'true' ? this.mid(e) : null; }
  private plates = false; private coachId = ''; private since = 0;
  /** One line at a time on a leader beside its object. After four idle seconds a ghost hand shows the gesture. */
  private coachLine(s: SimState, now: number): void {
    // A lesson waits while the ship burns.
    const c = s.scenario.coach, dmg = watch(s), on = !!c && !dmg.trapped.length && !dmg.list.some((x) => x.fire > 0 || x.kind === 'flood') && !s.outcome && !this.act.menu && !this.dial?.held && !(this.act.drag && c.gesture !== 'drag'); show(this.coach, on); attr(this.hint, 'display', on ? '' : 'none'); if (!on || !c) { this.coachId = ''; return; }
    if (c.gesture === 'click' && ((c.anchor?.kind === 'strip' && this.land.go.hidden) || (c.anchor?.kind === 'cat' && this.cats[c.anchor.id === 'C2' ? 'C2' : 'C1'].stop)) && this.plates) { show(this.coach, false); attr(this.hint, 'display', 'none'); return; }
    if (this.coachId !== c.id) { if (this.coachId) cue('coach'); this.coachId = c.id; this.since = now; } text(this.coach, c.line);
    const w = this.coach.offsetWidth, hh = this.coach.offsetHeight, L = this.L, tab = this.hiddenTab(c.anchor), a = tab ?? this.pressable(c.anchor, c.gesture) ?? this.anchor(c.anchor); if (this.act.drag || this.dial?.held || performance.now() / 1000 - this.act.lastInput < 1) this.since = Math.max(this.since, now - 1);
    if (!a) { at(this.coach, L.main.x + L.main.w / 2 - w / 2, L.main.y + 34); attr(this.hint, 'display', 'none'); return; }
    const to = tab ? null : c.anchor?.kind === 'env' && c.gesture === 'drag' ? this.dial?.bestAt() ?? null : this.anchor(c.to);
    // Beside the object, on the side with room, clear of the thing being pointed at and of the way to the target.
    const low = a.y > L.H * 0.7, x = L.compact ? clamp(L.main.x + L.main.w / 2 - w / 2, 4, L.W - w - 4) : clamp(low ? a.x - w / 2 : a.x + (a.x + w + 60 < L.main.x + L.main.w ? 44 : -44 - w), 8, L.W - w - 8), y = L.compact ? (a.y > L.H * 0.62 ? L.main.y + 4 : L.H - hh - 8) : low ? Math.min(a.y - hh - 64, L.dock.y - hh - 12) : clamp(a.y + (to && to.y > a.y ? -58 : 40), L.main.y + 4, L.H - hh - 8); at(this.coach, x, y);
    const sx = clamp(a.x, x + 12, x + w - 12), sy = a.y > y + hh ? y + hh : a.y < y ? y : a.y, d = Math.hypot(a.x - sx, a.y - sy) || 1, k = Math.max(0, 1 - 24 / d), pulse = 0.5 + 0.5 * Math.sin(now * 3.2);
    // A long line across the numbers of a small screen says less than the ring alone.
    attr(this.lead, 'display', L.compact && d > 120 ? 'none' : ''); attr(this.lead, 'd', `M${sx.toFixed(1)} ${sy.toFixed(1)}L${lerp(sx, a.x, k).toFixed(1)} ${lerp(sy, a.y, k).toFixed(1)}`); attr(this.ringA, 'cx', a.x.toFixed(1)); attr(this.ringA, 'cy', a.y.toFixed(1)); attr(this.ringA, 'r', (21 + pulse * 3).toFixed(1)); attr(this.ringA, 'opacity', (0.55 + 0.35 * pulse).toFixed(2));
    const idle = now - this.since - 4, show2 = idle > 0 && c.gesture !== 'none' && c.gesture !== 'hold'; for (const e of [this.way, this.ringB]) attr(e, 'display', show2 && to && c.gesture === 'drag' ? '' : 'none'); attr(this.hand, 'display', show2 ? '' : 'none'); if (!show2) { attr(this.press, 'display', 'none'); return; }
    // Press, carry, let go, wait, again.
    const t = (idle % 2.8) / 2.8, drag = c.gesture === 'drag' && to, go = drag ? clamp((t - 0.18) / 0.5, 0, 1) : 0, e = go * go * (3 - 2 * go), px = drag ? lerp(a.x, to.x, e) : a.x, py = drag ? lerp(a.y, to.y, e) : a.y, down = drag ? t > 0.12 && t < 0.74 : t > 0.35 && t < 0.6;
    attr(this.hand, 'transform', `translate(${px.toFixed(1)} ${py.toFixed(1)}) scale(${down ? 1 : 1.12})`); attr(this.hand, 'opacity', Math.min(1, t * 8, (1 - t) * 6).toFixed(2)); attr(this.press, 'display', down ? '' : 'none'); attr(this.press, 'cx', px.toFixed(1)); attr(this.press, 'cy', py.toFixed(1));
    if (to) { attr(this.way, 'd', `M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${to.x.toFixed(1)} ${to.y.toFixed(1)}`); attr(this.ringB, 'cx', to.x.toFixed(1)); attr(this.ringB, 'cy', to.y.toFixed(1)); }
  }
}
function svg<K extends keyof SVGElementTagNameMap>(tag: K, a: Record<string, string>): SVGElementTagNameMap[K] { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; }

