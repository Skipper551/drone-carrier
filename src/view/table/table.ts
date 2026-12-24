import * as THREE from 'three';
import type { Game } from '../../game/game.ts';
import type { Level } from '../../sim/index.ts';
import type { Frame, SheetPointer, TableView } from '../contracts.ts';
import { HoloBatch } from './batch.ts';
import { lerp, type Ctx } from './ctx.ts';
import { cats, hazards, lifts, spots, strip, stripWord, WindDashes, zones } from './draw/deck.ts';
import { bots, drones, placeDrones, routes, wire } from './draw/drones.ts';
import { flightDeck, glass, hangarDeck, lowerDeck, shafts } from './draw/ship.ts';
import { fontsReady, GlyphAtlas } from './font.ts';
import { Panels } from '../ui/panels.ts';
import { hand } from './draw/drag.ts';
import { comps, fires } from './draw/comps.ts';
import { sea } from './draw/sea.ts';
import { Interact } from './interact.ts';
import { computeLayout, levelViews, type Layout, type LevelView } from './layout.ts';

const SLIDE = 0.25;
const ease = (t: number): number => t * t * (3 - 2 * t);

/** The command table: static plan underneath, live plan on top, panels in the DOM above both. */
export class Table implements TableView {
  readonly object = new THREE.Group();
  readonly dom = document.createElement('div');
  readonly act: Interact;
  readonly panels: Panels;
  layout: Layout;
  /** Sheet pixels per layout pixel: the interface scale setting. */
  k = 1;
  private atlas: GlyphAtlas; private back: HoloBatch; private live: HoloBatch;
  private V: Record<Level, LevelView>; private from: Record<Level, LevelView>; private slideT = 1; private layer; private backKey = '';
  private W = 1; private H = 1; private wind = new WindDashes();

  constructor(readonly game: Game) {
    this.act = new Interact(game); this.panels = new Panels(this.act); this.dom.append(this.panels.root); this.atlas = new GlyphAtlas(2048); this.back = new HoloBatch(this.atlas, 24000); this.live = new HoloBatch(this.atlas, 110000);
    this.back.mesh.renderOrder = 1; this.live.mesh.renderOrder = 2; this.live.mesh.position.z = 0.1; this.object.add(this.back.mesh, this.live.mesh);
    this.dom.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden';
    this.layout = computeLayout(1440, 900); this.layer = game.ui.layer; this.V = levelViews(this.layout, this.layer); this.from = this.V;
    void fontsReady().then(() => { this.atlas.reset(); });
  }
  get cursor(): string { return this.act.cursor; }

  resize(width: number, height: number): void {
    this.W = width; this.H = height; this.k = this.game.settings.uiScale; const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.layout = computeLayout(width / this.k, height / this.k); this.object.scale.setScalar(this.k); this.back.px = this.live.px = 1 / (dpr * this.k); this.atlas.setScale(dpr * this.k);
    this.V = levelViews(this.layout, this.layer); this.from = this.V; this.slideT = 1; this.backKey = '';
    this.act.layout = this.layout; this.act.V = this.V; this.panels.root.style.transform = this.k === 1 ? '' : `scale(${this.k})`; this.panels.resize(this.layout);
  }

  private slide(dt: number): void {
    const ui = this.game.ui; if (ui.layer !== this.layer) { this.from = this.mixed(); this.layer = ui.layer; this.slideT = this.game.settings.reducedMotion ? 1 : 0; }
    if (this.slideT < 1) this.slideT = Math.min(1, this.slideT + dt / SLIDE); this.V = this.mixed();
  }
  private mixed(): Record<Level, LevelView> {
    const to = levelViews(this.layout, this.layer); if (this.slideT >= 1) return to; const t = ease(this.slideT), f = this.from;
    const m = (l: Level): LevelView => ({ x: lerp(f[l].x, to[l].x, t), y: lerp(f[l].y, to[l].y, t), s: lerp(f[l].s, to[l].s, t), lum: lerp(f[l].lum, to[l].lum, t), a: lerp(f[l].a, to[l].a, t) }); return { 0: m(0), 1: m(1), 2: m(2) };
  }

  update(f: Frame): void {
    if (this.game.settings.uiScale !== this.k) this.resize(this.W, this.H);
    const g = this.game, s = g.state; this.slide(f.dt); const act = this.act; act.layout = this.layout; act.V = this.V;
    const c: Ctx = { b: this.live, game: g, s, L: this.layout, V: this.V, now: f.now, dt: f.dt, alpha: g.paused ? 1 : f.alpha, act };
    placeDrones(c, act.placed); act.tick(f.now); this.panels.update(f.now, f.dt, this.V);
    this.drawBack(c); const b = this.live; b.begin(); this.drawLive(c); b.end(); this.atlas.flush();
  }
  private drawBack(c: Ctx): void {
    const L = this.layout, key = `${L.W}x${L.H}/${this.layer}/${this.slideT}/${this.atlas.version}/${this.back.px}`; if (key === this.backKey) return; this.backKey = key;
    const b = this.back, V = this.V; b.begin(); glass(b, L);
    if (V[2].a > 0.02) { b.alpha = V[2].a; lowerDeck(b, V[2]); b.alpha = 1; }
    b.lum = V[1].lum; hangarDeck(b, V[1]); b.lum = V[0].lum; flightDeck(b, V[0]); b.lum = 1; shafts(b, V[0], V[1]); b.end();
    if (this.atlas.version !== Number(key.split('/')[3])) this.backKey = ''; void c;
  }
  private drawLive(c: Ctx): void {
    sea(c);
    // The chart lies over the static plan, so on that layer the small deck is drawn again on top of it.
    if (this.game.ui.layer === 'sea') { const b = this.live, V = this.V; b.lum = V[1].lum; hangarDeck(b, V[1]); b.lum = V[0].lum; flightDeck(b, V[0]); b.lum = 1; shafts(b, V[0], V[1]); }
    this.wind.draw(c); strip(c); cats(c); lifts(c); spots(c); zones(c); hazards(c); fires(c); routes(c); wire(c); bots(c); drones(c); stripWord(c); comps(c); hand(c);
  }

  pointer(e: SheetPointer, _f: Frame): boolean { return this.act.pointer(this.k === 1 ? e : { ...e, x: e.x / this.k, y: e.y / this.k }); }
  key(e: KeyboardEvent, _f: Frame): boolean { return this.act.key(e); }
}
