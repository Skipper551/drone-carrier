import type { Crisis } from './crises.ts';

/**
 * Keeps the emergency cards still while the pointer is on them. Nothing moves up under the mouse: a card
 * that is over stays as a stub until the pointer leaves, new ones join at the end, and a button that has
 * done its work leaves a gap instead of handing its place to another one.
 */
export class Hold {
  private on = false; private last: Crisis[] = [];
  set held(v: boolean) { this.on = v; }
  get held(): boolean { return this.on; }
  apply(now: Crisis[]): Crisis[] {
    if (!this.on) return (this.last = now);
    const by = new Map(now.map((c) => [c.key, c])), out = this.last.map((o): Crisis => {
      const c = by.get(o.key); by.delete(o.key); if (!c) return { ...o, what: 'Over.', left: null, acts: o.acts.map(blank) };
      const acts = o.acts.map((a) => c.acts.find((x) => x.id === a.id) ?? blank(a)); for (const a of c.acts) if (!acts.some((x) => x.id === a.id) && acts.length < 2) acts.push(a); return { ...c, acts };
    });
    return (this.last = [...out, ...by.values()]);
  }
}
const blank = (a: Crisis['acts'][number]): Crisis['acts'][number] => ({ ...a, id: `${a.id}`, orders: [], off: 'done' });
