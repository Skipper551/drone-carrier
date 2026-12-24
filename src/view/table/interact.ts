import type { Contact, Drone, LiftId, Mission, Order, OrderResult, Reason, Ref, SimState, SpotId, Vec2 } from '../../sim/index.ts';
import { airborne, findDrone, frameOf, onBoard, q, spotDef } from '../../sim/index.ts';
import { shipToWorld } from '../../sim/core/math.ts';
import { CATS, COMPS, DECK, DOORS, ISLAND, LIFTS, SPOTS, STRIP } from '../../sim/data/layout.ts';
import type { Game, LayerId } from '../../game/game.ts';
import type { HelmSample, MovePreview } from '../../sim/queries.ts';
import type { SheetPointer } from '../contracts.ts';
import { cue } from '../ui/cue.ts';
import type { TeamPreview } from '../../sim/systems/crew/api.ts';
import { contactIs, taskingOf, thereIn } from './contacts.ts';
import { roomName, watch } from './damage.ts';
import { actionsFor, freeSpots, mainAction, nameOf } from './actions.ts';
import { clamp, kn, mmss, onStrip, sameRef, STRIP_LEN, STRIP_N, STRIP_U } from './ctx.ts';
import type { Placed } from './draw/drones.ts';
import { inRect, insetRect, LEVEL_BOX, toShip, type Layout, type LevelView } from './layout.ts';
import { ZONES } from './zones.ts';

export type DropTarget =
  | { kind: 'spot'; spot: SpotId } | { kind: 'lift'; lift: LiftId } | { kind: 'zone'; id: string; spots: SpotId[] } | { kind: 'strip' }
  | { kind: 'tasking'; id: number } | { kind: 'sea'; x: number; y: number; contact: number | null }
  | { kind: 'comp'; id: string } | { kind: 'drone'; id: number } | { kind: 'mount'; id: string } | { kind: 'stack'; index: number };

/** What the drop would do, said beside the object being dragged. */
export interface Chip { text: string; tone: 'ok' | 'wait' | 'risk' | 'no'; refs: Ref[] }
export interface Drag {
  kind: 'drone' | 'team' | 'mount' | 'pan';
  ids: number[]; mount: string | null;
  x: number; y: number; x0: number; y0: number;
  /** Pointer to object centre at pick-up, so the airframe does not jump under the finger. */
  gx: number; gy: number; since: number;
  target: DropTarget | null; preview: MovePreview | null; chip: Chip | null;
  via: LiftId | null; crew?: TeamPreview | null;
}
export interface Chart { toWorld(px: number, py: number): Vec2; toSheet(wx: number, wy: number): Vec2; rect: { x: number; y: number; w: number; h: number }; scale: number }

const SLOP = 4, HOLD = 0.35, HOLD_TOUCH = 0.45, PIN = 0.25, HOVER = 0.15, TIP = 0.4;

/**
 * The hand on the table: selecting, dragging with live consequences, menus and keys. It owns no
 * truth. It reads the simulation, asks it questions, and speaks through `game.order`.
 */
export class Interact {
  drag: Drag | null = null;
  menu: { ref: Ref; x: number; y: number } | null = null;
  tip: { ref: Ref; x: number; y: number } | null = null;
  /** Course and speed being tried on the polar, with the steady wind they would give. */
  helm: { heading: number; speed: number; from: number; wind: number } | null = null;
  /** Where the pointer last pressed. A tip there would only cover what was just done. */
  private rest = { x: -99, y: -99 }; private away = false;
  /** When the player last pressed something, seconds. */
  lastInput = 0;
  /** Catapults whose launch plate is showing a reason. */
  plateSays: Record<string, boolean> = {};
  /** Width of each launch plate, so the limits can stand beside it. */
  plateW: Record<string, number> = {};
  /** Where that order would take her, for the chart. */
  track: HelmSample[] | null = null;
  placed = new Map<number, Placed[]>();
  legal = new Map<SpotId, boolean>();
  chart: Chart | null = null; inset: Chart | null = null;
  /** Panels register themselves as places to drop things. */
  drops: ((x: number, y: number) => DropTarget | null)[] = [];
  x = -1; y = -1; touch = false;
  cursor = 'default';
  /** Set by the sea chart: metres per pixel and where it is centred, relative to the ship. */
  /** The large chart. It keeps everything known in view until the player zooms or moves it. */
  sea = { half: 6000, halfTo: 6000, cx: 0, cy: 0, mine: false };
  openMenu: () => void = () => {};
  /** Opens the rule book, at one rule or at the list. */
  openRule: (id: number | null) => void = () => {};
  layout!: Layout; V!: Record<0 | 1 | 2, LevelView>;
  now = 0;

  private press: { ref: Ref | null; x: number; y: number; t: number; button: number; held: boolean; shift: boolean } | null = null;
  private hoverRef: Ref | null = null; private hoverAt = 0; private pinAt: { lift: LiftId; t: number } | null = null;
  private slides = new Map<number, { x: number; y: number; t: number }>();
  private queued = new Map<number, number>(); private wasPaused = false;
  private legalRev = -1; private legalAt = 0; private asked = 0;
  private catT = new Map<string, { phase: string; t0: number }>();

  constructor(readonly game: Game) {}
  get s(): SimState { return this.game.state; }

  // ---- questions the painters ask --------------------------------------------------------------

  selected(r: Ref): boolean { return this.game.ui.selection.some((x) => sameRef(x, r)); }
  hovered(r: Ref): boolean { return sameRef(this.game.ui.hover, r); }
  lit(r: Ref): boolean { return this.selected(r) || this.hovered(r); }
  /** Given while paused and not started yet. */
  isQueued(drone: number): boolean { const t = this.queued.get(drone); return t !== undefined && (this.game.paused || this.now < t); }
  slide(id: number): Vec2 | null { const s = this.slides.get(id); if (!s) return null; const k = 1 - clamp((this.now - s.t) / 0.16, 0, 1); if (k <= 0) { this.slides.delete(id); return null; } return { x: s.x * k * k, y: s.y * k * k }; }
  wantsCharge(): boolean {
    if (this.drag?.kind === 'drone') return this.drag.ids.some((id) => { const d = findDrone(this.s, id); return !!d && d.battery < 0.95; });
    return this.s.drones.some((d) => onBoard(d) && ((this.selected({ kind: 'drone', id: d.id }) && d.battery < 0.95) || (d.battery < 0.3 && d.charge === 0)));
  }
  /** Animation of a catapult: how tight, and where the shuttle is. */
  catFx(id: string): { tension: number; shuttle: number } {
    const c = this.s.deck.cats.find((x) => x.id === id)!; let e = this.catT.get(id); if (!e || e.phase !== c.phase) { e = { phase: c.phase, t0: this.s.time }; this.catT.set(id, e); }
    const t = this.s.time - e.t0; if (c.phase === 'tension') return { tension: clamp(t / 1.1, 0, 1), shuttle: 0 }; if (c.phase === 'firing') return { tension: 1, shuttle: clamp((t / 1.6) * (t / 1.6), 0, 1) }; if (c.phase === 'reset') return { tension: 0, shuttle: 1 - clamp((Math.floor(t * 6) / 6) / 3, 0, 1) }; return { tension: 0, shuttle: 0 };
  }

  // ---- giving orders ---------------------------------------------------------------------------

  /** Forget everything in the hand, for a new watch. */
  closeAll(): void { this.drag = null; this.press = null; this.menu = this.tip = null; this.helm = null; this.queued.clear(); }
  order(o: Order, at: Ref | null = null): OrderResult {
    if (this.s.outcome) { const reason: Reason = { code: 'over', text: 'The watch is over', refs: [] }; this.refuse(reason, at); return { ok: false, reason }; }
    const r = this.game.order(o, at); if (r.ok) { cue('order'); if (this.game.paused && 'drone' in o) this.queued.set(o.drone, Infinity); } else cue('refused'); return r;
  }
  orders(list: Order[], at: Ref | null = null): boolean { for (const o of list) if (!this.order(o, at).ok) return false; return true; }
  refuse(reason: Reason, at: Ref | null): void { this.game.ui.refusal = { reason, at, t: performance.now() / 1000 }; cue('refused'); }
  run(ref: Ref, id: string): boolean { const a = actionsFor(this.s, ref).find((x) => x.id === id); if (!a) return false; if (a.open !== undefined) { this.menu = null; this.openRule(a.open); return true; } if (a.off) { this.refuse({ code: 'off', text: a.off, refs: [] }, ref); return false; } return this.orders(a.orders, ref); }
  select(r: Ref | null, add = false): void {
    const ui = this.game.ui; if (!r) { if (!add) ui.selection = []; return; }
    if (add) ui.selection = this.selected(r) ? ui.selection.filter((x) => !sameRef(x, r)) : [...ui.selection.filter((x) => x.kind === r.kind), r]; else ui.selection = [r];
  }
  setLayer(l: LayerId): void { if (this.game.ui.layer !== l) { this.game.ui.layer = l; this.menu = this.tip = null; cue('layer'); } }

  // ---- finding things under the pointer --------------------------------------------------------

  droneAt(x: number, y: number, pad = 0): number | null {
    let best: number | null = null, bd = Infinity;
    for (const [id, list] of this.placed) {
      const d = findDrone(this.s, id); if (!d) continue; const p = list[0]!; if (p.a < 0.2 || !this.levelShown(p.level)) continue;
      const a = frameOf(d), sh = d.fold < 0.5 ? a.spread : a.parked, c = Math.cos(-p.h), s = Math.sin(-p.h), lx = ((x - p.x) * c - (y - p.y) * s) / p.s, ly = ((x - p.x) * s + (y - p.y) * c) / p.s; let hx = 0, hy = 0;
      for (const [fx, fy] of sh) { hx = Math.max(hx, Math.abs(fx)); hy = Math.max(hy, Math.abs(fy)); }
      // A long straight wing is mostly empty box: give the body the box and the wing a strip.
      const wing = hy > hx * 1.4, inBody = wing ? (Math.abs(lx) < hx && Math.abs(ly) < 3) || (Math.abs(lx) < 1.8 && Math.abs(ly) < hy) : Math.abs(lx) < hx && Math.abs(ly) < hy;
      const label = Math.abs(x - p.lx) < 18 && y > p.ly - 2 && y < p.ly + 22, dist = Math.hypot(x - p.x, y - p.y), reach = Math.max(this.touch ? 24 : 13, 0) + pad;
      if (inBody || label || dist < reach) { const w = inBody ? dist * 0.5 : dist; if (w < bd) { bd = w; best = id; } }
    }
    return best;
  }
  private levelShown(l: 0 | 1 | 2): boolean { return this.V[l].a > 0.5; }
  /** Which deck a sheet point is over, in ship metres. */
  deckAt(x: number, y: number, pad = 0): { level: 0 | 1 | 2; x: number; y: number } | null {
    for (const l of [0, 1, 2] as const) { if (!this.levelShown(l)) continue; const v = this.V[l], p = toShip(v, x, y), bx = LEVEL_BOX[l], m = pad / v.s; if (p.x > bx.x0 - m && p.x < bx.x1 + m && p.y > bx.y0 - m && p.y < bx.y1 + m) return { level: l, ...p }; }
    return null;
  }
  overChart(x: number, y: number): Chart | null {
    if (this.inset && inRect(this.inset.rect, x, y)) return this.inset;
    if (this.game.ui.layer === 'sea' && this.chart && inRect(this.chart.rect, x, y) && !inRect(insetRect(this.layout), x, y)) return this.chart; return null;
  }
  contactAt(ch: Chart, x: number, y: number, r = 16): Contact | null { let best: Contact | null = null, bd = r; for (const c of this.s.contacts) { const p = ch.toSheet(c.x, c.y), d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = c; } } return best; }

  pick(x: number, y: number): Ref | null {
    const ch = this.overChart(x, y);
    if (ch) {
      let best: Ref | null = null, bd = this.touch ? 26 : 15; const near = (wx: number, wy: number, ref: Ref): void => { const p = ch.toSheet(wx, wy), d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = ref; } };
      for (const c of this.s.contacts) near(c.x, c.y, { kind: 'contact', id: c.id });
      for (const d of this.s.drones) if (airborne(d)) { const k = d.link === 'lost' ? d.lastKnown : d.pose; near(k.x, k.y, { kind: 'drone', id: d.id }); }
      if (!best) for (const t of this.s.taskings) if (t.area && (t.status === 'active' || t.status === 'offered')) { const p = ch.toSheet(t.area.x, t.area.y), d = Math.hypot(p.x - x, p.y - y); if (Math.abs(d - t.area.r * ch.scale) < 7 || d < 12) best = { kind: 'tasking', id: t.id }; }
      return best;
    }
    const layer = this.game.ui.layer, deck = this.deckAt(x, y, 14);
    if (layer !== 'comps' && layer !== 'sea') { const m = this.below.find((r) => inRect(r, x, y)); if (m) return { kind: 'comp', id: m.id }; for (const t of this.s.teams) if (t.trapped || ['firefight', 'patch', 'fix', 'treat', 'clear'].includes(t.task.kind)) { const p = this.teamAt(t.id); if (p && Math.hypot(p.x - x, p.y - y) < 12) return { kind: 'team', id: t.id }; } }
    if (layer === 'comps') {
      for (const t of this.s.teams) { const p = this.teamAt(t.id); if (p && Math.hypot(p.x - x, p.y - y) < (this.touch ? 22 : 12)) return { kind: 'team', id: t.id }; }
      if (deck) for (const d of DOORS) { const [lx, ly] = [d.x, d.y], lv = this.doorLevels(d.a, d.b); if (lv.includes(deck.level) && Math.hypot(deck.x - lx, deck.y - ly) * this.V[deck.level].s < (this.touch ? 18 : 9) && d.id !== 'FD1-FD2' && d.id !== 'FD2-FD3') return { kind: 'door', id: d.id }; }
    }
    const id = this.droneAt(x, y); if (id !== null) return { kind: 'drone', id };
    if (!deck) return null; const { level: l, x: sx, y: sy } = deck;
    if (l < 2) for (const k of Object.keys(LIFTS) as LiftId[]) { const g = LIFTS[k]; if (Math.abs(sx - g.x) < g.l / 2 + 0.5 && Math.abs(sy - g.y) < g.w / 2 + 0.5) return { kind: 'lift', id: k }; }
    if (layer === 'comps' && (l > 0 || watch(this.s).list.some((t) => t.comp.startsWith('FD')))) { for (const c of COMPS) if (c.level === l && sx >= c.x0 && sx < c.x1 && sy >= c.y0 && sy < c.y1) return { kind: 'comp', id: c.id }; return null; }
    if (l === 0) {
      for (const k of ['C1', 'C2'] as const) { const g = CATS[k]; if (sx > g.from.x - 5 && sx < g.to.x && Math.abs(sy - g.from.y) < 4) return { kind: 'cat', id: k }; }
      const rx = sx - STRIP.from.x, ry = sy - STRIP.from.y, al = rx * STRIP_U.x + ry * STRIP_U.y, off = rx * STRIP_N.x + ry * STRIP_N.y; if (al > 0 && al < STRIP_LEN && Math.abs(off) < STRIP.width / 2) return { kind: 'strip', id: 'strip' };
    }
    const sp = this.spotNear(l as 0 | 1, sx, sy, 6); return sp ? { kind: 'spot', id: sp } : null;
  }
  doorLevels(a: string, b: string): number[] { return [a, b].map((id) => COMPS.find((c) => c.id === id)!.level); }
  /** Marks on the deck plan for trouble further down. A click goes there. */
  below: { id: string; x: number; y: number; w: number; h: number }[] = [];
  private crewPos = new Map<number, Vec2>(); private crewScale = '';
  teamAt(id: number): Vec2 | null { return this.crewPos.get(id) ?? null; }
  crewIn(comp: string): number { let n = 0; for (const t of this.s.teams) if (t.comp === comp && !t.route.length) n++; return n; }
  /** Teams at work below stand in a row at the foot of the room, so its words stay free. Elsewhere they are where they are. */
  private placeTeams(): void {
    const s = this.s, want: { id: number; x: number; y: number; free: boolean }[] = [], scale = `${this.game.ui.layer}/${this.V[0].s}/${this.V[2].y}`, jump = scale !== this.crewScale || this.game.settings.reducedMotion; this.crewScale = scale;
    for (const t of s.teams) {
      const c = COMPS.find((x) => x.id === t.comp)!, v = this.V[c.level]; if (!this.levelShown(c.level) || !t.members.some((m) => m.state !== 'dead')) { this.crewPos.delete(t.id); continue; }
      if (c.level === 2 && !t.route.length) { const all = s.teams.filter((x) => x.comp === t.comp && !x.route.length), w = (c.x1 - c.x0) * v.s, gap = Math.min(24, (w - 22) / Math.max(1, all.length - 1)); if (all.length === 1 && (c.y1 - c.y0) * v.s < 46) want.push({ id: t.id, x: v.x + c.x1 * v.s - 13, y: v.y + ((c.y0 + c.y1) / 2) * v.s, free: false }); else want.push({ id: t.id, x: v.x + ((c.x0 + c.x1) / 2) * v.s + (all.indexOf(t) - (all.length - 1) / 2) * gap, y: v.y + c.y1 * v.s - 12, free: false }); }
      else want.push({ id: t.id, x: v.x + t.pose.x * v.s, y: v.y + t.pose.y * v.s, free: true });
    }
    for (let k = 0; k < 2; k++) for (const a of want) for (const b of want) { if (a === b || !a.free) continue; const dx = a.x - b.x, dy = a.y - b.y, d = Math.hypot(dx, dy); if (d >= 22) continue; const u = d > 0.5 ? { x: dx / d, y: dy / d } : { x: a.id > b.id ? 1 : -1, y: 0 }; a.x += (u.x * (22 - d)) / 2; a.y += (u.y * (22 - d)) / 2; }
    for (const w of want) { const p = this.crewPos.get(w.id); if (!p || jump || Math.hypot(p.x - w.x, p.y - w.y) > 90) this.crewPos.set(w.id, { x: w.x, y: w.y }); else { p.x += (w.x - p.x) * 0.16; p.y += (w.y - p.y) * 0.16; } }
  }
  spotPoint(id: string): Vec2 | null { const sp = SPOTS.find((x) => x.id === id); if (!sp) return null; const l = sp.kind === 'lift' ? 0 : sp.level, v = this.V[l]; return this.levelShown(l) ? { x: v.x + sp.x * v.s, y: v.y + sp.y * v.s } : null; }
  private spotNear(level: 0 | 1, x: number, y: number, r: number, big = false): SpotId | null {
    let best: SpotId | null = null, bd = Infinity;
    for (const p of SPOTS) { if (p.level !== level || p.kind === 'lift') continue; const d = Math.hypot(p.x - x, p.y - y) - (p.kind === 'heavy' || (big && p.kind === 'pad') ? 3 : 0); if (d < r && d < bd) { bd = d; best = p.id; } }
    return best;
  }

  // ---- pointer ---------------------------------------------------------------------------------

  pointer(e: SheetPointer): boolean {
    this.x = e.x; this.y = e.y; this.touch = e.touch; if (e.kind === 'down') this.lastInput = performance.now() / 1000; if (e.kind === 'down' || e.kind === 'up') this.rest = { x: e.x, y: e.y };
    // Back from the window the mouse lies where it was left. That is no question, so no card until it moves.
    if (e.kind === 'cancel' || e.kind === 'leave') this.away = true; else if (this.away) { this.away = false; this.rest = { x: e.x, y: e.y }; } const ui = this.game.ui;
    switch (e.kind) {
      case 'down': {
        if (this.menu) { this.menu = null; if (e.button === 0) return true; }
        this.tip = null; this.press = { ref: this.pick(e.x, e.y), x: e.x, y: e.y, t: this.now, button: e.button, held: false, shift: e.shift }; return true;
      }
      case 'move': {
        const p = this.press;
        if (this.drag) { this.drag.x = e.x; this.drag.y = e.y; this.retarget(); return true; }
        if (p && !p.held && p.button === 0 && Math.hypot(e.x - p.x, e.y - p.y) > SLOP) { this.startDrag(p); if (this.drag) { const d = this.drag as Drag; d.x = e.x; d.y = e.y; this.retarget(); } return true; }
        this.hoverAtPointer(); return false;
      }
      case 'up': {
        const p = this.press; this.press = null;
        if (this.drag) { this.drop(); return true; }
        if (!p || p.held) return true;
        if (p.button === 2) { if (p.ref) this.obvious(p.ref); return true; }
        if (p.button === 0) {
          this.select(p.ref, p.shift || e.shift); if (p.ref) cue('select');
          // A door has nothing to look at, only things to do. A mark for trouble below leads there.
          if (p.ref?.kind === 'door') this.menu = { ref: p.ref, x: e.x, y: e.y }; else if (p.ref?.kind === 'comp' && ui.layer !== 'comps') this.setLayer('comps');
        }
        return true;
      }
      case 'double': { const r = this.pick(e.x, e.y); if (r?.kind === 'lift') { this.obvious(r); return true; } if (r) { this.select(r); ui.selection = [r]; this.game.ui.hover = r; cue('open'); this.onOpen(r); } return true; }
      case 'wheel': {
        const ch = this.overChart(e.x, e.y); if (!ch && this.game.ui.layer !== 'sea') return false;
        const k = Math.exp(clamp(e.delta, -240, 240) * 0.0016), next = clamp(this.sea.halfTo * k, 900, 36000); this.sea.halfTo = next; this.sea.mine = true; return true;
      }
      case 'context': return true;
      case 'cancel': this.cancelDrag(); this.press = null; this.menu = this.tip = null; ui.hover = null; this.hoverRef = null; this.x = this.y = -1; return true;
      case 'leave': if (!this.drag) { this.x = this.y = -1; ui.hover = null; this.hoverRef = null; this.tip = null; } return false;
    }
  }
  /** Double click on an airframe opens its card in full. The panels listen. */
  onOpen: (r: Ref) => void = () => {};

  private hoverAtPointer(): void { const r = this.pick(this.x, this.y); if (!sameRef(r, this.hoverRef)) { this.hoverRef = r; this.hoverAt = this.now; this.tip = null; if (!r || !sameRef(this.game.ui.hover, r)) this.game.ui.hover = null; } }

  /** Right click: the one obvious thing. If nothing is obvious, the menu. */
  obvious(r: Ref): void {
    const a = mainAction(this.s, r); if (!a) { this.select(r); if (actionsFor(this.s, r).length) this.menu = { ref: r, x: this.x, y: this.y }; return; }
    if (a.off) this.refuse({ code: 'off', text: a.off, refs: [] }, r); else this.orders(a.orders, r);
  }

  /** Panels start drags too: a row in the landing stack is the same airframe. */
  dragFrom(kind: 'drone' | 'team' | 'mount', id: number | string, x: number, y: number): void {
    const n = Number(id); this.press = null; if (kind === 'team') this.setLayer('comps'); this.x = x; this.y = y;
    this.drag = { kind, ids: kind === 'mount' ? [] : [n], mount: kind === 'mount' ? String(id) : null, x, y, x0: x, y0: y, gx: 0, gy: 0, since: this.now, target: null, preview: null, chip: null, via: null }; if (kind !== 'mount') this.select({ kind, id: n }); this.legal.clear(); this.legalRev = -1; cue('lift');
  }
  private startDrag(p: { ref: Ref | null; x: number; y: number }): void {
    const base = { x: p.x, y: p.y, x0: p.x, y0: p.y, since: this.now, target: null, preview: null, chip: null, via: null, mount: null }; this.game.ui.hover = null; this.tip = null;
    if (p.ref?.kind === 'drone') {
      const id = Number(p.ref.id), pl = this.placed.get(id)?.[0]; if (!this.selected(p.ref)) this.select(p.ref);
      const ids = this.game.ui.selection.filter((r) => r.kind === 'drone').map((r) => Number(r.id)); ids.sort((a, b) => Number(b === id) - Number(a === id));
      const onChart = !!this.overChart(p.x, p.y); this.drag = { ...base, kind: 'drone', ids, gx: pl && !onChart ? pl.x - p.x : 0, gy: pl && !onChart ? pl.y - p.y : 0 }; this.legal.clear(); this.legalRev = -1; cue('lift');
    } else if (p.ref?.kind === 'team') { this.select(p.ref); this.drag = { ...base, kind: 'team', ids: [Number(p.ref.id)], gx: 0, gy: 0 }; cue('lift'); }
    else if (this.game.ui.layer === 'sea' && this.chart && this.overChart(p.x, p.y) === this.chart) this.drag = { ...base, kind: 'pan', ids: [], gx: this.sea.cx, gy: this.sea.cy };
  }
  cancelDrag(): boolean { const d = this.drag; if (!d) return false; this.drag = null; this.slideBack(d); this.pinAt = null; return true; }
  private slideBack(d: Drag): void { if (d.kind !== 'drone' || this.game.settings.reducedMotion) return; for (const id of d.ids) { const p = this.placed.get(id)?.[0]; if (p) this.slides.set(id, { x: d.x + d.gx - p.x, y: d.y + d.gy - p.y, t: this.now }); } }

  // ---- what a drop would do --------------------------------------------------------------------

  private targetAt(x: number, y: number): DropTarget | null {
    for (const f of this.drops) { const t = f(x, y); if (t) return t; }
    const d = this.drag!, first = d.kind === 'drone' ? findDrone(this.s, d.ids[0]!) : null;
    const ch = this.overChart(x, y); if (ch) { const w = ch.toWorld(x, y), c = this.contactAt(ch, x, y, 20); return { kind: 'sea', x: w.x, y: w.y, contact: c?.id ?? null }; }
    if (d.kind === 'team') {
      const id = this.droneAt(x, y), k = this.deckAt(x, y), c = k && COMPS.find((m) => m.level === k.level && k.x >= m.x0 && k.x < m.x1 && k.y >= m.y0 && k.y < m.y1), st = c && this.s.comps.find((m) => m.id === c.id);
      // A fire under a parked airframe is what the team is wanted for, not the airframe.
      if (id !== null && !(st && (st.fire > 0.01 || st.breach > 0))) return { kind: 'drone', id }; return c ? { kind: 'comp', id: c.id } : null;
    }
    if (d.kind !== 'drone' || !first) return null;
    for (const z of ZONES) { const v = this.V[z.level], zx = v.x + z.x * v.s, zy = v.y + z.y * v.s + z.dy; if (this.levelShown(z.level) && Math.abs(x - zx) < 44 && Math.abs(y - zy) < 10) return { kind: 'zone', id: z.id, spots: z.spots }; }
    const k = this.deckAt(x, y, 24); if (!k || k.level === 2) return null; const lv = k.level as 0 | 1;
    if (airborne(first) && lv === 0) { const rx = k.x - STRIP.from.x, ry = k.y - STRIP.from.y, al = rx * STRIP_U.x + ry * STRIP_U.y, off = rx * STRIP_N.x + ry * STRIP_N.y; if (al > -10 && al < STRIP_LEN && Math.abs(off) < STRIP.width / 2) return { kind: 'strip' }; }
    for (const id of Object.keys(LIFTS) as LiftId[]) { const g = LIFTS[id]; if (Math.abs(k.x - g.x) < g.l / 2 && Math.abs(k.y - g.y) < g.w / 2) return { kind: 'lift', lift: id }; }
    // Anywhere along a catapult counts as that catapult, except the pad for something that needs one.
    if (lv === 0) { if (frameOf(first).vertical && Math.hypot(k.x - 58, k.y - 5) < 11) return { kind: 'spot', spot: 'PAD' }; for (const id of ['C1', 'C2'] as const) { const g = CATS[id]; if (k.x > g.from.x - 6 && k.x < g.to.x + 4 && Math.abs(k.y - g.from.y) < 6) return { kind: 'spot', spot: id }; } }
    const sp = this.spotNear(lv, k.x, k.y, 11, frameOf(first).big); return sp ? { kind: 'spot', spot: sp } : null;
  }
  /** Where a lift drop ends up: the nearest free spot on the other deck, by that lift. */
  private throughLift(d: Drone, lift: LiftId): SpotId | null { const g = LIFTS[lift], other = d.level === 0 ? 1 : 0; return freeSpots(this.s, { ...d, pose: { ...d.pose, x: g.x, y: g.y } }, other)[0] ?? null; }

  private tooSmall(d: Drone, lift: LiftId): string | null { if (!frameOf(d).big || LIFTS[lift].big) return null; const other = (Object.keys(LIFTS) as LiftId[]).find((x) => LIFTS[x].big); return `${LIFTS[lift].name} is too small for ${d.tail}${other ? `. Use ${LIFTS[other].name.toLowerCase()}` : ''}`; }

  /** Why letting go here does nothing. Silent close to where it was picked up, so putting it back is no error. */
  private nowhere(d: Drag): Chip | null {
    const a = findDrone(this.s, d.ids[0]!); if (!a || Math.hypot(d.x - d.x0, d.y - d.y0) < 40) return null; const no = (text: string): Chip => ({ text, tone: 'no', refs: [] }), k = this.deckAt(d.x, d.y, 24); if (!k) return null;
    if (airborne(a)) return k.level === 0 ? no(`${a.tail} is in the air. Drop it on the strip to land it`) : null; if (k.level === 2) return no('No room for aircraft down there'); const shape = k.level === 0 ? DECK.outline : null;
    if (shape && !inside(shape, k.x, k.y)) return no(`That is over the side. ${a.tail} can only be pushed overboard from its card`);
    if (k.level === 0) { if (k.x > ISLAND.x0 && k.x < ISLAND.x1 && k.y > ISLAND.y0 - 1) return no('That is the bridge'); const rx = k.x - STRIP.from.x, ry = k.y - STRIP.from.y, off = rx * STRIP_N.x + ry * STRIP_N.y, al = rx * STRIP_U.x + ry * STRIP_U.y; if (Math.abs(off) < STRIP.width / 2 && al > 0 && al < STRIP_LEN) return no('The strip has to stay clear. Nothing parks there'); }
    return no('No parking spot here');
  }
  private retarget(): void {
    const d = this.drag!; if (d.kind === 'pan') { if (this.chart) { this.sea.mine = true; this.sea.cx = d.gx - (d.x - d.x0) / this.chart.scale; this.sea.cy = d.gy - (d.y - d.y0) / this.chart.scale; } return; }
    const x = d.x + d.gx, y = d.y + d.gy, t = this.targetAt(d.x, d.y) ?? (d.gx || d.gy ? this.targetAt(x, y) : null), was = JSON.stringify(d.target);
    // Passing slowly over a lift pins it for the trip.
    const over = t?.kind === 'lift' ? t.lift : null; if (over) { if (this.pinAt?.lift !== over) this.pinAt = { lift: over, t: this.now }; } else this.pinAt = null;
    d.target = t; if (!t && d.kind === 'drone') d.chip = this.nowhere(d); if (JSON.stringify(t) !== was) { this.asked = 0; this.assess(); if (t && t.kind !== 'sea') cue('snap'); } else if (t?.kind === 'sea') this.assess();
  }
  private assess(): void {
    const d = this.drag; if (!d) return; d.preview = null; d.chip = null; d.crew = null; this.asked = this.now; const t = d.target; if (!t) { if (d.kind === 'drone') d.chip = this.nowhere(d); return; }
    if (d.kind === 'team') { d.chip = this.teamChip(d.ids[0]!, t); return; }
    if (d.kind === 'mount') { d.chip = t.kind === 'sea' && t.contact !== null ? { text: `Aim at ${nameOf(this.s, { kind: 'contact', id: t.contact })}`, tone: 'ok', refs: [] } : null; return; }
    const a = findDrone(this.s, d.ids[0]!); if (!a) return;
    if (d.ids.length > 1) { const n = d.ids.length; d.chip = t.kind === 'zone' ? { text: `${n} airframes to ${ZONES.find((z) => z.id === t.id)!.name.toLowerCase()}`, tone: 'ok', refs: [] } : t.kind === 'spot' ? { text: `${n} airframes, from ${t.spot} on`, tone: 'ok', refs: [] } : t.kind === 'sea' || t.kind === 'tasking' ? { text: `Send ${n} airframes`, tone: 'ok', refs: [] } : null; return; }
    d.chip = this.droneChip(a, t, d);
  }
  private droneChip(a: Drone, t: DropTarget, d: Drag): Chip | null {
    const s = this.s, up = airborne(a);
    if (t.kind === 'sea') { const m = missionFor(s, a, t); if (typeof m === 'string') return { text: m, tone: 'no', refs: [] }; const k = t.contact === null ? null : s.contacts.find((c) => c.id === t.contact) ?? null, job = k && taskingOf(s, k); return { text: [k ? `${missionText(s, m)}, ${contactIs(s, k)}` : missionText(s, m), k ? thereIn(s, a, k, job).replace(/^./, (x) => x.toUpperCase()) : up ? '' : 'By catapult', job ? `For "${job.title}"` : ''].filter(Boolean).join('. '), tone: 'ok', refs: [] }; }
    if (t.kind === 'tasking') { const k = s.taskings.find((x) => x.id === t.id), m = k ? q.missionForTasking(s, a, k) : null; if (m && 'text' in m) return { text: m.text, tone: 'no', refs: m.refs }; return { text: `${a.tail} for "${k?.title ?? 'tasking'}"${up ? '' : ', stops ready on a catapult'}`, tone: 'ok', refs: [] }; }
    if (t.kind === 'stack') return up ? { text: t.index === 0 ? 'Next to land' : `Number ${t.index + 1} to land`, tone: 'ok', refs: [] } : null;
    if (t.kind === 'strip') { if (!up) return null; const k = q.landCheck(s, a.id), f = k.blocked[0] ?? k.factors[0]; return { text: k.blocked[0] ? k.blocked[0].text : `Land now ${Math.round(k.odds.good * 100)}%${f && k.odds.good < 0.95 ? ', ' + short(f) : ''}`, tone: k.blocked[0] ? 'no' : k.odds.good < 0.9 ? 'risk' : 'ok', refs: f?.refs ?? [] }; }
    if (t.kind === 'lift' && !up && this.tooSmall(a, t.lift)) return { text: this.tooSmall(a, t.lift)!, tone: 'no', refs: [] };
    let spot: SpotId | null = t.kind === 'spot' ? t.spot : t.kind === 'zone' ? t.spots.find((x) => freeSpots(s, a, spotDef(x).level).includes(x)) ?? null : t.kind === 'lift' ? this.throughLift(a, t.lift) : null;
    if (!spot) return { text: t.kind === 'zone' ? 'No free spot there' : t.kind === 'lift' ? 'Nothing free on the other deck' : 'Not here', tone: 'no', refs: [] };
    if (up) return { text: `Park on ${spot} after landing`, tone: 'ok', refs: [] };
    if (a.place.kind === 'spot' && a.place.spot === spot) return null;
    const via = t.kind === 'lift' ? t.lift : d.via, p = q.previewMove(s, a.id, spot, via ?? undefined); d.preview = p;
    if (!p.ok) return { text: p.why?.text ?? 'No way through', tone: 'no', refs: p.why?.refs.length ? p.why.refs : p.blockers };
    const lead = `${p.via ? `${LIFTS[p.via].name}, ` : ''}${mmss(p.seconds)}`;
    if (p.why) return { text: `${p.why.text}. Then ${lead}`, tone: 'wait', refs: p.why.refs.length ? p.why.refs : p.blockers };
    const cat = spot === 'C1' || spot === 'C2' || spot === 'PAD' ? spot : null;
    if (cat) { const k = q.launchCheck(s, a.id, cat), f = k.blocked[0] ?? k.factors[0]; if (f && (k.blocked.length || k.odds.good < 0.95)) return { text: `${lead}. ${k.blocked.length ? k.blocked[0]!.text : `Launch ${Math.round(k.odds.good * 100)}%, ${short(f)}`}`, tone: 'risk', refs: f.refs }; }
    return { text: lead + (p.foulsStrip ? ', crosses the strip' : ''), tone: p.foulsStrip && s.deck.stack.length ? 'risk' : 'ok', refs: [] };
  }
  private teamChip(id: number, t: DropTarget): Chip | null {
    const task = this.teamTask(id, t), team = this.s.teams.find((x) => x.id === id); if (!task || !team) return null; const p = q.teamPreview(this.s, id, task); this.drag!.crew = p; if (!p.ok) return { text: p.why?.text ?? 'Not possible', tone: 'no', refs: p.why?.refs ?? [] };
    const name = t.kind === 'comp' ? roomName(t.id) : t.kind === 'drone' ? findDrone(this.s, t.id)?.tail ?? '' : t.kind === 'mount' ? nameOf(this.s, { kind: 'mount', id: t.id }) : '';
    const verb: Record<string, string> = { firefight: 'Fight the fire in', patch: 'Patch the hole in', fix: 'Repair', treat: 'Help the hurt in', man: 'Man', service: 'Work on', clear: 'Clear away', reload: 'Reload', handle: 'Handle aircraft on', rest: 'Rest in', standby: 'Stand by in' };
    return { text: `${verb[task.kind] ?? 'Go to'} ${name}, ${p.seconds > 0.5 ? `there in ${mmss(p.seconds)}` : 'here already'}. ${p.warn[0]?.text ?? p.effect}`, tone: p.warn.length ? 'risk' : 'ok', refs: p.warn[0]?.refs ?? [] };
  }
  teamTask(id: number, t: DropTarget): import('../../sim/index.ts').CrewTask | null {
    const team = this.s.teams.find((x) => x.id === id); if (!team) return null;
    if (t.kind === 'drone') { const d = findDrone(this.s, t.id); return d?.place.kind === 'wreck' ? { kind: 'clear', drone: t.id } : { kind: 'service', drone: t.id }; }
    if (t.kind === 'mount') return { kind: 'reload', mount: t.id };
    if (t.kind !== 'comp') return null; const c = this.s.comps.find((x) => x.id === t.id), hurt = this.s.teams.some((x) => x.comp === t.id && x.members.some((m) => m.state === 'hurt'));
    if (team.kind === 'medical' && hurt) return { kind: 'treat', comp: t.id };
    if (c && c.fire > 0.01 && !(c.breach > 0 && team.kind === 'repair' && this.s.teams.some((x) => x !== team && x.task.kind === 'firefight' && x.task.comp === t.id))) return { kind: 'firefight', comp: t.id }; if (c && c.breach > 0) return { kind: 'patch', comp: t.id }; if (c && c.health < 0.98) return { kind: 'fix', comp: t.id };
    if (team.kind === 'deck' && (t.id.startsWith('FD') || t.id.startsWith('HG'))) return { kind: 'handle', level: t.id.startsWith('FD') ? 0 : 1 }; if (t.id === 'QTR') return { kind: 'rest' };
    return { kind: 'man', comp: t.id };
  }

  private drop(): void {
    const d = this.drag!; this.drag = null; this.pinAt = null; const t = d.target; if (d.kind === 'pan') return;
    if (!t) { this.slideBack(d); if (d.kind === 'drone') { if (d.chip) this.refuse({ code: 'nowhere', text: d.chip.text, refs: [] }, { kind: 'drone', id: d.ids[0]! }); else cue('tap'); } return; }
    if (d.kind === 'team') { const task = this.teamTask(d.ids[0]!, t); if (task) this.order({ type: 'team', team: d.ids[0]!, task }, { kind: 'team', id: d.ids[0]! }); return; }
    if (d.kind === 'mount') { if (t.kind === 'sea' && t.contact !== null) { const m = this.s.mounts.find((x) => x.id === d.mount)!; this.order({ type: 'target', mount: m.id, contact: t.contact, on: true }, { kind: 'mount', id: m.id }); } return; }
    let ok = true; const taken = new Set<SpotId>();
    for (const id of d.ids) { const a = findDrone(this.s, id); if (!a) continue; const list = this.droneOrders(a, t, d, taken); if (typeof list === 'string') { if (list) this.refuse({ code: 'no', text: list, refs: [] }, { kind: 'drone', id }); ok = false; } else if (!this.orders(list, { kind: 'drone', id })) ok = false; }
    if (!ok) { this.slideBack(d); cue('tap'); } else cue('drop');
  }
  private droneOrders(a: Drone, t: DropTarget, d: Drag, taken: Set<SpotId>): Order[] | string {
    const s = this.s, up = airborne(a), id = a.id;
    if (t.kind === 'tasking') return [{ type: 'sortie', drone: id, tasking: t.id }];
    if (t.kind === 'sea') { const m = missionFor(s, a, t); if (typeof m === 'string') return m; const go: Order = { type: 'mission', drone: id, mission: m }; const at = a.place.kind === 'spot' ? a.place.spot : ''; return up || at === 'C1' || at === 'C2' || at === 'PAD' ? [go] : [go, { type: 'launch', drone: id }]; }
    if (t.kind === 'stack') return up ? [{ type: 'stack', drone: id, index: t.index }] : '';
    if (t.kind === 'strip') return [{ type: 'land', drone: id }];
    const free = (l: 0 | 1): SpotId[] => freeSpots(s, a, l).filter((x) => !taken.has(x)); let spot: SpotId | null = null;
    if (t.kind === 'spot') { spot = taken.has(t.spot) ? free(spotDef(t.spot).level)[0] ?? null : t.spot; }
    else if (t.kind === 'zone') spot = t.spots.find((x) => !taken.has(x) && free(spotDef(x).level).includes(x)) ?? null;
    else if (t.kind === 'lift') { const no = up ? null : this.tooSmall(a, t.lift); if (no) return no; spot = this.throughLift(a, t.lift); }
    if (!spot) return t.kind === 'lift' ? 'Nothing is free on the other deck' : 'No free spot there'; taken.add(spot);
    if (up) return [{ type: 'recoverTo', drone: id, to: spot }];
    if (a.place.kind === 'spot' && a.place.spot === spot) return '';
    const via = t.kind === 'lift' ? t.lift : d.via; return [{ type: 'move', drone: id, to: spot, ...(via ? { via } : {}) }];
  }

  // ---- every frame -----------------------------------------------------------------------------

  tick(now: number): void {
    this.now = now; const g = this.game, ui = g.ui, s = this.s; this.placeTeams();
    ui.selection = ui.selection.filter((r) => this.alive(r)); if (ui.hover && !this.alive(ui.hover)) ui.hover = null;
    const p = this.press;
    if (p && !p.held && !this.drag && now - p.t > (this.touch ? HOLD_TOUCH : HOLD) && (p.button === 2 || this.touch) && p.ref) { p.held = true; this.select(p.ref); this.menu = { ref: p.ref, x: p.x, y: p.y }; cue('open'); }
    if (!this.drag && !p && this.x >= 0 && !this.touch) {
      this.hoverAtPointer(); if (this.hoverRef && now - this.hoverAt > HOVER) ui.hover = this.hoverRef; if (this.hoverRef && now - this.hoverAt > TIP && !this.menu && Math.hypot(this.x - this.rest.x, this.y - this.rest.y) > 10) this.tip = { ref: this.hoverRef, x: this.x, y: this.y };
    }
    const d = this.drag;
    if (d) {
      if (d.kind === 'drone') {
        for (const id of d.ids) if (!findDrone(s, id) || findDrone(s, id)!.place.kind === 'gone') { this.cancelDrag(); return; }
        if (this.pinAt && now - this.pinAt.t > PIN && d.via !== this.pinAt.lift) { d.via = this.pinAt.lift; cue('snap'); }
        if (now - this.asked > 0.25) this.assess(); this.legalStep(d);
      } else if (d.kind === 'team' && now - this.asked > 0.25) this.assess();
    }
    // Orders given while paused start one after another when time runs again, so each can be seen to take.
    if (this.wasPaused && !g.paused) { let i = 0; for (const id of this.queued.keys()) this.queued.set(id, now + 0.08 * ++i); }
    this.wasPaused = g.paused; if (!g.paused) for (const [id, t] of this.queued) if (now > t) this.queued.delete(id);
    this.sea.half += (this.sea.halfTo - this.sea.half) * 0.18;
    this.cursor = d ? (d.kind === 'pan' ? 'grabbing' : 'grabbing') : ui.hover && ['drone', 'team'].includes(ui.hover.kind) ? 'grab' : ui.hover && actionsFor(s, ui.hover).length ? 'pointer' : 'default';
  }
  private alive(r: Ref): boolean {
    const s = this.s; switch (r.kind) { case 'drone': { const d = findDrone(s, Number(r.id)); return !!d && d.place.kind !== 'gone'; } case 'contact': return s.contacts.some((c) => c.id === r.id); case 'team': return s.teams.some((t) => t.id === r.id); case 'rule': return s.rules.some((t) => t.id === r.id); case 'tasking': return s.taskings.some((t) => t.id === r.id); default: return true; }
  }
  /** Ask which spots would be refused, a few per frame. */
  private legalStep(d: Drag): void {
    const s = this.s, a = findDrone(s, d.ids[0]!); if (!a || airborne(a)) { return; }
    if (this.legalRev !== s.deck.rev) { this.legalRev = s.deck.rev; this.legalAt = 0; }
    for (let n = 0; n < 3 && this.legalAt < SPOTS.length; n++, this.legalAt++) { const sp = SPOTS[this.legalAt]!; if (sp.kind !== 'lift') this.legal.set(sp.id, q.previewMove(s, a.id, sp.id).ok); }
  }

  // ---- keys ------------------------------------------------------------------------------------

  key(e: KeyboardEvent): boolean {
    const g = this.game, k = e.key, lower = k.length === 1 ? k.toLowerCase() : k, drones = g.ui.selection.filter((r) => r.kind === 'drone');
    if ((e.ctrlKey || e.metaKey) && lower === 'z') { if (g.undo()) { cue('undo'); this.queued.clear(); } return true; }
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const each = (id: string): boolean => { if (!drones.length) return false; for (const r of drones) this.run(r, id); return true; };
    switch (lower) {
      case ' ': g.paused = !g.paused; cue('clock'); return true;
      case ',': case '<': g.speed = g.speed === 4 ? 2 : 1; g.paused = false; cue('clock'); return true;
      case '.': case '>': g.speed = g.speed === 1 ? 2 : 4; g.paused = false; cue('clock'); return true;
      case '1': this.setLayer('deck'); return true; case '2': this.setLayer('hangar'); return true; case '3': this.setLayer('comps'); return true; case '4': this.setLayer('sea'); return true;
      case 'l': if (!drones.length) return false; for (const r of drones) { const xs = actionsFor(this.s, r), a = xs.find((x) => x.id === 'launch') ?? xs.find((x) => x.id === 'pad' || x.id === 'stageC1'); if (a) this.run(r, a.id); } return true;
      case 'r': return each('recall'); case 'c': return each('land');
      case 'a': return this.steer(-5, 0); case 'd': return this.steer(5, 0); case 'w': return this.steer(0, 2); case 's': return this.steer(0, -2);
      case 'k': this.lamps(); return true; case 'f': this.goToCrisis(); return true; case 'b': this.openRule(null); return true;
      case 'Backspace': case 'Delete': for (const r of drones) { const a = actionsFor(this.s, r).find((x) => x.key === 'Backspace'); if (a) this.run(r, a.id); } return true;
      case 'Escape':
        if (this.cancelDrag()) { cue('tap'); return true; } if (this.menu) { this.menu = null; return true; }
        if (g.ui.selection.length) { this.select(null); return true; } if (g.ui.layer !== 'deck') { this.setLayer('deck'); return true; } this.openMenu(); return true;
    }
    return false;
  }
  /** Landing lights on and off. By day there is nothing to switch. */
  lamps(): void { if (q.nightNow(this.s) > 0.3) this.order({ type: 'lights', to: this.s.ship.lights === 'dark' ? 'landing' : 'dark' }, { kind: 'ship', id: 0 }); }
  steer(deg: number, knots: number): boolean {
    const sh = this.s.ship, r = Math.PI / 180, h = Math.round(sh.orderedHeading / r / 5) * 5 * r + deg * r, v = clamp(Math.round(kn(sh.orderedSpeed)) + knots, 0, 30) * 0.514444;
    return this.order(deg ? { type: 'helm', heading: ((h % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) } : { type: 'helm', speed: v }, { kind: 'ship', id: 0 }).ok;
  }
  /** The top crisis card tells us where to look. */
  crisis: () => Ref | null = () => null;
  goToCrisis(): void { const r = this.crisis(); if (!r) return; this.focus(r); }
  focus(r: Ref): void {
    if (r.kind === 'comp' || r.kind === 'door' || r.kind === 'team' || r.kind === 'magazine') this.setLayer('comps'); else if (r.kind === 'contact') this.setLayer('sea');
    else if (r.kind === 'drone') { const d = findDrone(this.s, Number(r.id)); if (d && onBoard(d) && this.game.ui.layer !== 'deck' && this.game.ui.layer !== 'hangar') this.setLayer(d.level ? 'hangar' : 'deck'); }
    if (r.kind === 'magazine') this.select({ kind: 'comp', id: r.id === 'magFwd' ? 'MGF' : 'MGA' }); else this.select(r);
  }
}

const short = (r: Reason): string => r.text.charAt(0).toLowerCase() + r.text.slice(1);

function inside(poly: readonly (readonly [number, number])[], x: number, y: number): boolean { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i]!, [xj, yj] = poly[j]!; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; }
/** What a drone does when dropped on a point of sea: its own job, or the one the contact there calls for. */
export function missionFor(s: SimState, d: Drone, t: { x: number; y: number; contact: number | null }): Mission | string {
  const c = t.contact === null ? null : s.contacts.find((k) => k.id === t.contact) ?? null, hostile = c && (c.playerId ?? c.guess) === 'hostile', x = t.x, y = t.y;
  if (c) {
    if (c.domain === 'air' || c.domain === 'missile') { if (d.type === 'interceptor' || d.type === 'swarm') return { kind: 'intercept', contact: c.id }; }
    else if ((d.type === 'strike' || d.type === 'swarm' || (d.type === 'subhunter' && c.domain === 'sub')) && hostile) return { kind: 'attack', contact: c.id };
    if (d.type === 'lifter') return { kind: 'rescue', contact: c.id };
    // Go and look at it, and stay with it if it moves.
    if (d.type === 'scout' || d.type === 'interceptor' || d.type === 'swarm') return { kind: 'intercept', contact: c.id };
    return { kind: 'patrol', x: c.x, y: c.y, r: 800 };
  }
  switch (d.type) { case 'scout': return { kind: 'scout', x, y, r: 2000 }; case 'relay': return { kind: 'relay', x, y }; case 'jammer': return { kind: 'jam', x, y }; case 'subhunter': return { kind: 'listen', x, y, r: 2600 }; case 'swarm': return d.loadout === 'eyes' ? { kind: 'scout', x, y, r: 3500 } : { kind: 'patrol', x, y, r: 1200 }; default: return { kind: 'patrol', x, y, r: 1500 }; }
}
export function missionText(s: SimState, m: Mission): string {
  const far = (x: number, y: number): string => `${(Math.hypot(x - s.ship.x, y - s.ship.y) / 1000).toFixed(1)} km`, name = (id: number): string => s.contacts.find((c) => c.id === id)?.label ?? 'contact';
  switch (m.kind) {
    case 'scout': return `Search ${far(m.x, m.y)} out`; case 'patrol': return `Patrol ${far(m.x, m.y)} out`; case 'relay': return `Hold as relay ${far(m.x, m.y)} out`; case 'jam': return `Jam from ${far(m.x, m.y)} out`; case 'listen': return `Listen ${far(m.x, m.y)} out`;
    case 'intercept': { const c = s.contacts.find((k) => k.id === m.contact); return `${c && (c.playerId ?? c.guess) === 'hostile' ? 'Intercept' : 'Look at'} ${name(m.contact)}`; } case 'attack': return `Attack ${name(m.contact)}`; case 'rescue': return `Go to ${name(m.contact)}`; case 'escort': return 'Escort'; case 'deliver': return 'Deliver cargo';
  }
}
export const worldAt = (s: SimState, sx: number, sy: number): Vec2 => shipToWorld(sx, sy, s.ship.x, s.ship.y, s.ship.heading);
export { onStrip };
