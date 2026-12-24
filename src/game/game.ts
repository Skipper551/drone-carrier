import { applyOrder, createState, DT, step, type Order, type OrderResult, type Reason, type Ref, type ScenarioDef, type SimState } from '../sim/index.ts';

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
  /** Milliseconds per simulation step, smoothed. */
  stepMs = 0;
  private acc = 0;
  /** Longest stretch of real time one frame may catch up. Raised in slow test browsers. */
  maxCatchUp = 0.25;

  start(def: ScenarioDef, seed: number): void {
    this.def = def; this.state = createState(def, seed); this.log = []; this.acc = 0; this.alpha = 0;
    this.ui = { ...this.ui, layer: 'deck', selection: [], hover: null, helmGhost: null, refusal: null };
  }

  /** Give an order as the player. Works while paused. */
  order(o: Order, at: Ref | null = null): OrderResult {
    const r = applyOrder(this.state, o, { by: 'player' });
    this.log.push({ tick: this.state.tick, order: JSON.parse(JSON.stringify(o)) as Order, ok: r.ok, code: r.ok ? null : r.reason.code });
    if (!r.ok) this.ui.refusal = { reason: r.reason, at: at ?? r.reason.refs[0] ?? null, t: performance.now() / 1000 };
    return r;
  }

  /** Advance by real seconds. */
  update(dt: number): void {
    if (this.paused || this.state.outcome) return;
    this.acc += Math.min(dt, this.maxCatchUp) * this.speed;
    const t0 = performance.now(); let n = 0;
    while (this.acc >= DT) { step(this.state); this.acc -= DT; n++; }
    if (n) this.stepMs += ((performance.now() - t0) / n - this.stepMs) * 0.05;
    this.alpha = this.acc / DT;
  }

  /** Jump ahead without drawing. For tests and the play harness. */
  skip(seconds: number): void { for (let i = Math.round(seconds / DT); i > 0; i--) step(this.state); }
}
