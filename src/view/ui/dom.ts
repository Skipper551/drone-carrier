import type { Rect } from '../table/layout.ts';

type Kid = Node | string | null | false | undefined;
/** Make an element. Text goes in as text, never as markup. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids) if (k) e.append(k); return e;
}
export function button(label: string, cls: string, onClick: (e: MouseEvent) => void, title = ''): HTMLButtonElement {
  const b = h('button', cls, label); b.type = 'button'; if (title) b.title = title; b.addEventListener('click', (e) => { e.stopPropagation(); onClick(e); }); return b;
}
/** A button that has to be held down for a moment. A short press only says so. */
export function holdButton(label: string, cls: string, run: () => void, ms = 550): HTMLButtonElement {
  const b = h('button', 'hold ' + cls, label), said = label; b.type = 'button'; b.title = 'Hold to confirm'; b.style.setProperty('--hold', ms + 'ms'); let timer = 0, note = 0;
  const start = (): void => { if (timer) return; b.classList.add('holding'); timer = window.setTimeout(() => { timer = 0; b.classList.remove('holding'); run(); }, ms); };
  const stop = (): void => { if (!timer) return; clearTimeout(timer); timer = 0; b.classList.remove('holding'); b.textContent = 'Keep holding'; clearTimeout(note); note = window.setTimeout(() => { b.textContent = said; }, 1200); };
  b.addEventListener('pointerdown', (e) => { e.stopPropagation(); if (e.button === 0) start(); }); for (const k of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) b.addEventListener(k, stop);
  b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) start(); } }); b.addEventListener('keyup', stop); b.addEventListener('click', (e) => e.stopPropagation()); return b;
}
const memo = new WeakMap<Element, Record<string, string>>();
const changed = (e: Element, k: string, v: string): boolean => { let m = memo.get(e); if (!m) { m = {}; memo.set(e, m); } if (m[k] === v) return false; m[k] = v; return true; };
/** These touch the page only when something changed, so panels can be updated every frame. */
export const text = (e: Element, v: string): void => { if (changed(e, 't', v)) e.textContent = v; };
export const style = (e: HTMLElement, k: string, v: string): void => { if (changed(e, 's' + k, v)) e.style.setProperty(k, v); };
export const toggle = (e: Element, cls: string, on: boolean): void => { if (changed(e, 'c' + cls, on ? '1' : '0')) e.classList.toggle(cls, on); };
export const attr = (e: Element, k: string, v: string): void => { if (changed(e, 'a' + k, v)) e.setAttribute(k, v); };
export const show = (e: HTMLElement, on: boolean): void => { if (changed(e, 'v', on ? '1' : '0')) e.hidden = !on; };
export const place = (e: HTMLElement, r: Rect): void => { style(e, 'left', r.x + 'px'); style(e, 'top', r.y + 'px'); style(e, 'width', r.w + 'px'); style(e, 'height', r.h + 'px'); };
export const at = (e: HTMLElement, x: number, y: number): void => { style(e, 'transform', `translate(${Math.round(x)}px,${Math.round(y)}px)`); };

/** Keep a list of rows in step with a list of things, reusing rows so focus and hover survive. */
export class Rows<T, R extends { el: HTMLElement }> {
  private rows = new Map<string, R>();
  constructor(private parent: HTMLElement, private key: (t: T) => string, private make: (t: T) => R, private update: (r: R, t: T, i: number) => void) {}
  set(items: readonly T[]): void {
    const seen = new Set<string>(); let prev: Element | null = null;
    items.forEach((t, i) => {
      const k = this.key(t); seen.add(k); let r = this.rows.get(k); if (!r) { r = this.make(t); this.rows.set(k, r); }
      const want: Element | null = prev ? prev.nextElementSibling : this.parent.firstElementChild; if (want !== r.el) this.parent.insertBefore(r.el, want); prev = r.el; this.update(r, t, i);
    });
    for (const [k, r] of this.rows) if (!seen.has(k)) { r.el.remove(); this.rows.delete(k); }
  }
  get(k: string): R | undefined { return this.rows.get(k); }
}
