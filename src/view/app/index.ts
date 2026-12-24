import * as THREE from 'three';
import { Game, type ViewMode } from '../../game/game.ts';
import { loadSettings, saveSettings } from '../../game/settings.ts';
import { compDef, SCENARIOS, type Order, type SimState } from '../../sim/index.ts';
import type { ScenarioDef } from '../../sim/data/scenario.ts';
import { strikeShip, type StrikeKind } from '../../sim/systems/damage/api.ts';
import { Bridge } from '../bridge/index.ts';
import { LAYER_ISLAND, ROOM } from '../bridge/plan.ts';
import type { AudioView, Frame, SheetPointer, TableView } from '../contracts.ts';
import { Outside } from '../outside/index.ts';
import { createTableView } from '../table/index.ts';
import { aimNow } from './aim.ts';
import { clamp, ease, lerp, lerpAngle } from './frames.ts';
import { Follow, subjectKey, whereIs, type Subject } from './follow.ts';
import { readParams } from './params.ts';
import { CameraRig, Glide } from './rig.ts';
import { Sheet } from './sheet.ts';
import { createAudio } from '../audio/index.ts';
import { BACKDROP, Title } from '../ui/title.ts';
import { Autosave, saveWatch } from '../../game/save.ts';

/** Shown instead of a blank page when the browser cannot draw the game at all. */
function sorry(root: HTMLElement, why: string): void {
  root.replaceChildren(); const p = document.createElement('p'); p.style.cssText = 'max-width:34em;margin:20vh auto;padding:0 24px;font:16px/1.6 "B612",system-ui;color:#d5deda';
  p.textContent = `${why} Drone Carrier needs WebGL 2, which every current Chrome, Edge, Firefox and Safari has. If yours is up to date, check that hardware acceleration is switched on in its settings.`; root.append(p);
}

/**
 * The game shell: one canvas, two passes with one eye (the world outside, then the room), the
 * table's DOM panels glued to its glass, input, and the clock.
 */
export class App {
  readonly game = new Game(); readonly rig = new CameraRig(); readonly params = readParams();
  readonly renderer: THREE.WebGLRenderer; readonly stage = document.createElement('div'); readonly sheet: Sheet; readonly table: TableView; readonly outside: Outside; readonly bridge: Bridge; readonly audio: AudioView;
  private far = new THREE.PerspectiveCamera(56, 1.6, 2, 45000); private roomInShip = new THREE.Matrix4().makeTranslation(ROOM.at.x, ROOM.at.y, ROOM.at.z); private frame: Frame; private W = 1; private H = 1; private last = 0;
  private eDown = 0; private eFrame = 0; private frames = 0; private eRaised = false; private view: ViewMode; private exposure = 0.6; private noted = false; private frameMs = 16; private counts = { calls: 0, triangles: 0, outside: false }; private hint = document.createElement('div'); private touchLook: { id: number; x: number; y: number } | null = null; private seen = 0; private orbit = false;

  constructor(readonly root: HTMLElement) {
    const P = this.params, g = this.game; g.settings = loadSettings(); if (P.quality) g.settings.quality = P.quality; if (matchMedia('(prefers-reduced-motion: reduce)').matches) g.settings.reducedMotion = true; if (P.slow) g.maxCatchUp = 1;
    const low = g.settings.quality === 'low'; this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    const r = this.renderer; r.autoClear = false; r.info.autoReset = false; r.setClearColor(0x0a1114); r.toneMapping = THREE.AgXToneMapping; r.shadowMap.enabled = true;
    g.start(SCENARIOS[P.scenario] ?? SCENARIOS['firstWatch']!, P.seed); { const e = g.state.env; if (P.hour !== null) e.hour = P.hour; if (P.rain !== null) e.rain = e.rainTarget = P.rain; if (P.fog !== null) e.fog = e.fogTarget = P.fog; } g.speed = P.speed; g.paused = P.paused; if (P.layer) g.ui.layer = P.layer; if (P.skip) g.skip(P.skip);
    root.replaceChildren(this.stage); root.style.cssText = 'position:fixed;inset:0;display:block;overflow:hidden;background:#0a1114'; this.stage.style.cssText = 'position:absolute;inset:0;overflow:hidden';
    r.domElement.style.cssText = 'position:absolute;inset:0;touch-action:none;outline:none'; r.domElement.tabIndex = 0; this.stage.append(r.domElement);
    this.table = createTableView(g); this.sheet = new Sheet(this.stage); this.sheet.layer.append(this.table.dom); this.sheet.group.add(this.table.object);
    this.outside = new Outside(g, r.capabilities.maxTextureSize); this.bridge = new Bridge(g, this.sheet.group, this.outside); this.audio = createAudio(g); this.far.matrixAutoUpdate = false; this.far.matrixWorldAutoUpdate = false;
    this.frame = { game: g, dt: 0, now: 0, alpha: 0, lookUp: 0 }; this.view = 'table'; this.rig.reduced = g.settings.reducedMotion; if (P.look !== null) this.rig.pin = { yaw: (P.look * Math.PI) / 180, pitch: -0.13 };
    this.orbit = P.view === 'outside'; if (this.orbit) this.sheet.layer.style.display = 'none'; if (P.view === 'bridge' || P.view === 'window') { g.ui.view = P.view; this.view = P.view; this.rig.aim(aimNow(g, this.outside.now, 1)); this.rig.go(P.view, true); }
    this.hint.style.cssText = 'position:absolute;left:50%;bottom:18px;transform:translateX(-50%);font:12px "B612",system-ui;color:#d5deda;background:rgba(10,17,20,.62);padding:5px 12px;border-radius:2px;opacity:0;transition:opacity .5s;pointer-events:none;white-space:nowrap'; this.stage.append(this.hint);
    this.caption.style.cssText = 'position:absolute;left:50%;bottom:52px;transform:translateX(-50%);font:600 15px "B612",system-ui;color:#d5deda;text-shadow:0 1px 3px #0a1114,0 0 8px #0a1114;opacity:0;transition:opacity .4s;pointer-events:none;white-space:nowrap'; this.caption.dataset['caption'] = ''; if (this.touch) this.caption.style.bottom = 'calc(74px + env(safe-area-inset-bottom))'; this.stage.append(this.caption);
    if (this.orbit) this.far.layers.enable(LAYER_ISLAND);
    this.resize(); new ResizeObserver(() => this.resize()).observe(root); this.listen(); this.title = new Title(g, this.stage, (def, seed, state) => this.begin(def, seed, state)); g.home = () => this.home(); if (P.title) this.home(); else if (P.follow && !this.orbit) this.watch(); this.warm(); this.last = performance.now() / 1000; requestAnimationFrame(this.tick);
    void low;
  }

  private title: Title; private autosave = new Autosave(this.game);
  /** The start screen, with a ship of its own going about her work behind it. */
  private home(): void {
    const g = this.game; this.stayIn(); if (!this.title.open) saveWatch(g); g.start(BACKDROP, 3); g.paused = false; g.speed = 1; g.ui.view = this.view = 'table'; this.rig.go('table', true); this.orbit = true; this.sheet.layer.style.display = 'none'; this.far.layers.enable(LAYER_ISLAND); this.showPads(); this.title.show(true);
  }
  private begin(def: ScenarioDef, seed: number, state?: SimState): void {
    const g = this.game; this.stayIn(); this.title.show(false); this.orbit = false; this.sheet.layer.style.display = ''; this.sheet.layer.inert = false; this.far.layers.disable(LAYER_ISLAND); if (state) g.resume(def, state); else g.start(def, seed);
    // Whoever comes back finds the clock stopped and looks around first.
    g.paused = !!state; g.speed = 1; g.ui.view = this.view = 'table'; this.rig.go('table', true); this.renderer.domElement.focus({ preventScroll: true });
  }

  private resize(): void {
    const w = Math.max(2, this.root.clientWidth), h = Math.max(2, this.root.clientHeight); this.W = w; this.H = h; this.renderer.setPixelRatio(this.game.settings.quality === 'low' ? 1 : Math.min(2, window.devicePixelRatio || 1)); this.renderer.setSize(w, h); this.sheet.resize(w, h); this.table.resize(w, h);
  }
  /** Compile every shader and draw both worlds once, tiny, so the first look up does not stutter. */
  private warm(): void {
    const r = this.renderer; this.rig.update(0, this.W, this.H); this.outside.prepare(this.frame); this.outside.update(this.frame, this.far); this.bridge.update(this.frame); this.bridge.showRoom(true); this.eyes();
    r.setViewport(0, 0, 8, 8); this.far.layers.enable(LAYER_ISLAND); r.clear(); r.toneMapping = THREE.ACESFilmicToneMapping; r.render(this.outside.scene, this.far); r.toneMapping = THREE.AgXToneMapping; r.clearDepth(); r.render(this.bridge.scene, this.rig.camera); if (!this.orbit) this.far.layers.disable(LAYER_ISLAND); r.setViewport(0, 0, this.W, this.H);
  }
  private pv = new THREE.Matrix4();
  /** Outside eye = ship attitude x room place x head. The room itself never moves. */
  private eyes(): void {
    const c = this.rig.camera, f = this.far; this.bridge.frustum.setFromProjectionMatrix(this.pv.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse));
    if (this.orbit) { const t = this.params.look ?? (this.title.open && !this.game.settings.reducedMotion ? 190 + performance.now() / 1000 * 0.8 : 215), a = (t * Math.PI) / 180, d = Number(new URLSearchParams(location.search).get('dist') ?? 170), n = this.outside.now, hd = Math.PI / 2 - n.heading; f.position.set(Math.cos(hd - a) * d, 16 + d * 0.32, -Math.sin(hd - a) * d); f.up.set(0, 1, 0); f.lookAt(0, 14, 0); f.fov = 40; f.aspect = this.W / this.H; f.updateProjectionMatrix(); f.updateMatrix(); f.matrixWorld.copy(f.matrix); f.matrixWorldInverse.copy(f.matrixWorld).invert(); return; }
    f.fov = c.fov; f.aspect = c.aspect; f.matrixWorld.multiplyMatrices(this.outside.ship.matrixWorld, this.roomInShip).multiply(c.matrixWorld); this.away(); f.updateProjectionMatrix(); f.matrixWorldInverse.copy(f.matrixWorld).invert();
  }
  // ---------------------------------------------------------------- following

  /** The eye that leaves the window. `out` is how far it has left the head at the glass behind, 0..1. */
  readonly follow = new Follow(); private out = new Glide(0); private wish: Subject | 'now' | null = null; private late = false; /** The camera the room is drawn with: the head, or the travelling eye put into room axes. */ private cam = this.rig.camera; private roomCam = new THREE.PerspectiveCamera(); private indoors = true;
  private turned = new THREE.Matrix4(); private mm = new THREE.Matrix4(); private ea = new THREE.Euler(0, 0, 0, 'YXZ'); private head = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 60 };
  /** Where the head at the glass is, in the axes the follow camera uses: turning with the ship, not rolling with her. */
  private readHead(): void { const f = this.far, h = this.head; this.turned.makeRotationY(Math.PI / 2 - this.outside.now.heading); this.mm.copy(this.turned).invert().multiply(f.matrixWorld); this.ea.setFromRotationMatrix(this.mm, 'YXZ'); h.yaw = -this.ea.y; h.pitch = this.ea.x; h.roll = this.ea.z; const e = this.mm.elements; h.x = e[12]!; h.y = e[13]!; h.z = e[14]!; h.fov = f.fov; }
  private away(): void {
    const f = this.far, w = this.out.x, wasIn = this.indoors; this.cam = this.rig.camera; this.indoors = true;
    if (w > 0) {
      this.readHead(); const h = this.head, F = this.follow, P = F.pos, yaw = lerpAngle(h.yaw, F.yaw, w); this.ea.set(lerp(h.pitch, F.pitch, w), -yaw, h.roll * (1 - w), 'YXZ');
      // Height comes last on the way out and first on the way home: through the glass, not through the roof.
      this.mm.makeRotationFromEuler(this.ea).setPosition(lerp(h.x, P.x, w), lerp(h.y, P.y, w * w * w), lerp(h.z, P.z, w)); f.matrixWorld.multiplyMatrices(this.turned, this.mm); f.fov = lerp(h.fov, F.fov, w);
      const c = this.roomCam; c.matrixAutoUpdate = c.matrixWorldAutoUpdate = false; c.near = this.rig.camera.near; c.far = this.rig.camera.far; c.fov = f.fov; c.aspect = f.aspect; c.updateProjectionMatrix(); c.matrixWorld.multiplyMatrices(this.outside.ship.matrixWorld, this.roomInShip).invert().multiply(f.matrixWorld); c.matrixWorldInverse.copy(c.matrixWorld).invert(); this.cam = c;
      const e = c.matrixWorld.elements; this.indoors = e[14]! > -3.35 && Math.abs(e[12]!) < 6 && e[13]! < 2.6 && e[13]! > -1.2;
    }
    if (wasIn !== this.indoors) { if (this.indoors) f.layers.disable(LAYER_ISLAND); else f.layers.enable(LAYER_ISLAND); }
  }
  /** Go out and watch something: a drone the player picked, or whatever matters now. Asking again moves on to the next thing. */
  watch(what: Subject | 'now' = 'now'): void {
    const g = this.game; if (this.follow.active && this.out.goal === 1) { if (what === 'now') this.follow.next(g.state); else this.follow.start(this.follow.pose, what, g.state); return; }
    this.wish = what; this.late = false; if (g.ui.view !== 'window') this.setView('window');
  }
  /** Another watch begins: whatever was being followed is gone. */
  private stayIn(): void { this.wish = null; this.late = false; this.follow.stop(); this.out.set(0); this.indoors = true; this.cam = this.rig.camera; }
  /** Come back to the glass. */
  private comeIn(): void { this.wish = null; if (!this.follow.active) return; const P = this.follow.pos, far = Math.hypot(P.x - this.head.x, P.y - this.head.y, P.z - this.head.z); this.out.to(0, this.rig.reduced ? 0.12 : 0.95 + Math.min(0.55, far / 260)); this.showPads(); }
  private goOut(f: Frame): void {
    const s = this.game.state, F = this.follow; F.reduced = this.rig.reduced;
    if (this.wish && this.view === 'window' && this.rig.atWindow > 0.985) { this.readHead(); const h = this.head; F.start({ ...h }, this.wish === 'now' ? null : this.wish, s); this.wish = null; this.out.to(1, this.rig.reduced ? 0.12 : 1.5); this.showPads(); this.tellHint(); }
    if (F.active) { F.update(s, this.outside.now, this.game.paused ? 1 : f.alpha, f.dt); this.out.step(f.dt); if (this.out.goal === 0 && !this.out.moving) F.stop(); }
    // The head sets off for the table while the eye is still on its way in, so it is one movement.
    if (this.late && this.out.x < 0.5) { this.late = false; this.rig.go(this.view); }
    const on = F.active && this.out.goal === 1, text = on ? F.label : ''; if (text !== this.said) { this.said = text; this.caption.textContent = text; } const o = on ? '1' : '0'; if (this.caption.style.opacity !== o) this.caption.style.opacity = o;
  }
  private caption = document.createElement('div'); private said = '';
  /** The drone under this point of the screen, as seen by the outside camera. */
  private droneAt(x: number, y: number): Subject | null {
    const s = this.game.state, f = this.far, a = this.game.paused ? 1 : this.frame.alpha, v = this.spot, hd = this.turned.makeRotationY(Math.PI / 2 - this.outside.now.heading), k = this.H / (2 * Math.tan((f.fov * Math.PI) / 360)); let best: Subject | null = null, near = 1;
    for (const d of s.drones) { if (d.place.kind === 'gone' || (d.level === 1)) continue; const p = whereIs(d, this.outside.now, a); v.set(p[0], p[1], p[2]).applyMatrix4(hd); const far = v.distanceTo(this.eyeAt.setFromMatrixPosition(f.matrixWorld)); if (far > 3000) continue; v.applyMatrix4(f.matrixWorldInverse); if (v.z > -2) continue; v.applyMatrix4(f.projectionMatrix); const r = Math.max(this.touch ? 34 : 20, (5.5 * k) / far), q = Math.hypot((v.x * 0.5 + 0.5) * this.W - x, (0.5 - v.y * 0.5) * this.H - y) / r; if (q < near) { near = q; best = { kind: 'drone', id: d.id }; } }
    return best;
  }
  private spot = new THREE.Vector3(); private eyeAt = new THREE.Vector3();
  private glassInView(): boolean { return this.orbit || this.out.x > 0 || (this.rig.lookUp > 0.01 && this.rig.look.pitch * this.rig.lookUp - (Math.PI / 2) * (1 - this.rig.lookUp) > -1.05); }

  private tick = (): void => {
    requestAnimationFrame(this.tick); this.frames++; const now = performance.now() / 1000, dt = Math.min(now - this.last, 1); this.last = now; const g = this.game, f = this.frame, t0 = performance.now();
    g.update(dt); this.autosave.tick(now); g.alarm.update(g.state, g.paused ? 0 : Math.min(dt, 0.25)); this.showBell(); f.dt = Math.min(dt, 0.25); f.now = now; f.alpha = g.alpha;
    if (g.ui.view !== this.view) this.changeView(g.ui.view);
    this.outside.prepare(f); if (!this.rig.settled || this.view !== 'table') this.rig.aim(aimNow(g, this.outside.now, g.paused ? 1 : f.alpha, this.rig.eye), f.dt);
    this.knocks(); this.rig.update(f.dt, this.W, this.H); this.goOut(f); this.eyes(); f.lookUp = this.rig.lookUp; f.outdoors = this.indoors ? 0 : 1; const flat = this.rig.settled && this.out.x === 0; if (flat && !this.wasFlat) this.rehome(); this.wasFlat = flat;
    this.table.update(f); this.bridge.atGlass = this.rig.atWindow; this.bridge.update(f, this.rig.eye); this.bridge.showRoom(!flat && this.indoors); this.audio.update(f);
    const k = flat ? this.rig.kickPx() : { x: 0, y: 0 }, css = k.x || k.y ? `translate(${k.x.toFixed(2)}px,${k.y.toFixed(2)}px)` : ''; if (this.stage.style.transform !== css) this.stage.style.transform = css;
    if (this.indoors) this.sheet.place(this.cam, flat); const dom = this.indoors && !this.orbit ? '' : 'none'; if (this.sheet.layer.style.display !== dom) this.sheet.layer.style.display = dom; const cur = flat ? this.table.cursor : this.handy ? 'pointer' : 'default'; if (this.stage.style.cursor !== cur) this.stage.style.cursor = cur; this.draw(f); this.frameMs = lerp(this.frameMs, performance.now() - t0, 0.1);
  };
  private draw(f: Frame): void {
    const r = this.renderer, out = this.glassInView(); r.info.reset(); r.clear();
    // Tinted glass keeps the sky dimmer than the table. At the window the eye opens up.
    this.exposure = lerp(this.exposure, lerp(0.6, 0.74, this.rig.atWindow) * (1 + 1.6 * (1 - this.outside.atmos.day)), ease(f.dt, 0.3));
    if (out) { this.outside.update(f, this.far); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = this.orbit ? 0.7 * (1 + 1.6 * (1 - this.outside.atmos.day)) : this.exposure; r.render(this.outside.scene, this.far); r.toneMapping = THREE.AgXToneMapping; r.clearDepth(); }
    if (!this.orbit && this.indoors) { r.toneMappingExposure = 1; r.render(this.bridge.scene, this.cam); }
    this.counts.calls = r.info.render.calls; this.counts.triangles = r.info.render.triangles; this.counts.outside = out;
  }
  /** Blows through the structure: a catapult firing and a drone hitting the deck. */
  private knocks(): void {
    const ev = this.game.state.events; if (!this.seen) this.seen = ev.length ? ev[ev.length - 1]!.n : 0; if (this.seen > this.game.state.eventSeq) this.seen = this.game.state.eventSeq;
    for (const e of ev) { if (e.n <= this.seen) continue; this.seen = e.n; if (e.kind === 'catFire') this.rig.kick(1, -1, 0, 0); else if (e.kind === 'catEnd') this.rig.kick(0.7, 0.6, 0.5, 0); else if (e.kind === 'touch') this.rig.kick(0.55 * Math.min(2, e.mag), 0.3, -1, 0); else if (e.kind === 'crash') this.rig.kick(2, 0.5, -1, 0.4);
      // A hit is felt more the nearer it is, a magazine throws everybody off their feet.
      else if ((e.kind === 'shipHit' || e.kind === 'explosion') && e.frame === 'ship') this.rig.kick(Math.min(6, (1.4 + 1.6 * e.mag) / (1 + Math.hypot(e.x - ROOM.at.x, e.y - ROOM.at.z) / 160)), e.x > ROOM.at.x ? -0.6 : 0.6, -1, e.y > ROOM.at.z ? -0.4 : 0.4); }
  }

  // ---------------------------------------------------------------- input

  setView(v: ViewMode): void { this.game.look(v); }
  /** The mouse may have moved a long way while the head was up. Tell the table where it is now, or that it is gone. */
  private rehome(): void {
    const m = this.mouse, over = m && !this.touch && document.elementFromPoint(m.clientX, m.clientY) === this.renderer.domElement, b = this.root.getBoundingClientRect();
    this.table.pointer(over ? this.at('move', m, m.clientX - b.left, m.clientY - b.top) : this.at('leave', null, -1, -1), this.frame);
  }
  private mouse: PointerEvent | null = null; /** No mouse or trackpad at all: a phone or a tablet, whatever kind of event a tap may arrive as. */
  private fingers = !matchMedia('(any-pointer: fine)').matches; private touch = this.fingers || matchMedia('(pointer: coarse)').matches; private pads = document.createElement('div'); private wasFlat = true;
  /** Buttons for fingers. Only a touch screen sees them, and only away from the table. */
  private buildPads(): void {
    this.pads.style.cssText = 'position:absolute;left:0;right:0;bottom:calc(14px + env(safe-area-inset-bottom));display:none;gap:10px;justify-content:center;pointer-events:none';
    const add = (id: string, f: () => void): HTMLButtonElement => { const b = document.createElement('button'); b.type = 'button'; b.dataset['look'] = id; b.style.cssText = 'pointer-events:auto;min-width:112px;min-height:48px;padding:0 18px;font:600 15px "B612",system-ui;color:#d5deda;background:rgba(18,27,31,.86);border:1px solid #5e6f73;border-radius:3px;touch-action:manipulation'; b.addEventListener('click', f); this.pads.append(b); return b; };
    add('table', () => this.setView('table')).textContent = 'Table'; add('watch', () => this.watch()); add('glass', () => { if (this.follow.active && this.out.goal === 1) { this.comeIn(); this.showPads(); } else this.setView(this.view === 'window' ? 'bridge' : 'window'); }); this.stage.append(this.pads);
  }
  /** While the bell rings: what for, and a way to stop it that works from every view and with a finger. */
  private bell = document.createElement('button'); private bellText = document.createElement('span'); private bellOn = false;
  private buildBell(): void {
    const b = this.bell; b.type = 'button'; b.dataset['bell'] = ''; b.title = 'Silence the alarm'; b.style.cssText = 'position:absolute;left:50%;top:calc(46px + env(safe-area-inset-top));transform:translateX(-50%);display:none;align-items:center;gap:14px;min-height:34px;max-width:94vw;padding:0 6px 0 14px;font:600 14px "B612",system-ui;color:#d5deda;background:#121b1f;border:1px solid #e4573d;border-left-width:5px;border-radius:2px;white-space:nowrap;cursor:pointer;touch-action:manipulation';
    const stop = document.createElement('span'); stop.textContent = 'Silence'; stop.style.cssText = 'padding:4px 10px;background:#2a3538;border-radius:2px'; const k = document.createElement('kbd'); k.textContent = ' Q'; k.style.cssText = 'font:inherit;color:#8b9a9b'; if (!this.fingers) stop.append(k); b.append(this.bellText, stop);
    b.addEventListener('pointerdown', (e) => e.stopPropagation()); b.addEventListener('click', () => { this.game.alarm.hush(); b.blur(); }); this.stage.append(b);
  }
  private showBell(): void { const a = this.game.alarm, on = a.ringing && !this.orbit && this.view !== 'table'; if (on && this.bellText.textContent !== a.text) this.bellText.textContent = a.text; if (on === this.bellOn) return; this.bellOn = on; this.bell.style.display = on ? 'flex' : 'none'; this.bell.style.minHeight = this.touch ? '48px' : '34px'; }
  private showPads(): void { const on = this.touch && this.view !== 'table' && !this.orbit; this.pads.style.display = on ? 'flex' : 'none'; const out = this.follow.active && this.out.goal === 1; (this.pads.lastElementChild as HTMLElement).textContent = out ? 'To the glass' : this.view === 'window' ? 'Step back' : 'To the glass'; (this.pads.children[1] as HTMLElement).textContent = out ? 'Next' : 'Follow'; }
  private touched(on: boolean): void { if (this.fingers) on = true; if (on === this.touch) return; this.touch = on; this.showPads(); if (on) this.hint.style.opacity = '0'; }
  private changeView(v: ViewMode): void {
    const was = this.view; this.view = v; this.rig.reduced = this.game.settings.reducedMotion; if (was === 'table') { this.rig.aim(aimNow(this.game, this.outside.now, 1, this.rig.eye)); this.table.pointer(this.at('cancel', null, 0, 0), this.frame); this.table.pointer(this.at('leave', null, -1, -1), this.frame); } if (this.follow.active && v !== 'window') { this.comeIn(); this.late = true; } else { this.late = false; this.rig.go(v); } if (v !== 'window') this.wish = null; this.showPads();
    // Away from the table its panels must not catch clicks: they are across the room.
    this.sheet.layer.inert = v !== 'table'; if (v !== 'table' && !this.noted) { this.noted = true; this.game.order({ type: 'note', what: 'lookUp' }); }
    this.tellHint();
  }
  private hintT = 0; private handy = false; private press = { x: 0, y: 0, on: false }; private dragged = 0;
  private tellHint(): void { const v = this.view, out = this.follow.active && this.out.goal === 1; this.hint.textContent = this.touch ? '' : out ? 'N  next     click a drone to follow it     V  back to the glass     Esc  table' : v === 'bridge' ? 'E  table     V  window     N  what matters now     A D W S  helm' : v === 'window' ? 'N  what matters now     click a drone to follow it     V  back     Esc  table' : ''; this.hint.style.opacity = v === 'table' || this.touch ? '0' : '1'; clearTimeout(this.hintT); this.hintT = window.setTimeout(() => { this.hint.style.opacity = '0'; }, 5000); }
  private at(kind: SheetPointer['kind'], e: PointerEvent | WheelEvent | MouseEvent | null, x: number, y: number): SheetPointer {
    return { kind, x, y, button: e?.button ?? 0, shift: e?.shiftKey ?? false, alt: e?.altKey ?? false, ctrl: (e?.ctrlKey || e?.metaKey) ?? false, delta: (e as WheelEvent | null)?.deltaY ?? 0, touch: (e as PointerEvent | null)?.pointerType === 'touch' };
  }
  private ray = new THREE.Raycaster(); private ndc = new THREE.Vector2();
  private listen(): void {
    const c = this.renderer.domElement, box = (e: MouseEvent): [number, number] => { const b = this.root.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    const send = (kind: SheetPointer['kind'], e: PointerEvent | WheelEvent | MouseEvent): void => {
      const [x, y] = box(e); if (this.view === 'table') { if (this.rig.settled || kind === 'up' || kind === 'cancel') this.table.pointer(this.at(kind, e, x, y), this.frame); return; }
      if (kind !== 'down' && kind !== 'up' && kind !== 'move') return;
      if (this.out.x > 0 || this.wish) { if (kind === 'down') this.press = { x, y, on: true }; else if (kind === 'move') { this.handy = this.droneAt(x, y) !== null; const p = this.press; if (p.on && (e.buttons || this.touchLook)) { const N = this.follow.nudge; N.yaw = clamp(N.yaw - ((x - p.x) / this.W) * 0.9, -0.9, 0.9); N.pitch = clamp(N.pitch + ((y - p.y) / this.H) * 0.5, -0.4, 0.4); this.dragged += Math.abs(x - p.x) + Math.abs(y - p.y); p.x = x; p.y = y; } } else { const hit = this.press.on && this.dragged < 9 ? this.droneAt(x, y) : null; this.press.on = false; this.dragged = 0; if (hit && !(this.follow.subject && subjectKey(this.follow.subject) === subjectKey(hit))) this.watch(hit); } return; }
      this.ndc.set((x / this.W) * 2 - 1, 1 - (y / this.H) * 2); this.ray.setFromCamera(this.ndc, this.rig.camera);
      if (this.bridge.pointer(this.ray, kind, this.frame)) return; if (this.view === 'window' && this.rig.atWindow > 0.9) { const d = this.droneAt(x, y); if (kind === 'move') { this.handy = d !== null || this.bridge.hot(this.ray); if (this.touchLook) this.dragged += 1; } if (kind === 'down') { this.press = { x, y, on: true }; this.dragged = 0; } if (kind === 'up' && this.press.on) { this.press.on = false; if (d && Math.hypot(x - this.press.x, y - this.press.y) < 9) this.watch(d); } return; }
      const glass = this.view === 'bridge' && this.rig.lookUp > 0.9 && this.sheet.at(x, y, this.rig.camera, false) !== null; if (kind === 'move') this.handy = glass || this.bridge.hot(this.ray); if (kind === 'down' && glass) this.setView('table');
    };
    this.buildPads(); this.buildBell(); addEventListener('pointerdown', (e) => this.touched(e.pointerType === 'touch'), { capture: true });
    addEventListener('pointermove', (e) => { const [x, y] = box(e); if (e.pointerType !== 'touch') { this.mouse = e; this.touched(false); } if (e.pointerType !== 'touch') this.rig.cursor(clamp((x / this.W) * 2 - 1, -1, 1), clamp((y / this.H) * 2 - 1, -1, 1)); });
    c.addEventListener('pointerdown', (e) => { try { c.setPointerCapture(e.pointerId); } catch { /* synthetic pointers */ } c.focus({ preventScroll: true }); if (e.pointerType === 'touch' && this.view !== 'table') this.touchLook = { id: e.pointerId, x: e.clientX, y: e.clientY }; send('down', e); });
    c.addEventListener('pointermove', (e) => { const t = this.touchLook; if (t && t.id === e.pointerId) { this.rig.drag.yaw -= ((e.clientX - t.x) / this.W) * 1.6; this.rig.drag.pitch += ((e.clientY - t.y) / this.H) * 0.9; t.x = e.clientX; t.y = e.clientY; } send('move', e); });
    c.addEventListener('pointerup', (e) => { this.touchLook = null; send('up', e); }); c.addEventListener('pointercancel', (e) => { this.touchLook = null; send('cancel', e); }); c.addEventListener('pointerleave', (e) => send('leave', e));
    c.addEventListener('dblclick', (e) => send('double', e)); c.addEventListener('contextmenu', (e) => { e.preventDefault(); send('context', e); }); c.addEventListener('wheel', (e) => { e.preventDefault(); send('wheel', e); }, { passive: false });
    addEventListener('keydown', (e) => this.key(e)); // Tap E to stay up, hold it to peek. Counting frames too keeps a stutter from looking like a long hold.
    addEventListener('keyup', (e) => { if (e.code === 'KeyE' && this.eRaised) { this.eRaised = false; if (e.timeStamp - this.eDown > 320 && this.frames - this.eFrame > 6 && this.view !== 'table') this.setView('table'); } });
    addEventListener('blur', () => { this.eRaised = false; }); addEventListener('pagehide', () => { if (!this.title.open) saveWatch(this.game); }); for (const k of ['pointerdown', 'keydown'] as const) addEventListener(k, () => this.audio.unlock(), { capture: true });
    addEventListener('beforeunload', () => saveSettings(this.game.settings));
  }
  private key(e: KeyboardEvent): void {
    const t = e.target as HTMLElement | null; if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return; if (this.title.open) return; const plain = !(e.ctrlKey || e.metaKey || e.altKey);
    if (plain && e.code === 'KeyE') { if (e.repeat) return; e.preventDefault(); if (this.view === 'table') { this.eDown = e.timeStamp; this.eFrame = this.frames; this.eRaised = true; this.setView('bridge'); } else this.setView('table'); return; }
    if (plain && e.code === 'KeyV') { if (e.repeat) return; e.preventDefault(); if (this.follow.active && this.out.goal === 1) { this.comeIn(); this.tellHint(); return; } this.setView(this.view === 'window' ? 'bridge' : 'window'); return; }
    if (plain && e.code === 'KeyN' && !this.orbit) { if (e.repeat) return; e.preventDefault(); this.watch(); return; }
    if (e.key === 'Escape' && this.view !== 'table') { e.preventDefault(); this.setView('table'); return; }
    if (plain && e.code === 'KeyQ' && this.game.alarm.open) { e.preventDefault(); this.game.alarm.hush(); return; }
    // The rest means the same in every view, the helm keys too.
    if (this.table.key(e, this.frame)) e.preventDefault();
  }

  setQuality(q: 'low' | 'normal'): void { this.game.settings.quality = q; this.outside.setQuality(q === 'low'); this.resize(); saveSettings(this.game.settings); }
  stats(): Record<string, unknown> { return { view: this.view, ...this.counts, stepMs: +this.game.stepMs.toFixed(3), frameMs: +this.frameMs.toFixed(1), programs: this.renderer.info.programs?.length ?? 0, textures: this.renderer.info.memory.textures, geometries: this.renderer.info.memory.geometries, time: +this.game.state.time.toFixed(1) }; }
}

/** For tests and screenshots: hit a compartment, as a weapon would. */
function strike(s: SimState, comp: string, kind: StrikeKind = 'missile', energy = 1, dx = 0, dy = 0): number { const d = compDef(comp); return strikeShip(s, { x: (d.x0 + d.x1) / 2 + dx, y: (d.y0 + d.y1) / 2 + dy, level: d.level, energy, kind, because: null }); }

export function startApp(root: HTMLElement): void {
  const probe = document.createElement('canvas').getContext('webgl2'); if (!probe) { sorry(root, 'This browser cannot draw the ship.'); return; } probe.getExtension('WEBGL_lose_context')?.loseContext();
  const app = new App(root), g = app.game;
  (window as unknown as { __dc: unknown }).__dc = { game: g, app, order: (o: Order) => g.order(o), skip: (n: number) => g.skip(n), strike: (c: string, k?: StrikeKind, e?: number, x?: number, y?: number) => strike(g.state, c, k, e, x, y), stats: () => app.stats() };
}
