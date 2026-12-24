import type { BusId, Drone, Ref, ShipLights, SimState, Tasking } from '../../sim/index.ts';
import { airborne, findDrone, frameOf, q, SCENARIOS } from '../../sim/index.ts';
import { BUSES, BUS_NAME, LINES, POWER } from '../../sim/data/power.ts';
import type { LayerId } from '../../game/game.ts';
import { actionsFor, nameOf, ruleActions, type Action } from '../table/actions.ts';
import { clamp, mmss, sameRef } from '../table/ctx.ts';
import type { DropTarget, Interact } from '../table/interact.ts';
import { missionText } from '../table/interact.ts';
import { inRect, type Layout, type LevelView, type Rect } from '../table/layout.ts';
import { applyTokens } from '../table/theme.ts';
import { findCrises, type Crisis } from './crises.ts';
import { cue } from './cue.ts';
import { crewPanel } from './crew.ts';
import { EndScreen } from './end.ts';
import { askCards, RuleBook, rulePanel } from './rules.ts';
import { causeFlag } from '../table/ctx.ts';
import { placeOf, ruleLine, starterOrders } from '../table/rulewords.ts';
import { contactOf, taskingNow } from '../table/contacts.ts';
import { behindBus, reactorWhy, watch } from '../table/damage.ts';
import { chargeTimes, droneState, fit, loadText, marginText, pct, taskText, tipLines } from './describe.ts';
import { attr, button, h, holdButton, place, Rows, show, style, text, toggle } from './dom.ts';
import { wishCard } from './wish.ts';
import { Hold } from './hold.ts';
import { icon } from './icon.ts';
import { Overlay } from './overlay.ts';
import { WindPolar } from './polar.ts';
import './style.css';

type Part = { update(s: SimState, now: number): void; resize?(L: Layout): void };
const ROW_H = 38;

/** A battery bar in the page, same reading as the one on the deck. */
function setBat(el: HTMLElement, level: number, bad: boolean): void { style(el, '--c', bad ? 'var(--bad)' : level < 0.25 ? 'var(--caution)' : 'var(--ink)'); for (let i = 0; i < 4; i++) style(el.children[i] as HTMLElement, '--f', clamp(level * 4 - i, 0, 1) * 100 + '%'); }
const bat = (): HTMLElement => h('div', 'bat', h('i'), h('i'), h('i'), h('i'));

/** All DOM panels of the table. They read the state every few frames and speak through `act`. */
export class Panels {
  readonly root = h('div', 'dc'); readonly polar: WindPolar; readonly overlay: Overlay;
  private parts: Part[] = []; private L!: Layout; private at = -1; private tab: 'orders' | 'helm' | 'power' | 'crew' = 'orders'; private tabsbar = h('div', 'tabsbar'); private polarShown = true;
  crises: Crisis[] = []; private end: EndScreen; private book: RuleBook;

  constructor(private act: Interact) {
    applyTokens(this.root); this.helmFlag = this.ruleFlag({ kind: 'ship', id: 0 }); const helm = h('div', 'panel dock helm', h('span', 'cap', 'Helm and wind'), this.helmFlag);
    this.parts.push(this.topBar(), this.stack(), this.rightColumn(), this.power(), this.slot()); this.root.append(helm); this.helm = helm; this.polar = new WindPolar(act, helm, this.root); this.overlay = new Overlay(act, this.root); this.overlay.dial = this.polar; this.end = new EndScreen(act, this.root);
    this.root.append(this.tabsbar); for (const [id, label] of [['orders', 'Orders'], ['helm', 'Helm'], ['power', 'Power'], ['crew', 'Crew']] as const) { const b = button(label, '', () => { this.tab = id; this.layoutTabs(); }); b.dataset.tab = id; this.tabsbar.append(b); }
    this.root.addEventListener('pointerdown', () => { act.lastInput = performance.now() / 1000; }, true);
    act.crisis = () => this.crises[0]?.ref ?? null; act.openMenu = () => this.openMenu(); this.book = new RuleBook(act, this.root); act.openRule = (id) => { if (!act.s.outcome) this.book.open(id); };
  }
  /** The rule that has something in its hands, right beside it. Pressing it offers to take over. */
  private ruleFlag(ref: Ref): HTMLButtonElement { const b = button('', 'rflag', (e) => { const p = this.root.getBoundingClientRect(), z = p.width / this.L.W || 1; this.act.menu = { ref, x: (e.clientX - p.left) / z, y: (e.clientY - p.top) / z }; }); b.addEventListener('pointerdown', (e) => e.stopPropagation()); b.hidden = true; return b; }
  private flagNow(b: HTMLElement, s: SimState, ref: Ref): void { const x = q.ruleDriving(s, ref), t = x ? causeFlag(s, { by: 'rule', ruleId: x.id }) : ''; text(b, t); show(b, !!t); if (t) attr(b, 'title', ruleLine(s, ref)); }
  private helmFlag: HTMLButtonElement; private helm: HTMLElement; private box: Record<string, HTMLElement> = {}; private modal: HTMLElement | null = null;

  resize(L: Layout): void {
    this.L = L; this.root.style.width = L.W + 'px'; this.root.style.height = L.H + 'px'; toggle(this.root, 'compact', L.compact); for (const p of this.parts) p.resize?.(L); place(this.helm, L.helm);
    this.layoutTabs(); this.polar.resize(L); this.overlay.resize(L);
  }
  /** On a phone the right side shows one of three tabs. */
  private layoutTabs(): void {
    const L = this.L; this.polarShown = !L.compact || this.tab === 'helm'; if (!L.compact) { for (const k of ['right', 'power', 'slot', 'sea', 'qpane', 'opane']) if (this.box[k]) show(this.box[k]!, !(k === 'sea' && !L.sea.w)); show(this.helm, true); return; }
    const r = L.right, body: Rect = { x: r.x, y: r.y + 40, w: r.w, h: r.h - 40 }; place(this.tabsbar, { x: r.x, y: r.y, w: r.w, h: 36 }); for (const b of this.tabsbar.children) attr(b, 'aria-pressed', String((b as HTMLElement).dataset.tab === this.tab));
    for (const k of ['qpane', 'opane', 'sea']) if (this.box[k]) show(this.box[k]!, false); place(this.box.slot!, body); show(this.box.slot!, this.tab === 'crew'); place(this.box.right!, body); show(this.box.right!, this.tab === 'orders'); place(this.box.power!, { ...body, h: Math.min(body.h, 260) }); show(this.box.power!, this.tab === 'power'); place(this.helm, { ...body, h: Math.min(body.h, 230) }); show(this.helm, this.tab === 'helm'); this.polar.resize({ ...L, helm: { ...body, h: Math.min(body.h, 230) } });
  }

  update(now: number, dt: number, V: Record<0 | 1 | 2, LevelView>): void {
    const s = this.act.s; if (now - this.at > 0.1) { this.at = now; this.crises = findCrises(s); this.badge(s); this.slowDown(s); for (const p of this.parts) p.update(s, now); this.end.update(s); this.book.update(s); this.flagNow(this.helmFlag, s, { kind: 'ship', id: 0 }); }
    this.overlay.update(now, V); this.polar.update(dt, now, this.polarShown);
  }

  /** The way to the compartments shows how many rooms are in trouble, whatever layer is up. */
  private badge(s: SimState): void { const b = this.root.querySelector<HTMLElement>('[data-layer="comps"]'); if (!b) return; const w = watch(s), n = w.list.filter((x) => x.fire > 0 || x.water > 0.05 || w.catches.has(x.comp)).length; attr(b, 'data-n', n ? String(n) : ''); toggle(b, 'alert', n > 0); toggle(b, 'burns', w.list.some((x) => x.fire > 0)); }
  private slowUntil = 0; private slowText = ''; private known: { seed: number; keys: Set<string> } = { seed: -1, keys: new Set() };
  /** A new loss under way or a new job is no time for running at four times speed. */
  private slowDown(s: SimState): void {
    const g = this.act.game; if (this.known.seed !== s.seed || s.time < 1) this.known = { seed: s.seed, keys: new Set() }; const jobs = s.taskings.filter((t) => t.status === 'active' || t.status === 'offered'), fresh = this.crises.find((c) => !this.known.keys.has(c.key))?.place ?? jobs.find((t) => !this.known.keys.has(`task${t.id}`))?.title; this.known.keys = new Set([...this.crises.map((c) => c.key), ...jobs.map((t) => `task${t.id}`)]);
    if (fresh && g.speed > 1 && !g.paused) { g.speed = 1; this.slowUntil = performance.now() + 6000; this.slowText = `SLOWED TO 1x. ${fresh.toUpperCase()}`; cue('clock'); }
  }

  /** Let a row or card be picked up like the airframe itself. */
  private grip(el: HTMLElement, ref: () => Ref | null, kind: 'drone' | 'team' | 'mount'): void {
    let from: { x: number; y: number; id: number } | null = null, held = 0, dragging = false; const pt = (e: PointerEvent): { x: number; y: number } => { const b = this.root.getBoundingClientRect(), k = b.width / this.L.W || 1; return { x: (e.clientX - b.left) / k, y: (e.clientY - b.top) / k }; };
    const ev = (k: 'move' | 'up' | 'cancel', e: PointerEvent): void => { const p = pt(e); this.act.pointer({ kind: k, ...p, button: 0, shift: e.shiftKey, alt: e.altKey, ctrl: e.ctrlKey, delta: 0, touch: e.pointerType === 'touch' }); };
    const menu = (p: { x: number; y: number }): void => { const r = ref(); if (r) { this.act.select(r); this.act.menu = { ref: r, ...p }; } };
    el.addEventListener('pointerdown', (e) => { if ((e.target as HTMLElement).closest('button')) return; const p = pt(e); from = { ...p, id: e.pointerId }; dragging = false; el.setPointerCapture(e.pointerId); this.act.menu = null; held = window.setTimeout(() => { if (from && !dragging && (e.button === 2 || e.pointerType === 'touch')) { from = null; menu(p); } }, 380); });
    el.addEventListener('pointermove', (e) => { if (!from) return; const p = pt(e); if (!dragging && Math.hypot(p.x - from.x, p.y - from.y) > 4) { const r = ref(); if (!r) return; dragging = true; clearTimeout(held); this.act.dragFrom(kind, r.id, p.x, p.y); } if (dragging) ev('move', e); });
    el.addEventListener('pointerup', (e) => { clearTimeout(held); if (dragging) ev('up', e); else if (from) { const r = ref(); if (r) { if (e.button === 2) { this.act.x = from.x; this.act.y = from.y; this.act.obvious(r); } else { this.act.select(r, e.shiftKey); cue('select'); } } } from = null; dragging = false; });
    el.addEventListener('pointercancel', (e) => { clearTimeout(held); if (dragging) ev('cancel', e); from = null; dragging = false; }); el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerenter', () => { this.act.game.ui.hover = ref(); }); el.addEventListener('pointerleave', () => { this.act.game.ui.hover = null; });
  }

  // ---- top bar ---------------------------------------------------------------------------------

  private topBar(): Part {
    const g = this.act.game, clock = h('span', 'mono'), speeds = h('span', 'seg'), layers = h('span', 'seg'), goal = h('div', 'goal'), gName = h('span'), gTime = h('b', 'mono'), conf = h('span', 'mono'), bar = h('i'), meter = h('div', 'meter', bar), count = h('span', 'cap');
    const speed = [button('II', '', () => { g.paused = !g.paused; cue('clock'); }, 'Pause (space)'), ...([1, 2, 4] as const).map((k) => button(`${k}x`, '', () => { g.speed = k; g.paused = false; cue('clock'); }, `${k} times speed`))]; speeds.append(...speed);
    const defs: [LayerId, string][] = [['deck', 'Deck'], ['hangar', 'Hangar'], ['comps', 'Compartments'], ['sea', 'Sea']], tabs = defs.map(([id, name], i) => { const b = button('', '', () => this.act.setLayer(id), `Layer ${i + 1}`); b.dataset.layer = id; b.append(h('kbd', '', String(i + 1)), h('span', '', name)); return b; }); layers.append(...tabs); goal.append(gName, gTime);
    const bell = button('Silence', 'bell', () => g.alarm.hush(), 'Silence the alarm'); bell.append(h('kbd', '', 'Q')); const look = button('Look up', 'look', () => { g.ui.view = 'bridge'; }, 'Stand up from the table and look outside'); look.append(h('kbd', '', 'E'));
    // What the ship shows of herself: her radar at any hour, her lamps at night.
    const radar = button('Radar', 'radar', () => this.act.order({ type: 'radar', mode: this.act.s.sensors.radar === 'on' ? 'silent' : 'on' }), 'Radar on: we see far. Radar silent: we are harder to find'), LAMPS: [ShipLights, string, string][] = [['dark', 'Dark', 'Hard to find. Nobody can land well, and towing is slow (K)'], ['landing', 'Landing', 'Lamps for landing (K)'], ['flood', 'Flood', 'The whole deck lit: towing at full pace, seen from far away']];
    const lamps = h('span', 'seg lamps'), lampB = LAMPS.map(([to, name, tip]) => button(name, '', () => this.act.order({ type: 'lights', to }), tip)), lampOne = button('', 'lampOne', () => this.act.lamps(), 'Deck lights'); lamps.append(h('span', 'cap', 'Lamps'), ...lampB);
    const el = h('div', 'top', h('span', 'name', 'HALCYON'), clock, speeds, layers, look, radar, lamps, lampOne, bell, goal, count, h('span', 'row', h('span', 'cap hide', 'Confidence'), meter, conf), button('Menu', '', () => this.openMenu())); this.root.append(el); const paused = h('div', 'pausebar', 'PAUSED. ORDERS WAIT'); this.root.append(paused);
    return {
      resize: (L) => { place(el, L.top); style(paused, 'left', L.main.x + L.main.w / 2 + 'px'); style(paused, 'transform', 'translateX(-50%)'); style(paused, 'top', L.top.h + 'px'); defs.forEach(([, name], i) => { (tabs[i]!.lastChild as HTMLElement).textContent = L.compact && i === 2 ? 'Rooms' : name; show(tabs[i]!.firstChild as HTMLElement, !L.compact); }); show(look.lastChild as HTMLElement, !L.compact); },
      update: (s) => {
        const over = !!s.outcome; text(clock, mmss(s.time)); toggle(clock, 'dim', over); speed.forEach((b, i) => { b.disabled = over; attr(b, 'aria-pressed', String(!over && (i === 0 ? g.paused : !g.paused && g.speed === [0, 1, 2, 4][i]))); }); tabs.forEach((b, i) => attr(b, 'aria-pressed', String(g.ui.layer === defs[i]![0]))); const note = performance.now() < this.slowUntil && !g.paused; show(paused, (g.paused || note) && !over); toggle(paused, 'slowed', note); text(paused, note ? this.slowText : 'PAUSED. ORDERS WAIT');
        const t = s.taskings.filter((x) => x.status === 'active').sort((a, b) => (a.deadline ?? 1e9) - (b.deadline ?? 1e9))[0]; text(gName, t ? t.title : ''); const left = t?.deadline != null ? t.deadline - s.time : null; text(gTime, left === null ? '' : mmss(left)); toggle(gTime, 'warn', left !== null && left < 60);
        text(conf, String(Math.round(s.confidence))); style(bar, 'width', s.confidence + '%'); toggle(meter, 'warn', s.confidence < 50 && s.confidence >= 25); toggle(meter, 'bad', s.confidence < 25); const up = s.drones.filter(airborne).length; text(count, this.L.compact ? `${up} up` : ''); show(count, this.L.compact); const ring = g.alarm.ringing; show(bell, ring); const night = q.nightNow(s) > 0.3; show(radar, !this.L.compact); attr(radar, 'aria-pressed', String(s.sensors.radar === 'on')); show(lamps, night && !this.L.compact); show(lampOne, night && this.L.compact); lampB.forEach((b, i) => attr(b, 'aria-pressed', String(LAMPS[i]![0] === s.ship.lights))); text(lampOne, s.ship.lights === 'dark' ? 'Dark' : s.ship.lights === 'landing' ? 'Lamps' : 'Flood'); show(look, !(ring && this.L.compact)); if (ring) attr(bell, 'aria-label', `Silence the alarm: ${g.alarm.text ?? ''}`);
      },
    };
  }

  // ---- landing stack ---------------------------------------------------------------------------

  private stack(): Part {
    const mk = (cls: string, title: string): { el: HTMLElement; list: HTMLElement; more: HTMLElement; cap: HTMLElement } => { const list = h('div', 'list'), more = h('div', 'note'), cap = h('div', 'cap', title), el = h('div', `panel stackpane ${cls}`, cap, more, list); this.root.append(el); return { el, list, more, cap }; }, qp = mk('q', 'Landing stack'), op = mk('o', 'Airborne'); this.box.qpane = qp.el; this.box.opane = op.el; let max = 3, maxOut = 8;
    type R = { el: HTMLElement; img: HTMLImageElement; tail: HTMLElement; left: HTMLElement; bat: HTMLElement; doing: HTMLElement };
    const make = (out: boolean) => (d: Drone): R => { const r: R = { el: h('div', 'srow'), img: h('img'), tail: h('span', 'tail'), left: h('span', 'left mono'), bat: bat(), doing: h('div', 'doing') }; r.el.append(r.img, r.tail, r.left, r.bat); if (out) r.el.append(r.doing); r.el.tabIndex = 0; r.img.alt = ''; r.img.draggable = false; r.el.dataset.drone = String(d.id); const ref: Ref = { kind: 'drone', id: d.id }; this.grip(r.el, () => ref, 'drone'); r.el.addEventListener('dblclick', () => this.act.onOpen(ref)); r.el.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.act.select(ref); }); return r; };
    const upd = (r: R, d: Drone): void => { const s = this.act.s, m = q.marginSeconds(s, d), lost = d.link === 'lost'; attr(r.img, 'src', icon(d.type, 24)); text(r.tail, d.tail); text(r.left, lost ? 'no link' : m < 0 ? '-' + mmss(-m) : m > 5400 ? '' : m >= 600 ? `${Math.round(m / 60)} min` : mmss(m)); toggle(r.left, 'bad', m < 0); toggle(r.left, 'warn', m >= 0 && m < 60); setBat(r.bat, lost ? d.lastKnown.battery : d.battery, m < 0); toggle(r.el, 'sel', this.act.selected({ kind: 'drone', id: d.id })); toggle(r.el, 'next', s.deck.stack[0] === d.id || d.phase === 'final');
      const by = d.cause?.by === 'rule' ? placeOf(s, d.cause.ruleId) : 0;
      text(r.doing, d.mission ? { scout: 'searching', patrol: 'on patrol', escort: 'escorting', intercept: d.armed ? 'intercepting' : 'looking', attack: 'attacking', relay: 'relaying', jam: 'jamming', listen: 'listening', rescue: 'rescue', deliver: 'delivering' }[d.mission.kind] : d.phase === 'return' ? by ? `home, rule\u00a0${by}` : 'inbound' : d.phase === 'launch' ? 'climbing' : 'holding'); };
    const rowsQ = new Rows<Drone, R>(qp.list, (d) => String(d.id), make(false), upd), rowsO = new Rows<Drone, R>(op.list, (d) => String(d.id), make(true), upd); let rq: Rect = { x: 0, y: 0, w: 0, h: 0 }, n = 0;
    // Dropping an airborne drone on the queue puts it at that place in line. Next to land is lowest.
    this.act.drops.push((x, y) => { const d = this.act.drag; if (d?.kind !== 'drone' || !inRect(rq, x, y)) return null; const a = findDrone(this.act.s, d.ids[0]!); if (!a || !airborne(a)) return null; return { kind: 'stack', index: clamp(Math.floor((rq.y + rq.h - 6 - y) / ROW_H), 0, Math.max(0, n)) }; });
    return {
      resize: (L) => { const y = L.decks[0].y + 3 * L.s; rq = { x: L.stack.x, y: L.stack.y, w: L.stack.w, h: Math.max(80, y - 24 - L.stack.y) }; const o = { x: L.stack.x, y: y + 48, w: L.stack.w, h: L.stack.y + L.stack.h - y - 48 }; if (!L.compact) { place(qp.el, rq); place(op.el, o); } max = Math.max(2, Math.floor((rq.h - 30) / ROW_H)); maxOut = Math.floor((o.h - 30) / 53); },
      update: (s) => {
        const inQ = s.deck.stack.map((id) => findDrone(s, id)).filter((d): d is Drone => !!d && airborne(d)), fin = s.drones.filter((d) => airborne(d) && d.phase === 'final' && !inQ.includes(d)), queue = [...fin, ...inQ]; n = queue.length;
        rowsQ.set(queue.slice(0, max).reverse()); text(qp.more, queue.length > max ? `+${queue.length - max} more above` : queue.length ? '' : 'Nobody waiting'); show(qp.more, !queue.length || queue.length > max);
        const out = s.drones.filter((d) => airborne(d) && !queue.includes(d)).sort((a, b) => q.marginSeconds(s, a) - q.marginSeconds(s, b)); rowsO.set(out.slice(0, maxOut)); text(op.more, out.length > maxOut ? `+${out.length - maxOut} more` : out.length ? '' : 'None out'); show(op.more, !out.length || out.length > maxOut);
      },
    };
  }

  // ---- right column ----------------------------------------------------------------------------

  private rightColumn(): Part {
    const col = h('div', 'right'), cris = h('div', 'right'), asks = h('div', 'right'), offer = this.offer(), wish = wishCard(this.act), tasks = h('div', 'right'), more = button('', 'quiet', () => { all = true; }); for (const e of [cris, asks, tasks]) { e.style.position = 'relative'; e.style.flex = 'none'; } const card = h('div', 'panel card'), reps = h('div', 'panel reports'); col.append(cris, asks, wish.el, offer.el, tasks, card, reps); const askRows = askCards(this.act, asks); this.root.append(col); this.box.right = col;
    type CR = { el: HTMLElement; title: HTMLElement; clock: HTMLElement; what: HTMLElement; go: HTMLButtonElement[]; c: Crisis }; const born = new Map<string, number>();
    const hold = new Hold(), FULL = 3; let all = false; cris.addEventListener('pointerenter', (e) => { hold.held = e.pointerType !== 'touch'; }); cris.addEventListener('pointerleave', () => { hold.held = false; all = false; });
    const cr = new Rows<Crisis, CR>(cris, (c) => c.key, (c) => { const r: CR = { el: h('div', 'panel card crisis'), title: h('h3', 'grow'), clock: h('span', 'clock'), what: h('p'), go: [0, 1].map((i) => button('', '', () => { const a = r.c.acts[i]; if (a) this.act.orders(a.orders, r.c.ref); })), c }; r.el.append(h('div', 'row', r.title, r.clock), r.what, h('div', 'acts', ...r.go, button('Show me', 'quiet', () => this.act.focus(r.c.ref)))); attr(r.el, 'role', 'alert'); r.el.addEventListener('click', (e) => { if (!(e.target as HTMLElement).closest('button')) this.act.focus(r.c.ref); }); r.el.addEventListener('pointerenter', () => { this.act.game.ui.hover = r.c.ref; }); r.el.addEventListener('pointerleave', () => { this.act.game.ui.hover = null; }); born.set(c.key, performance.now()); return r; },
      (r, c, i) => { r.c = c; toggle(r.el, 'slim', i >= FULL && !all); text(r.title, c.place); text(r.clock, c.left === null ? '' : mmss(c.left)); text(r.what, c.what); show(r.go[0]!.parentElement!, !!c.acts.length); r.go.forEach((b, i) => { const a = c.acts[i], done = a?.off === 'done'; show(b, !!a); style(b, 'visibility', done ? 'hidden' : ''); if (a && !done) { text(b, a.label); b.title = a.note ?? ''; } }); toggle(r.el, 'new', performance.now() - (born.get(c.key) ?? 0) < 3000); });
    type TR = { el: HTMLElement; title: HTMLElement; time: HTMLElement; brief: HTMLElement; now: HTMLElement; bar: HTMLElement; acts: HTMLElement; t: Tasking };
    const tr = new Rows<Tasking, TR>(tasks, (t) => String(t.id), (t) => { const ref: Ref = { kind: 'tasking', id: t.id }, bar = h('i'), r: TR = { el: h('div', 'panel card task'), title: h('h3', 'grow'), time: h('span', 'mono'), brief: h('p', 'dim'), now: h('p', 'now'), bar, acts: h('div', 'acts', button('Accept', 'go', () => this.act.run(ref, 'accept')), button('Decline', '', () => this.act.run(ref, 'decline'))), t }; r.el.append(h('div', 'row', r.title, r.time), r.brief, r.now, h('div', 'bar', bar), r.acts); r.el.dataset.tasking = String(t.id); r.el.addEventListener('click', () => this.act.select(ref)); r.el.addEventListener('pointerenter', () => { this.act.game.ui.hover = ref; }); r.el.addEventListener('pointerleave', () => { this.act.game.ui.hover = null; }); return r; },
      (r, t) => { const s = this.act.s, left = t.deadline === null ? null : t.deadline - s.time, d = this.act.drag; r.t = t; text(r.title, t.title); text(r.time, left === null ? '' : mmss(left)); toggle(r.time, 'warn', left !== null && left < 60); text(r.brief, t.brief); const now = taskingNow(s, t), k = contactOf(s, t); text(r.now, now); show(r.now, !!now); toggle(r.el, 'sel', !!k && (sameRef(this.act.game.ui.hover, { kind: 'contact', id: k.id }) || this.act.selected({ kind: 'contact', id: k.id }) || (d?.target?.kind === 'sea' && d.target.contact === k.id))); show(r.brief, t.status === 'offered' || this.act.selected({ kind: 'tasking', id: t.id }) || s.taskings.filter((x) => x.status === 'active').length < 3); style(r.bar, 'width', clamp(t.progress / Math.max(0.01, t.need), 0, 1) * 100 + '%'); show(r.bar.parentElement!, t.status === 'active' && t.progress > 0); show(r.acts, t.status === 'offered'); toggle(r.el, 'offered', t.status === 'offered'); toggle(r.el, 'drop', d?.target?.kind === 'tasking' && d.target.id === t.id); });
    this.act.drops.push((x, y): DropTarget | null => { if (this.act.drag?.kind !== 'drone') return null; for (const e of tasks.children as HTMLCollectionOf<HTMLElement>) { const r: Rect = { x: col.offsetLeft + tasks.offsetLeft + e.offsetLeft, y: col.offsetTop + tasks.offsetTop + e.offsetTop, w: e.offsetWidth, h: e.offsetHeight }; if (inRect(r, x, y)) return { kind: 'tasking', id: Number(e.dataset.tasking) }; } return null; });
    const sel = this.selectionCard(card), rows: { el: HTMLElement; t: HTMLElement; txt: HTMLElement }[] = Array.from({ length: 5 }, () => { const o = { el: h('div', 'rep'), t: h('span', 't mono'), txt: h('span', 'txt') }; o.el.append(o.t, o.txt); reps.append(o.el); return o; });
    return {
      resize: (L) => { place(col, L.right); }, update: (s, now) => {
        const list = hold.apply(this.crises), room = all ? 12 : FULL + 3; cr.set(list.slice(0, room)); if (list.length > room) { text(more, `${list.length - room} more`); if (!more.isConnected) col.insertBefore(more, tasks); } else more.remove(); askRows(s); offer.update(s); wish.update(s); tr.set(s.taskings.filter((t) => t.status === 'active' || t.status === 'offered').sort((a, b) => (a.status === 'offered' ? 0 : 1) - (b.status === 'offered' ? 0 : 1) || (a.deadline ?? 1e9) - (b.deadline ?? 1e9) || a.id - b.id).slice(0, 7)); sel(s, now);
        const n = this.L.H > 1000 ? 5 : 4, last = s.reports.slice(-n); rows.forEach((o, i) => { const r = last[i - (5 - last.length)]; show(o.el, !!r); if (!r) return; text(o.t, mmss(r.t)); const src = r.cause?.by === 'rule' ? (() => { const id = (r.cause as { ruleId: number }).ruleId, x = s.rules.find((y) => y.id === id); const up = last[i - (5 - last.length) - 1]?.cause, again = up?.by === 'rule' && up.ruleId === id; return x ? again ? ` (rule\u00a0${placeOf(s, id)})` : ` (rule\u00a0${placeOf(s, id)}: ${x.name})` : ' (a rule that is gone)'; })() : ''; text(o.txt, `${r.from}: ${r.text}${src}`); for (const l of ['info', 'good', 'warn', 'bad']) toggle(o.el, l, r.level === l); });
      },
    };
  }
  /** In the sandbox the starter book is offered from the start. Elsewhere it waits behind its button in the rule list. */
  private offer(): { el: HTMLElement; update: (s: SimState) => void } {
    let no = -1; const el = h('div', 'panel card'), seed = (): number => this.act.game.def.id === 'sandbox' ? this.act.s.seed : -2; el.append(h('h3', '', 'Let the crew do the routine?'), h('p', 'dim', 'Nine standing rules to begin with: home on a low battery, landings in order, plug in after landing, and more. You can change every one.'), h('div', 'acts', button('Load the starter book', 'go', () => { this.act.orders(starterOrders(this.act.s)); }), button('Not now', 'quiet', () => { no = seed(); })));
    return { el, update: (s) => show(el, seed() >= 0 && no !== seed() && !s.rules.length && !s.outcome) };
  }
  private selectionCard(card: HTMLElement): (s: SimState, now: number) => void {
    let key = '', open = false; const facts = new Map<string, HTMLElement>(), notes: [string, HTMLElement][] = []; this.act.onOpen = () => { open = !open; key = ''; };
    const chargeB: { charge: Text | null; fast: Text | null } = { charge: null, fast: null }; const state = h('p'), batEl = bat(), dl = h('dl', 'facts'), acts = h('div', 'acts'), hist = h('div', 'dim'); hist.style.cssText = 'font-size:12px;margin-top:8px';
    const fact = (k: string, v: string): void => { let e = facts.get(k); if (!e) { e = h('dd'); facts.set(k, e); dl.append(h('dt', '', k), e); } text(e, v); };
    return (s) => {
      const list = this.act.game.ui.selection, r = list[0]; show(card, !!r && (r.kind !== 'tasking')); if (!r || r.kind === 'tasking') { key = ''; return; }
      const as = list.length === 1 ? actionsFor(s, r).filter((a) => !a.id.startsWith('rule') || r.kind === 'rule') : [], by = list.length === 1 ? ruleActions(s, r).filter(() => r.kind !== 'rule') : [], d = r.kind === 'drone' ? findDrone(s, Number(r.id)) : null, k = list.map((x) => x.kind + x.id).join() + as.map((a) => a.id + (d ? a.off ?? '' : a.off ? 1 : 0) + (a.hold ? 1 : 0) + (a.on ? 1 : 0) + a.label).join() + open + by.map((a) => a.id + a.label).join() + (by.length ? ruleLine(s, r) : '');
      if (k !== key) {
        key = k; facts.clear(); dl.replaceChildren(); const title = list.length > 1 ? `${list.length} airframes` : d ? d.tail : nameOf(s, r), head = h('div', 'row'); if (d && list.length === 1) { const im = h('img'); im.src = icon(d.type, 34); im.width = im.height = 34; im.alt = ''; head.append(im); } head.append(h('div', 'grow', h('h3', '', title), h('div', 'dim', d && list.length === 1 ? frameOf(d).name : list.length > 1 ? list.map((x) => nameOf(s, x)).join(', ') : ''))); if (d && list.length === 1) head.append(button(open ? 'Less' : 'More', 'quiet', () => { open = !open; key = ''; }));
        const primary = as.filter((a) => !a.danger && (open || a.main || !a.off)), plug = (a: Action): boolean => a.id === 'charge' || a.id === 'fast', sorted = d && d.charge > 0 ? [...primary.filter(plug).reverse(), ...primary.filter((a) => !plug(a))] : primary, shown = open ? [...sorted, ...as.filter((a) => !sorted.includes(a))] : sorted.slice(0, 7); chargeB.fast = chargeB.charge = null; notes.length = 0;
        acts.replaceChildren(...shown.map((a) => { const b = a.hold ? holdButton(a.label, '', () => this.act.run(r, a.id)) : button(a.label, (a.main && !a.off ? 'go' : '') + (a.off ? ' off' : '') + (a.danger ? ' danger' : ''), () => this.act.run(r, a.id), a.off ?? ''); if (plug(a)) chargeB[a.id as 'charge' | 'fast'] = b.firstChild as Text; if (a.on) b.setAttribute('aria-pressed', 'true'); if (a.off || a.note) { const n = h('small', '', a.off ?? a.note); notes.push([a.id, n]); b.append(n); } if (a.key && !a.off) b.title = `Key ${a.key}`; return b; })); const strip = by.length ? h('div', 'ruled', h('span', '', ruleLine(s, r)), h('div', 'acts', ...by.map((a) => { const b = button(a.id === 'ruleSee' ? 'See it' : a.id === 'ruleOff' ? 'Switch rule off' : a.label, '', () => this.act.run(r, a.id)); b.title = a.note ?? ''; return b; }))) : null; card.replaceChildren(head, ...(d && list.length === 1 ? [batEl] : []), state, ...(strip ? [strip] : []), dl, acts, hist);
      }
      if (!d) for (const [id, n] of notes) { const a = as.find((x) => x.id === id); if (a) text(n, a.off ?? a.note ?? ''); }
      if (list.length > 1) { text(state, 'Drop them on a zone, a tasking or the chart.'); return; }
      if (d) {
        const m = airborne(d) ? q.marginSeconds(s, d) : null; text(state, droneState(s, d)); setBat(batEl, d.battery, m !== null && m < 0); if (d.charge > 0 && (chargeB.charge || chargeB.fast)) { const t = chargeTimes(s, d), say = (n: Text | null, v: string): void => { if (n && n.data !== v) n.data = v; }; say(chargeB.charge, `Charge ${t.slow === null ? '(no power)' : mmss(t.slow)}`); say(chargeB.fast, `Charge fast ${t.fast === null ? '(needs more power)' : mmss(t.fast)}`); } fact('Battery', pct(d.battery) + (m !== null ? `, ${marginText(m)}` : '')); fact('Load', loadText(d)); if (d.hull < 0.98 || open) fact('Hull', pct(d.hull)); if (d.recoverTo) fact('After landing', d.recoverTo); if (d.mission && !airborne(d)) fact('Mission', missionText(s, d.mission)); if (d.cause?.by === 'rule' && !by.length) { const x = s.rules.find((y) => y.id === (d.cause as { ruleId: number }).ruleId); if (x) fact('Sent by', `rule ${placeOf(s, x.id)}, ${x.name}`); }
        if (open) { fact('Wear', pct(d.wear)); fact('Sorties', `${d.sorties}, ${(d.hours * 60).toFixed(0)} min in the air`); if (d.kills) fact('Kills', String(d.kills)); fact('Trouble', frameOf(d).awkward); text(hist, d.history.slice(-3).map((x) => `${mmss(x.t)} ${x.text}`).join('\n')); style(hist, 'white-space', 'pre-line'); } else text(hist, '');
      } else { const l = tipLines(s, r); text(state, l.slice(1).filter(Boolean).join('. ')); text(hist, ''); }
    };
  }

  // ---- power -----------------------------------------------------------------------------------

  private power(): Part {
    const cap0 = h('span', 'cap', 'Power'), el = h('div', 'panel dock power', cap0), left = h('span', 'left mono'), total = h('div', 'total'), rows = h('div', 'grow'), foot = h('div', 'row'); rows.style.cssText = 'display:flex;flex-direction:column;min-height:0'; el.append(left, total, rows, foot); this.root.append(el); this.box.power = el; let order = false; let trial: { bus: BusId; n: number } | null = null;
    const push = button('Push +4', '', () => this.act.order({ type: 'push', on: !this.act.s.power.push }), 'Four more notches while the reactor heats up'), prio = button('Cut order', 'quiet', () => { order = !order; attr(prio, 'aria-pressed', String(order)); }, 'Who loses power first when there is too little'), cap = h('i'), capm = h('div', 'meter', cap), capT = h('span', 'mono dim'); foot.style.cssText = 'font-size:11px;gap:6px;padding-top:3px'; for (const b of [push, prio]) b.style.cssText = 'font-size:11px;padding:1px 7px'; capT.style.fontSize = '11px'; foot.append(push, prio, h('span', 'grow'), h('span', 'dim', 'Launch charge'), capT); capm.style.width = '44px';
    type B = { el: HTMLElement; cells: HTMLElement; n: HTMLElement; lab: HTMLElement; name: HTMLElement; up: HTMLButtonElement; flag: HTMLElement }; const bus = {} as Record<BusId, B>;
    const move = (b: BusId): void => { const p = this.act.s.power.priority.filter((x) => LINES.includes(x)), i = p.indexOf(b); if (i > 0) { p.splice(i, 1); p.splice(i - 1, 0, b); this.act.order({ type: 'powerPriority', priority: [...p, ...BUSES.filter((x) => !LINES.includes(x))] }); } };
    for (const b of LINES) {
      const cells = h('div', 'cells'), n = h('span', 'n'), name = h('span', '', BUS_NAME[b].charAt(0).toUpperCase() + BUS_NAME[b].slice(1)), up = button('▲', '', () => move(b), `Keep ${BUS_NAME[b]} longer`), lab = h('span', 'lab', up, name), flag = this.ruleFlag({ kind: 'bus', id: b }), row = h('div', 'bus', lab, cells, h('div', 'end3', flag, n)); for (let i = 0; i < 8; i++) cells.append(h('i', i < POWER.max[b] ? '' : 'none')); row.dataset.bus = b; bus[b] = { el: row, cells, n, lab, name, up, flag }; rows.append(row);
      attr(row, 'role', 'slider'); row.tabIndex = 0; attr(row, 'aria-label', BUS_NAME[b]); attr(row, 'aria-valuemin', '0'); attr(row, 'aria-valuemax', String(POWER.max[b]));
      // Press a notch to ask for that many, the lit one again to give it back, or drag along.
      let start = -1, was = 0; const cellAt = (e: PointerEvent): number => { const r = cells.getBoundingClientRect(), first = cells.firstElementChild!.getBoundingClientRect(); const step = first.width + 2; return clamp(Math.floor((e.clientX - r.left) / step) + 1, 0, POWER.max[b]); };
      cells.addEventListener('pointerdown', (e) => { if (e.button) return; cells.setPointerCapture(e.pointerId); was = this.act.s.power.want[b]; start = cellAt(e); trial = { bus: b, n: start === was ? start - 1 : start }; cue('press'); this.at = -1; }); cells.addEventListener('pointermove', (e) => { if (start < 0 || !trial) return; const c = cellAt(e); if (c !== start || trial.n !== (start === was ? start - 1 : start)) { if (trial.n !== c) cue('notch'); trial = { bus: b, n: c }; this.at = -1; } });
      const end = (ok: boolean) => (): void => { if (ok && trial && trial.n !== this.act.s.power.want[b]) this.act.order({ type: 'power', bus: b, notches: trial.n }, { kind: 'bus', id: b }); trial = null; start = -1; this.at = -1; }; cells.addEventListener('pointerup', end(true)); cells.addEventListener('pointercancel', end(false));
      row.addEventListener('keydown', (e) => { const w = this.act.s.power.want[b], k = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? w + 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? w - 1 : -1; if (k >= 0 && k <= POWER.max[b]) { this.act.order({ type: 'power', bus: b, notches: k }, { kind: 'bus', id: b }); e.preventDefault(); e.stopPropagation(); } });
      row.addEventListener('wheel', (e) => { e.stopPropagation(); }, { passive: true });
    }
    for (let i = 0; i < 22; i++) total.append(h('i'));
    return {
      resize: (L) => { if (!L.compact) place(el, L.power); }, update: (s) => {
        const p = s.power, want = trial ? { ...p.want, [trial.bus]: trial.n } : p.want, got = trial ? q.powerAfter(s, { [trial.bus]: trial.n }) : p.got, asked = BUSES.reduce((a, b) => a + want[b], 0), spare = p.available - asked, need = this.act.helm ? q.notchesForSpeed(s, this.act.helm.speed) : -1; if (order) p.priority.forEach((b) => { if (bus[b]) rows.append(bus[b].el); }); else LINES.forEach((b, i) => { if (rows.children[i] !== bus[b].el) rows.insertBefore(bus[b].el, rows.children[i] ?? null); });
        const why = reactorWhy(s); style(cap0, 'visibility', why ? 'hidden' : ''); text(left, `${why ? why + ', ' : ''}${spare >= 0 ? `${spare} of ${p.available} left` : `${-spare} short`}`); toggle(left, 'warn', spare < 0 || !!why); [...total.children].forEach((c, i) => { const span = Math.max(p.reactorMax, p.available, asked); show(c as HTMLElement, i < span); toggle(c, 'on', i < Math.min(asked, p.available)); toggle(c, 'over', i >= p.available && i < asked); toggle(c, 'lost', i >= p.available && i < p.reactorMax && i >= asked); });
        for (const b of LINES) {
          const o = bus[b], short = got[b] < want[b]; this.flagNow(o.flag, s, { kind: 'bus', id: b }); const hurt = behindBus(s, b); const label = b === 'life' && hurt ? 'Life sup.' : b === 'propulsion' && hurt ? 'Engines' : BUS_NAME[b].charAt(0).toUpperCase() + BUS_NAME[b].slice(1); text(o.name, hurt ? `${label} ${pct(hurt.share)}` : label); style(o.name, 'font-size', hurt ? '11px' : ''); toggle(o.name, 'warn', !!hurt); attr(o.name, 'title', hurt?.text ?? ''); text(o.n, short ? `${got[b]}/${want[b]}` : String(want[b])); toggle(o.n, 'warn', short); show(o.up, order); attr(o.el, 'aria-valuenow', String(want[b]));
          for (let i = 0; i < POWER.max[b]; i++) { const c = o.cells.children[i]!; toggle(c, 'got', i < got[b]); toggle(c, 'short', i >= got[b] && i < want[b]); toggle(c, 'ghost', (b === 'propulsion' && need >= 0 && i < need && i >= want[b]) || (trial?.bus === b && i === trial.n - 1)); }
        }
        text(push, p.scram > 0 ? `Tripped ${mmss(p.scram)}` : p.push ? `Pushing, ${pct(p.heat)} hot` : p.heat > 0.6 ? `Cooling, ${pct(p.heat)}` : 'Push +4'); attr(push, 'aria-pressed', String(p.push)); style(cap, 'width', p.capacitor * 100 + '%'); toggle(capT, 'warn', p.capacitor < 0.25); text(capT, pct(p.capacitor).padStart(4));
      },
    };
  }

  // ---- contextual slot -------------------------------------------------------------------------

  private slot(): Part {
    const el = h('div', 'panel dock slot'), tabs = h('div', 'tabs'), body = h('div', 'body'), sea = h('div', 'panel dock sea', h('span', 'cap', 'Sea')); el.append(tabs, body); this.root.append(el, sea); sea.style.cssText = 'background:transparent;pointer-events:none'; this.box.slot = el; this.box.sea = sea; type T = 'weapons' | 'crew' | 'rules'; let pick: T | null = null, auto: T = 'crew', cur = '';
    const btn = Object.fromEntries((['weapons', 'crew', 'rules'] as T[]).map((t) => [t, button(t === 'weapons' ? 'Armed drones' : t === 'crew' ? 'Crew' : 'Rules', '', () => { pick = t; })])) as Record<T, HTMLButtonElement>; tabs.append(btn.weapons, btn.crew, btn.rules);
    const wList = h('div'), cList = h('div'), rList = h('div'), note = h('p', 'dim'); for (const l of [wList, cList, rList]) l.style.cssText = 'display:flex;flex-direction:column;gap:2px';
    // The ship is defended by its own aircraft: who can fight, with what, and what the others are waiting for.
    type FR = { el: HTMLElement; name: HTMLElement; load: HTMLElement; st: HTMLElement; d: Drone };
    const fighters = new Rows<Drone, FR>(wList, (d) => String(d.id), (d) => { const r: FR = { el: h('div', 'mrow'), name: h('b', '', d.tail), load: h('div', 'n'), st: h('div', 'dim'), d }; r.el.style.gridTemplateColumns = 'auto minmax(0,1fr) auto'; r.st.style.cssText = 'font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis'; r.el.append(r.name, r.st, r.load); this.grip(r.el, () => ({ kind: 'drone', id: r.d.id }), 'drone'); return r; },
      (r, d) => { r.d = d; const n = q.shotsLeft(d), s = this.act.s; text(r.load, `${n ? `${n} ${d.stores['dart'] !== undefined ? (n === 1 ? 'dart' : 'darts') : d.stores['charge'] !== undefined ? (n === 1 ? 'unit' : 'units') : d.stores['torpedo'] !== undefined ? (n === 1 ? 'torpedo' : 'torpedoes') : d.stores['asm'] !== undefined ? (n === 1 ? 'missile' : 'missiles') : n === 1 ? 'shot' : 'shots'}` : 'unarmed'}, battery ${pct(d.battery)}`); text(r.st, droneState(s, d)); toggle(r.load, 'warn', !n || d.battery < 0.3); toggle(r.el, 'sel', this.act.selected({ kind: 'drone', id: d.id })); });
    const crewPart = crewPanel(this.act, (el, ref) => this.grip(el, ref, 'team')); cList.append(crewPart.el);
    const rulePart = rulePanel(this.act, (id) => this.act.openRule(id)); rList.append(rulePart.el); el.append(rulePart.edit);
    return {
      resize: (L) => { if (!L.compact) { place(el, L.slot); if (L.sea.w) place(sea, L.sea); } show(sea, !L.compact && L.sea.w > 0); },
      update: (s) => {
        const hostile = s.contacts.some((c) => (c.playerId ?? c.guess) === 'hostile'), hurt = watch(s).list.length > 0 || s.teams.some((x) => x.trapped), now: T = s.contacts.some((c) => c.domain === 'missile') ? 'weapons' : hurt ? 'crew' : hostile ? 'weapons' : s.rules.length ? 'rules' : 'crew'; if (now !== auto) { auto = now; pick = null; } const t = pick ?? auto; for (const k of ['weapons', 'crew', 'rules'] as T[]) attr(btn[k], 'aria-pressed', String(k === t));
        show(rulePart.edit, t === 'rules'); if (t !== cur) { cur = t; body.replaceChildren(t === 'weapons' ? wList : t === 'crew' ? cList : rList, note); } if (t === 'weapons') { const all = s.drones.filter((d) => d.place.kind !== 'gone' && d.place.kind !== 'wreck' && frameOf(d).loadouts.some((l) => l.armed)), able = (d: Drone): boolean => q.shotsLeft(d) > 0 && d.battery >= 0.5, up = all.filter((d) => d.place.kind === 'air').length, set = all.filter((d) => d.place.kind !== 'air' && able(d)).length; fighters.set(all.sort((a, b) => Number(b.place.kind === 'air') - Number(a.place.kind === 'air') || Number(able(b)) - Number(able(a)) || b.battery - a.battery)); text(note, all.length ? `${up} in the air, ${set} more ready to go. Drag one onto a contact to send it.` : 'No armed aircraft aboard.'); } else if (t === 'crew') { crewPart.update(s); text(note, ''); } else { rulePart.update(s); text(note, ''); }
      },
    };
  }

  // ---- menu ------------------------------------------------------------------------------------

  openMenu(): void {
    if (this.modal) { this.closeMenu(); return; } const g = this.act.game, was = g.paused; g.paused = true; const range = (label: string, min: number, max: number, step: number, val: number, set: (v: number) => void, show2: (v: number) => string): HTMLElement => { const i = h('input'); Object.assign(i, { type: 'range', min: String(min), max: String(max), step: String(step) }); i.value = String(val); const o = h('span', 'mono', show2(val)); i.addEventListener('input', () => { set(Number(i.value)); o.textContent = show2(Number(i.value)); }); return h('label', '', label, i, o); };
    const check = (label: string, on: boolean, set: (v: boolean) => void): HTMLElement => { const b = button(on ? 'On' : 'Off', '', () => { on = !on; set(on); b.textContent = on ? 'On' : 'Off'; b.setAttribute('aria-pressed', String(on)); }); b.setAttribute('aria-pressed', String(on)); return h('label', '', label, h('span'), b); };
    const go = button('Back to the watch', 'go', () => { this.closeMenu(); g.paused = was; }), col = h('div', 'col', go, button('Start this watch again', '', () => { g.start(g.def, g.state.seed); this.closeMenu(); g.paused = false; }), 
      ...(g.home ? [button('Choose another watch', '', () => { this.closeMenu(); g.home!(); })] : Object.values(SCENARIOS).filter((d) => d.id !== g.def.id && d.id !== 'sandbox').map((d) => { const b = button(`Play ${d.name}`, '', () => { g.start(d, 1 + Math.floor(Math.random() * 99999)); this.closeMenu(); g.paused = false; }); b.title = d.blurb; return b; })), ...this.menuExtra.map((f) => f(() => this.closeMenu())));
    this.modal = h('div', 'modal', h('div', 'panel', h('h2', '', 'Paused'), col, range('Volume', 0, 1, 0.05, g.settings.volume, (v) => { g.settings.volume = v; }, pct), check('Mute', g.settings.muted, (v) => { g.settings.muted = v; }), range('Text size', 0.9, 1.3, 0.05, g.settings.uiScale, (v) => { g.settings.uiScale = v; }, pct), check('Low quality', g.settings.quality === 'low', (v) => { g.settings.quality = v ? 'low' : 'normal'; }), check('Less motion', g.settings.reducedMotion, (v) => { g.settings.reducedMotion = v; })));
    this.modal.addEventListener('pointerdown', (e) => { if (e.target === this.modal) { this.closeMenu(); g.paused = was; } }); this.modal.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); this.closeMenu(); g.paused = was; } }); this.root.append(this.modal); go.focus();
  }
  /** Other screens can add buttons to the menu: choose a scenario, save, load. */
  menuExtra: ((close: () => void) => HTMLElement)[] = [];
  closeMenu(): void { this.modal?.remove(); this.modal = null; }
}
export { button, h };
