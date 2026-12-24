import { SCENARIOS, type SimState } from '../sim/index.ts';
import type { Game } from './game.ts';

/** Set at build time. A saved watch only fits the version of the game that wrote it. */
declare const __BUILD__: string;
const KEY = 'dc.save', EVERY = 15;
interface Saved { build: string; at: number; scenario: string; state: SimState }
const build = (): string => (typeof __BUILD__ === 'string' ? __BUILD__ : 'test');

/** The watch that was going on when the page was closed, null when there is none that still fits. */
export function savedWatch(): Saved | null {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null; return v && v.build === build() && SCENARIOS[v.scenario] && v.state?.scenario?.id === v.scenario && !v.state.outcome ? v : null; } catch { return null; }
}
export function dropSave(): void { try { localStorage.removeItem(KEY); } catch { /* nothing to drop */ } }
/** Write the watch down. The practice deck, the start screen and a watch that has hardly begun are not worth it. */
export function saveWatch(g: Game): boolean {
  if (!SCENARIOS[g.def.id] || g.def.id === 'sandbox' || g.state.time < 10) return false; if (g.state.outcome) { dropSave(); return false; }
  try { localStorage.setItem(KEY, JSON.stringify({ build: build(), at: Date.now(), scenario: g.def.id, state: g.state } satisfies Saved)); return true; } catch { return false; }
}

/** Saves every so often while the clock runs, and when the page is left. */
export class Autosave {
  private last = 0; private id = ''; private over = false;
  constructor(private g: Game) {}
  tick(now: number): void {
    const s = this.g.state, id = `${this.g.def.id}:${s.seed}`; if (id !== this.id) { this.id = id; this.last = now; this.over = false; }
    if (s.outcome) { if (!this.over) { this.over = true; saveWatch(this.g); } return; }
    if (now - this.last < EVERY || this.g.paused) return; this.last = now; saveWatch(this.g);
  }
}
