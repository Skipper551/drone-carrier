import type { SimState } from '../../sim/index.ts';
import type { Interact } from '../table/interact.ts';
import { mmss } from '../table/ctx.ts';
import { button, h, show } from './dom.ts';

/** What happened, in numbers that mean something. Only things that did happen are listed. */
export function tallies(s: SimState): [string, string][] {
  const n = (k: string): number => s.stats[k] ?? 0, done = s.taskings.filter((t) => t.status === 'done').length, failed = s.taskings.filter((t) => t.status === 'failed').length, gone = s.drones.filter((d) => d.place.kind === 'gone' || d.place.kind === 'wreck').length, rows: [string, string][] = [];
  if (done + failed) rows.push(['Taskings done', `${done} of ${done + failed}`]);
  rows.push(['Launches', String(n('launches'))], ['Safe landings', String(n('landings'))], ['Airframes lost', String(gone)]);
  if (n('bolters')) rows.push(['Missed the wires', String(n('bolters'))]); if (n('waveOffs')) rows.push(['Waved off', String(n('waveOffs'))]); if (n('hardLandings')) rows.push(['Hard landings', String(n('hardLandings'))]);
  return rows;
}

/** The log's "(-45)" in words. */
export const plainReason = (w: string): string => w.replace(/\.? \((-?)\+?(\d+)\)$/, (_m, minus: string, n: string) => `. Confidence ${minus ? 'down' : 'up'} ${n}`);

/** The best endless watch on this machine. Without storage every watch is the first. */
function best(score: number): string {
  try { const old = Number(localStorage.getItem('dc.endless.best') ?? 0); if (score > old) localStorage.setItem('dc.endless.best', String(score)); return !old ? '' : score > old ? `Your best so far. Before: ${old}` : `Your best: ${old}`; } catch { return ''; }
}

/** The end of the watch: result, why, and what next. The deck stays there to be looked at. */
export class EndScreen {
  readonly el = h('div', 'modal end'); readonly bar = h('div', 'endbar'); private key = ''; private looking = false; private since = 0; private body = h('div', 'panel');
  constructor(private act: Interact, root: HTMLElement) {
    this.el.append(this.body); this.el.setAttribute('role', 'dialog'); this.el.setAttribute('aria-label', 'End of the watch'); const back = button('Show the result', 'go', () => { this.looking = false; this.key = ''; }); this.bar.append(h('span', '', 'The watch is over'), back); root.append(this.el, this.bar); show(this.el, false); show(this.bar, false);
  }
  update(s: SimState): void {
    const o = s.outcome;
    // Whoever is at the window sees the last of it, then is called back to the table.
    if (o && !this.looking && this.key && performance.now() - this.since > 2500 && this.act.game.ui.view !== 'table') this.act.game.ui.view = 'table';
    if (!o) { this.looking = false; this.key = ''; } show(this.el, !!o && !this.looking); show(this.bar, !!o && this.looking); if (!o || this.looking) return;
    const key = `${s.seed}/${o.t}/${o.title}`; if (key === this.key) return; this.key = key; this.since = performance.now(); const g = this.act.game, again = (seed: number): void => { this.act.closeAll(); g.start(g.def, seed); g.paused = false; g.speed = 1; };
    const list = h('dl', 'facts'); for (const [k, v] of tallies(s)) list.append(h('dt', '', k), h('dd', 'mono', v)); const why = h('ul'); for (const w of o.why) why.append(h('li', '', plainReason(w)));
    const record = g.def.endless ? best(o.score) : ''; const first = button('Again', 'go', () => again(s.seed), 'The same weather and the same luck');
    this.body.replaceChildren(h('div', 'cap', g.def.endless ? `You held the watch for ${mmss(o.t)}${record ? `. ${record}` : ''}` : o.won ? `Watch complete, ${mmss(o.t)}` : `Watch lost, ${mmss(o.t)}`), h('h2', o.won ? '' : 'bad', o.title), h('div', 'scores', h('div', '', h('b', 'mono', String(o.score)), h('span', 'dim', 'Score')), h('div', '', h('b', 'mono', String(Math.round(s.confidence))), h('span', 'dim', 'Fleet confidence'))), ...(o.why.length ? [h('div', 'cap', o.won ? 'What counted' : 'How it came to this'), why] : []), list,
      h('div', 'row wrap', first, button('New watch', '', () => again((Math.random() * 1e6) | 0), 'New weather, new luck'), button('Look at the deck', 'quiet', () => { this.looking = true; })));
    first.focus({ preventScroll: true });
  }
}
