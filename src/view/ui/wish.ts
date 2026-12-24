import type { SimState } from '../../sim/index.ts';
import type { Interact } from '../table/interact.ts';
import { mmss } from '../table/ctx.ts';
import { button, h, show, text } from './dom.ts';

/** The fleet can spare one thing out of a few. Stays until it is answered or the time is up. */
export function wishCard(act: Interact): { el: HTMLElement; update: (s: SimState) => void } {
  const el = h('div', 'panel card wish'), title = h('h3', 'grow'), time = h('span', 'mono'), what = h('p', 'dim'), list = h('div', 'choices'); let id = -1;
  el.append(h('div', 'row', title, time), what, list); show(el, false);
  return { el, update: (s) => {
    const o = s.scenario.offer ?? null; show(el, !!o && !s.outcome); if (!o) { id = -1; return; } text(time, mmss(Math.max(0, o.until - s.time))); if (o.id === id) return; id = o.id; text(title, o.title); text(what, o.text);
    list.replaceChildren(...o.options.map((x) => { const b = button('', '', () => act.orders([{ type: 'choose', option: x.id }])); b.append(h('b', '', x.label), h('span', 'dim', x.note)); return b; }));
  } };
}
