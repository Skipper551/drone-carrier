import { applyOrder, createState, DT, step, type Order, type OrderResult, type Reason, type Ref, type ScenarioDef, type SimState } from '../sim/index.ts';
import { Alarm } from './alarm.ts';

export type ViewMode = 'table' | 'bridge' | 'window';
export type LayerId = 'deck' | 'hangar' | 'comps' | 'sea';

/** Everything the interface remembers that is not part of the world. */
export interface UiState {
  view: ViewMode; layer: LayerId;
  selection: Ref[]; hover: Ref | null;
  /** Course and speed being tried on the wind polar, before release. */
  helmGhost: { heading: number; speed: number } | null;
  /** Shown beside the object it concerns, then fades. `t` is wall time in seconds. */
  refusal: { reason: Reason; at: Ref | null; t: number } | null;
}
export interface Settings { quality: 'low' | 'normal'; volume: number; muted: boolean; uiScale: number; reducedMotion: boolean }

export interface LoggedOrder { tick: number; order: Order; ok: boolean; code: string | null }

/**
 * Owns the one simulation state and the clock. Views read `state` (and must not change it),
 * and speak to it only through `order`.
 */
export class Game {
  state!: SimState; def!: ScenarioDef;
  /** How far we are between the last step and the next, for interpolation. */
  alpha = 0;
  paused = false; speed: 1 | 2 | 4 = 1;
  ui: UiState = { view: 'table', layer: 'deck', selection: [], hover: null, helmGhost: null, refusal: null };
  settings: Settings = { quality: 'normal', volume: 0.7, muted: false, uiScale: 1, reducedMotion: false };
  log: LoggedOrder[] = [];
  /** Bells and warning lamps. `alarm.hush()` silences it. */
  readonly alarm = new Alarm();
  /** Milliseconds per simulation step, smoothed. */
  stepMs = 0;
  private acc = 0;
  /** The world before each order given in this pause, newest last. */
  private past: { state: string; log: number; t: number }[] = [];
  /** Longest stretch of real time one frame may catch up. Raised in slow test browsers. */
  maxCatchUp = 0.25;

  start(def: ScenarioDef, seed: number): void {
    this.def = def; this.state = createState(def, seed); this.log = []; this.acc = 0; this.alpha = 0; this.past = [];
    this.ui = { ...this.ui, layer: 'deck', selection: [], hover: null, helmGhost: null, refusal: null };
  }
  /** Go on with a watch that was written down, see save.ts. */
  resume(def: ScenarioDef, state: SimState): void { this.start(def, state.seed); this.state = state; }

  /** Back to the start screen, where there is one. */
  home: (() => void) | null = null;

  /** Raise the head to the bridge, walk to the glass, or come back to the table. For buttons; the keys are E, V and Escape. */
  look(to: UiState['view']): void { this.ui.view = to; }

  /** Give an order as the player. Works while paused. */
  order(o: Order, at: Ref | null = null): OrderResult {
    const before = this.paused ? JSON.stringify(this.state) : null, logged = this.log.length;
    const r = applyOrder(this.state, o, { by: 'player' });
    if (before && r.ok) { this.past.push({ state: before, log: logged, t: performance.now() }); if (this.past.length > 40) this.past.shift(); }
    this.log.push({ tick: this.state.tick, order: JSON.parse(JSON.stringify(o)) as Order, ok: r.ok, code: r.ok ? null : r.reason.code });
    if (r.ok) this.alarm.heard(o); else this.ui.refusal = { reason: r.reason, at: at ?? r.reason.refs[0] ?? null, t: performance.now() / 1000 };
    return r;
  }

  /**
   * Take back the last order given while paused. No time has passed since, so putting the old
   * state back and forgetting the order leaves an honest replay log.
   */
  undo(): boolean {
    if (!this.paused || !this.past.length) return false;
    const last = this.past[this.past.length - 1]!; let to = last;
    // One gesture can give two orders: they go together.
    while (this.past.length && last.t - this.past[this.past.length - 1]!.t < 40) to = this.past.pop()!;
    this.state = JSON.parse(to.state) as SimState; this.log.length = to.log; return true;
  }

  /** Advance by real seconds. */
  update(dt: number): void {
    if (this.paused || this.state.outcome) return;
    this.past.length = 0;
    this.acc += Math.min(dt, this.maxCatchUp) * this.speed;
    const t0 = performance.now(); let n = 0;
    while (this.acc >= DT) { step(this.state); this.acc -= DT; n++; }
    // A rule may stop the clock: "stop the clock and tell me".
    if (n && this.state.events.some((e) => e.kind === 'rule' && e.mag === 2 && e.tick > this.state.tick - n)) { this.paused = true; this.acc = 0; }
    if (n) this.stepMs += ((performance.now() - t0) / n - this.stepMs) * 0.05;
    this.alpha = this.acc / DT;
  }

  /** Jump ahead without drawing. For tests and the play harness. */
  skip(seconds: number): void { for (let i = Math.round(seconds / DT); i > 0; i--) step(this.state); }
}
