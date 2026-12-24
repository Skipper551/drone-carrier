import type { RuleDef, SimState } from '../../sim/index.ts';
import { q } from '../../sim/index.ts';
import { RULES, type RuleArg } from '../../sim/data/rules.ts';
import type { RuleNow } from '../../sim/queries.ts';
import type { Interact } from '../table/interact.ts';
import { aboutOf, blank, bookWith, chipAt, defFrom, draftOf, gapOf, isTile, nameFor, NEW, numbered, placeOf, quick, saveOrders, sentence, setChip, starterLeft, starterOrders, tilesFor, tokens, wordAt, type Draft, type Slot } from '../table/rulewords.ts';
import { cue } from './cue.ts';
import { attr, button, h, holdButton, Rows, show, text, toggle } from './dom.ts';

/** What a rule is up to, short enough for a list, and how loudly to say it. */
/** "N-07: N-07 is busy" says the name twice, and "The ship: turn" says nothing the rule has not said. */
const brief = (t: string): string => t.replace(/^The ship: /, '').replace(/^(\S+): (?=\1\b)/, '');
export function moodOf(m: RuleNow, now = Infinity): { word: string; line: string; tone: '' | 'on' | 'warn' | 'ask' } {
  const n = { ...m, line: brief(m.line) }, ago = m.lastFired === null ? Infinity : now - m.lastFired; switch (n.mood) {
    case 'off': return { word: 'off', line: '', tone: '' }; // What it did a moment ago is what the player is wondering about.
    case 'ready': return n.lastText && ago < 120 ? { word: `${brief(n.lastText)}, ${Math.floor(ago / 60)}:${String(Math.floor(ago % 60)).padStart(2, '0')} ago`, line: '', tone: '' } : { word: 'ready', line: '', tone: '' };
    case 'acting': return { word: n.line, line: n.line, tone: 'on' }; case 'asking': return { word: 'asks you', line: n.line, tone: 'ask' };
    case 'waiting': return { word: n.line, line: `Waits. ${n.line}`, tone: '' }; case 'overridden': return { word: 'overruled', line: n.line, tone: 'warn' };
    case 'refused': return { word: n.line, line: `Cannot. ${n.line}`, tone: 'warn' }; case 'resting': return { word: 'stands down', line: n.line, tone: 'warn' };
  }
}

/** Rows that can be taken up and put down elsewhere. The page follows the hand, the order goes out at the end. */
function sortable(list: HTMLElement, onOrder: (ids: number[]) => void, onTap: (id: number) => void): { busy: () => boolean } {
  let held: { el: HTMLElement; y: number; id: number; grip: boolean } | null = null, moving = false; const ids = (): number[] => [...list.children].map((e) => Number((e as HTMLElement).dataset.rule));
  list.addEventListener('pointerdown', (e) => { const el = (e.target as HTMLElement).closest<HTMLElement>('[data-rule]'); if (!el || e.button || (e.target as HTMLElement).closest('button')) return; // A finger on the row scrolls the list, a finger on the number takes the rule along.
    held = { el, y: e.clientY, id: e.pointerId, grip: e.pointerType !== 'touch' || (e.target as HTMLElement).tagName === 'B' }; moving = false; });
  list.addEventListener('pointermove', (e) => {
    if (!held || e.pointerId !== held.id) return; if (!moving) { if (Math.abs(e.clientY - held.y) < 5) return; if (!held.grip) { held = null; return; } moving = true; list.setPointerCapture(e.pointerId); held.el.classList.add('held'); cue('press'); }
    const box = list.parentElement!, b = box.getBoundingClientRect(); if (e.clientY < b.top + 24) box.scrollTop -= 8; else if (e.clientY > b.bottom - 24) box.scrollTop += 8;
    for (const o of list.children) { if (o === held.el) continue; const r = o.getBoundingClientRect(), before = !!(held.el.compareDocumentPosition(o) & Node.DOCUMENT_POSITION_PRECEDING), mid = r.top + r.height / 2; if (before ? e.clientY < mid : e.clientY > mid) { if (before) { list.insertBefore(held.el, o); break; } o.after(held.el); cue('notch'); } }
  });
  const end = (ok: boolean) => (e: PointerEvent): void => { if (!held || e.pointerId !== held.id) return; const el = held.el; held = null; el.classList.remove('held'); if (moving) { moving = false; if (ok) onOrder(ids()); } else if (ok) onTap(Number(el.dataset.rule)); };
  list.addEventListener('pointerup', end(true)); list.addEventListener('pointercancel', end(false)); return { busy: () => moving };
}
const toggleButton = (onClick: () => void): HTMLButtonElement => { const b = button('', 'switch', onClick, 'Switch this rule on or off'); return b; };
const setSwitch = (b: HTMLButtonElement, on: boolean): void => { text(b, on ? 'On' : 'Off'); attr(b, 'aria-pressed', String(on)); };
const orderOf = (s: SimState, ids: number[]): boolean => ids.some((id, i) => s.rules[i]?.id !== id);

/** The list in the dock: number, name, what it does now, a switch. One line each, so eight fit. */
export function rulePanel(act: Interact, open: (id: number | null) => void): { el: HTMLElement; edit: HTMLElement; update: (s: SimState) => void } {
  const el = h('div', 'rulepane'), list = h('div', 'rlist'), none = h('p', 'dim', 'No standing rules yet. A rule lets the crew do a routine job by itself.'), load = button('Load the starter book', 'go', () => { act.orders(starterOrders(act.s)); }), edit = button('Open the rule book', 'openbook', () => open(null), 'Key B. Time stands still while it is open'), foot = h('div', 'row', load); el.append(none, list, foot);
  type R = { el: HTMLElement; n: HTMLElement; name: HTMLElement; mood: HTMLElement; sw: HTMLButtonElement };
  const rows = new Rows<RuleNow, R>(list, (r) => String(r.id), (r) => { const id = r.id, o: R = { el: h('div', 'rrow'), n: h('b', 'mono'), name: h('span', 'rname'), mood: h('span', 'rmood'), sw: toggleButton(() => { const x = act.s.rules.find((y) => y.id === id); if (x) act.order({ type: 'ruleSwitch', rule: id, on: !x.enabled }); }) }; o.el.dataset.rule = String(id); o.el.append(o.n, o.name, o.mood, o.sw); const ref = { kind: 'rule' as const, id }; o.el.addEventListener('pointerenter', () => { act.game.ui.hover = ref; }); o.el.addEventListener('pointerleave', () => { act.game.ui.hover = null; }); return o; },
    (o, r) => { const m = moodOf(r, act.s.time); text(o.n, String(r.place + 1)); text(o.name, r.name); text(o.mood, m.word); for (const t of ['on', 'warn', 'ask'] as const) toggle(o.mood, t, m.tone === t); toggle(o.el, 'dimmed', !r.enabled); setSwitch(o.sw, r.enabled); toggle(o.el, 'sel', act.selected({ kind: 'rule', id: r.id })); const x = act.s.rules[r.place]; attr(o.el, 'title', `${x ? sentence(x) : ''}${m.line ? `\n${m.line}` : ''}\nDrag up or down: the higher rule wins`); });
  const sort = sortable(list, (ids) => { if (orderOf(act.s, ids)) act.order({ type: 'ruleOrder', ids }); }, (id) => { act.select({ kind: 'rule', id }); cue('select'); });
  return { el, edit, update: (s) => { if (!sort.busy()) rows.set(q.rulesNow(s)); show(none, !s.rules.length); show(load, !s.rules.length); text(edit, s.rules.length ? 'Open the rule book' : 'Write a rule'); } };
}

/** Questions from rules that ask first. */
export function askCards(act: Interact, box: HTMLElement): (s: SimState) => void {
  type A = SimState['ruleAsks'][number]; type R = { el: HTMLElement; title: HTMLElement; time: HTMLElement; what: HTMLElement; bar: HTMLElement };
  const rows = new Rows<A, R>(box, (a) => String(a.id), (a) => { const id = a.id, bar = h('i'), r: R = { el: h('div', 'panel card askcard'), title: h('h3', 'grow'), time: h('span', 'mono'), what: h('p'), bar }; const ans = (yes: boolean) => (): void => { act.order({ type: 'ruleAnswer', ask: id, yes }); }; r.el.append(h('div', 'row', r.title, r.time), r.what, h('div', 'bar', bar), h('div', 'acts', button('Yes', 'go', ans(true)), button('No', '', ans(false)), button('See the rule', 'quiet', () => { const x = act.s.ruleAsks.find((y) => y.id === id); if (x) act.openRule(x.rule); }))); r.el.addEventListener('pointerenter', () => { act.game.ui.hover = act.s.ruleAsks.find((y) => y.id === id)?.ref ?? null; }); r.el.addEventListener('pointerleave', () => { act.game.ui.hover = null; }); return r; },
    (r, a) => { const s = act.s, left = Math.max(0, a.until - s.time), name = s.rules.find((x) => x.id === a.rule)?.name ?? 'A rule'; text(r.title, `Rule ${placeOf(s, a.rule)} asks: ${a.text}?`); text(r.time, `${Math.ceil(left)} s`); text(r.what, `${name}. No answer means no.`); r.bar.style.width = `${(left / RULES.ask) * 100}%`; });
  return (s) => rows.set(s.ruleAsks);
}

type BR = { el: HTMLElement; n: HTMLElement; body: HTMLElement; mood: HTMLElement; sw: HTMLButtonElement };
const GAP: Record<Slot['part'], string> = { scope: 'Who is the rule about?', when: 'When does it start?', then: 'What should happen?', if: '' };

/** The whole book over the table: the list on the left, one rule as a sentence to press on the right. */
export class RuleBook {
  readonly el = h('div', 'modal book'); isOpen = false; private was = false; private draft: Draft | null = null; private slot: Slot | null = null; private args = false; private kept: Draft | null = null; private said = '';
  private list = h('div', 'rlist big'); private pane = h('div', 'edit'); private head = h('div', 'row'); private load: HTMLButtonElement; private count = h('span', 'dim grow'); private sort: { busy: () => boolean }; private rows: Rows<RuleNow, BR>; private keys = (e: KeyboardEvent): void => this.key(e); private nameIn = h('input');
  constructor(private act: Interact, root: HTMLElement) {
    this.load = button('Load the starter book', '', () => { act.orders(starterOrders(act.s)); this.said = ''; this.draw(); }); const fresh = button('Write a new rule', 'go', () => this.write());
    this.head.append(h('h2', '', 'Standing rules'), this.count, this.load, fresh, button('Close', '', () => this.close())); this.head.lastElementChild!.append(h('kbd', '', 'Esc'));
    this.rows = new Rows(this.list, (r) => String(r.id), (r) => { const id = r.id, o: BR = { el: h('div', 'rrow'), n: h('b', 'mono'), body: h('div', 'rbody'), mood: h('div', 'rmood'), sw: toggleButton(() => { const x = act.s.rules.find((y) => y.id === id); if (x && act.order({ type: 'ruleSwitch', rule: id, on: !x.enabled }).ok && this.draft?.id === id) this.draft.enabled = !this.draft.enabled; this.draw(); }) }; o.el.dataset.rule = String(id); o.el.append(o.n, h('div', '', o.body, o.mood), o.sw); return o; },
      (o, r) => { const x = act.s.rules[r.place]!, m = moodOf(r), key = r.name + sentence(x); text(o.n, String(r.place + 1)); if (o.body.dataset.k !== key) { o.body.dataset.k = key; o.body.replaceChildren(h('b', '', r.name), h('span', '', sentence(x))); } text(o.mood, m.line); show(o.mood, !!m.line); for (const t of ['on', 'warn', 'ask'] as const) toggle(o.mood, t, m.tone === t); toggle(o.el, 'dimmed', !r.enabled); toggle(o.el, 'sel', this.draft?.id === r.id); setSwitch(o.sw, r.enabled); attr(o.el, 'title', sentence(x)); });
    this.sort = sortable(this.list, (ids) => { if (orderOf(act.s, ids)) act.order({ type: 'ruleOrder', ids }); if (this.draft?.id != null) this.draft.index = placeOf(act.s, this.draft.id) - 1; this.draw(); }, (id) => this.edit(id));
    this.nameIn.maxLength = RULES.nameLength; this.nameIn.addEventListener('input', () => { if (this.draft) { this.draft.name = this.nameIn.value; this.check(); } });
    this.el.append(h('div', 'panel', this.head, h('div', 'cols', h('div', 'left', h('p', 'dim hint', 'The higher rule wins. Drag a rule up or down, with a finger by its number.'), this.list), this.pane))); this.el.hidden = true; root.append(this.el);
    this.el.addEventListener('pointerdown', (e) => { e.stopPropagation(); if (e.target === this.el) this.close(); }); for (const k of ['wheel', 'dblclick', 'contextmenu'] as const) this.el.addEventListener(k, (e) => e.stopPropagation());
  }
  /** Time stands still while the book is open. A half written rule waits for the next visit. */
  open(id: number | null): void {
    const g = this.act.game; if (!this.isOpen) { this.isOpen = true; this.was = g.paused; g.paused = true; this.act.menu = null; this.el.hidden = false; addEventListener('keydown', this.keys, true); cue('open'); this.said = ''; }
    if (id !== null) this.edit(id); else if (!this.draft && this.kept) { this.draft = this.kept; this.kept = null; this.slot = gapOf(this.draft); this.args = false; } else if (!this.act.s.rules.length && !this.draft) { this.write(); return; } this.draw();
  }
  close(): void { if (!this.isOpen) return; const d = this.draft; this.kept = d && d.id === null && d.scope ? d : null; this.draft = null; this.isOpen = false; this.el.hidden = true; this.act.game.paused = this.was; removeEventListener('keydown', this.keys, true); cue('tap'); }
  /** The page has the keyboard for itself while it is open, so letters in a name do not steer the ship. */
  private key(e: KeyboardEvent): void {
    const typing = e.target === this.nameIn; if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); this.close(); return; } if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); e.stopImmediatePropagation(); this.act.key(e); this.draft = null; this.draw(); return; }
    if (e.key === 'Enter' && typing) { e.preventDefault(); this.save(); } if (e.key !== 'Tab' && e.key !== 'Enter' && e.key !== ' ') e.stopImmediatePropagation(); else e.stopPropagation();
  }
  private write(): void { this.draft = this.kept ?? blank(this.act.s); this.kept = null; this.slot = gapOf(this.draft); this.args = false; this.said = ''; this.draw(); }
  private edit(id: number): void { const r = this.act.s.rules.find((x) => x.id === id); if (!r) return; this.draft = draftOf(this.act.s, r, id); this.slot = null; this.args = false; this.said = ''; this.draw(); }
  private save(): void {
    const d = this.draft, s = this.act.s, def = d && defFrom(s, d); if (!d || !def) return; const was = new Set(s.rules.map((r) => r.id)); if (!this.act.orders(saveOrders(s, d, def))) return;
    const id = d.id ?? this.act.s.rules.find((r) => !was.has(r.id))?.id ?? 0; this.draft = null; this.kept = null; this.said = `In the book as rule ${placeOf(this.act.s, id)}. ${sentence(def)}`; this.draw(); this.rows.get(String(id))?.el.scrollIntoView({ block: 'nearest' });
  }
  update(s: SimState): void { if (this.isOpen && s.outcome) this.close(); if (this.isOpen && !this.sort.busy()) this.fill(s); }
  private fill(s: SimState): void { this.rows.set(q.rulesNow(s)); toggle(this.list, 'many', s.rules.length > 10); const on = s.rules.filter((r) => r.enabled).length, cap = s.ruleLoad.capacity; text(this.count, s.rules.length ? `${on} on. The operations teams can follow ${cap}.` : ''); toggle(this.count, 'warn', on > cap); const left = starterLeft(s).length; show(this.load, left > 0 && s.rules.length + left <= RULES.most); text(this.load, left === 8 ? 'Load the starter book' : `Add ${left} starter ${left === 1 ? 'rule' : 'rules'}`); }

  // ---- drawing ---------------------------------------------------------------------------------

  private draw(): void { this.fill(this.act.s); toggle(this.el, 'editing', !!this.draft); if (this.draft) this.drawEditor(this.draft); else this.drawIdle(); }
  private drawIdle(): void {
    const s = this.act.s, all = q.ruleConflicts(s), say = (t: string, cls = ''): HTMLElement => h('p', cls, t); this.pane.replaceChildren();
    if (this.said) this.pane.append(h('div', 'saved', h('b', '', this.said), h('div', 'acts', button('Back to the watch', 'go', () => this.close()), button('Write another', '', () => this.write())))); else this.pane.append(say(s.rules.length ? 'Press a rule to change it, or write a new one.' : 'The book is empty.', 'lead'));
    if (all.length) this.pane.append(h('div', 'cap', 'Where rules get in each other\'s way'), ...all.slice(0, 8).map((c) => say(numbered(s.rules, c.text) + '.', c.level === 'warn' ? 'warnline' : 'noteline'))); else if (s.rules.length > 1) this.pane.append(say('No two rules get in each other\'s way.', 'dim'));
  }
  private same = (a: Slot | null, b: Slot): boolean => !!a && a.part === b.part && (!('i' in a) || !('i' in b) || a.i === b.i);
  private go(slot: Slot | null, args = false): void { this.slot = slot; this.args = args; cue('tap'); this.draw(); }
  private drawEditor(d: Draft): void {
    const s = this.act.s, whole = !gapOf(d), line = h('div', 'sentence'); let first = true;
    for (const t of tokens(d)) {
      if (t.t === 'text') { const p = /^[,.]/.test(t.s) ? line.lastChild : null; if (p instanceof HTMLElement) { const w = h('span', 'nowrap'); p.replaceWith(w); w.append(p, t.s.charAt(0)); line.append(t.s.slice(1)); } else line.append(t.s); if (t.s.trim()) first = false; continue; } const here = this.same(this.slot, t.slot), up = first ? t.s.charAt(0).toUpperCase() + t.s.slice(1) : t.s; first = false;
      const lead = /^\s/.test(up) ? ' ' : '', tail = /\s$/.test(up) ? ' ' : '', b = button(up.trim(), `word ${t.t}${here && (t.t !== 'arg' || this.args) ? ' here' : ''}`, () => this.go(t.slot, t.t === 'arg')); if (!up.trim()) { line.append(up); continue; } if (lead) line.append(lead); line.append(b); if (tail) line.append(tail);
      // Extra parts can be taken out again, right where they stand.
      if (t.t !== 'empty' && ((t.slot.part === 'if') || (t.slot.part === 'then' && d.then.length > 1)) && this.lastOf(d, t)) { const slot = t.slot; line.append(button('×', 'drop', () => { (slot.part === 'if' ? d.ifs : d.then).splice(slot.i, 1); this.go(null); }, 'Take this out')); }
    }
    const extra = h('div', 'acts extra'); if (whole) {
      const add = (not: boolean) => (): void => { this.adding = not; this.go({ part: 'if', i: d.ifs.length }); };
      if (d.ifs.length < RULES.mostIfs) extra.append(button('+ unless …', '', add(true), 'Leave it alone when something else is so'), button('+ only if …', '', add(false), 'Do it only when something else is so as well')); if (d.then.length < RULES.mostThens) extra.append(button('+ if that cannot be done …', '', () => this.go({ part: 'then', i: d.then.length }), 'What to try next'));
      const ask = button('Ask me first', '', () => { d.ask = !d.ask; this.go(this.slot, this.args); }, 'Puts a card with yes and no on the table before it acts'); attr(ask, 'aria-pressed', String(d.ask)); extra.append(ask);
    }
    const pal = this.slot ? (this.args ? this.settings(d, this.slot) : this.palette(d, this.slot)) : null, foot = h('div', 'foot'), out = h('div', 'checks'); this.out = out;
    if (whole) {
      this.nameIn.value = d.name; this.nameIn.placeholder = nameFor(s, d); this.nameIn.setAttribute('aria-label', 'Name of the rule'); this.saveB = button(d.id === null ? 'Put it in the book' : 'Save the change', 'go', () => this.save()); const last = s.rules.length - (d.id === null ? 0 : 1), move = (by: number): void => { d.index = Math.max(0, Math.min(last, d.index + by)); this.go(this.slot, this.args); };
      foot.append(this.saveB, button('Cancel', 'quiet', () => { this.draft = null; this.go(null); }), h('span', 'grow'), h('span', 'dim', 'Place'), button('▲', '', () => move(-1), 'Higher: it wins more often'), h('b', 'mono', String(Math.min(d.index, last) + 1)), button('▼', '', () => move(1), 'Lower'), ...(d.id === null ? [] : [holdButton('Delete', 'danger', () => { this.act.order({ type: 'ruleDelete', rule: d.id! }); this.draft = null; this.said = ''; this.draw(); })]));
    } else { foot.append(button('Cancel', 'quiet', () => { this.draft = null; this.go(null); })); this.saveB = null; }
    this.pane.replaceChildren(line, extra, ...(pal ? [pal] : []), out, ...(whole ? [h('div', 'namerow', h('span', 'dim', 'Name'), this.nameIn, h('span', 'dim', 'made up for you, change it if you like'))] : []), foot); this.check();
  }
  private adding = false; private out: HTMLElement | null = null; private saveB: HTMLButtonElement | null = null;
  private lastOf(d: Draft, t: { slot: Slot; s: string }): boolean { const mine = tokens(d).filter((x) => x.t !== 'text' && this.same(x.slot, t.slot)); const l = mine[mine.length - 1]; return !!l && l.s === t.s && (l as { arg?: string }).arg === (t as { arg?: string }).arg; }

  private palette(d: Draft, slot: Slot): HTMLElement {
    const s = this.act.s, now = chipAt(d, slot), tiles = tilesFor(s, slot, slot.part === 'scope' ? null : aboutOf(d.scope)), box = h('div', 'palette'), groups = new Map<string, HTMLElement>();
    box.append(h('div', 'ask-line', slot.part === 'if' ? ((now?.not ?? this.adding) ? 'Unless …' : 'Only if …') : slot.part === 'then' && slot.i ? 'And if that cannot be done?' : GAP[slot.part]));
    for (const t of tiles) {
      let g = groups.get(t.group); if (!g) { g = h('div', 'tiles'); groups.set(t.group, g); box.append(h('div', 'group', h('span', 'cap', t.group), g)); }
      const b = button(t.label, 'tile', () => { setChip(d, slot, { kind: t.chip.kind, args: isTile(t, now) && t.more ? { ...now!.args } : { ...t.chip.args }, ...(slot.part === 'if' && (now?.not ?? this.adding) ? { not: true } : {}) }); cue('press'); if (t.more) this.go(slot, true); else this.next(); }, t.hint ?? ''); attr(b, 'aria-pressed', String(isTile(t, now))); g.append(b);
    }
    // A blank page is the hardest one, so there are finished rules to begin with.
    const left = slot.part === 'scope' && d.id === null && !d.when ? starterLeft(s) : []; if (left.length) box.append(h('div', 'group', h('span', 'cap', 'Or start from one of these'), h('div', 'starts', ...left.map((r) => button(sentence(r), 'tile', () => { this.draft = { ...draftOf(s, r, null), enabled: true }; this.go(null); })))));
    return box;
  }
  private next(): void { const d = this.draft!; this.go(gapOf(d)); }
  private settings(d: Draft, slot: Slot): HTMLElement {
    const s = this.act.s, w = wordAt(d, slot), c = chipAt(d, slot), box = h('div', 'palette'); if (!w || !c) return box; const guided = !!gapOf(d); box.append(h('div', 'ask-line', w.args.length > 1 ? w.label : `${w.label} …`)); if (w.hint) box.append(h('p', 'dim', w.hint));
    const put = (a: RuleArg, v: number | string, last: boolean): void => { c.args[a.name] = v; cue('notch'); if (last && guided) this.next(); else this.go(slot, true); };
    w.args.forEach((a, i) => {
      const last = i === w.args.length - 1, row = h('div', 'tiles'), v = c.args[a.name];
      if (a.type === 'number') { const step = (k: number): void => { c.args[a.name] = Math.max(a.min, Math.min(a.max, Number(v) + k * a.step)); this.go(slot, true); }; row.append(button('−', 'step', () => step(-1)), h('b', 'mono value', `${v}${a.unit === '%' || a.unit === '°' ? a.unit : a.unit ? ' ' + a.unit : ''}`), button('+', 'step', () => step(1)), h('span', 'gap')); for (const x of quick(a)) { const b = button(String(x), 'tile', () => put(a, x, last)); attr(b, 'aria-pressed', String(x === v)); row.append(b); } }
      else for (const o of q.optionsOf(s, a)) { const b = button(o.label, 'tile', () => put(a, o.id, last)); attr(b, 'aria-pressed', String(o.id === v)); row.append(b); }
      box.append(h('div', 'group', h('span', 'cap', a.label), row));
    });
    box.append(h('div', 'acts', button(guided ? 'Next' : 'Done', 'go', () => this.next()))); return box;
  }
  /** What the crew thinks of it: why it cannot be, what it would fight with, and what it would do this moment. */
  private check(): void {
    const d = this.draft, out = this.out; if (!d || !out) return; const s = this.act.s, def: RuleDef | null = defFrom(s, d); out.replaceChildren(); if (!def) return;
    const bad = q.ruleRefusal(s, def); if (this.saveB) toggle(this.saveB, 'off', !!bad); if (bad) { out.append(h('p', 'badline', bad.text + '.')); return; }
    const me = d.id ?? NEW, book = bookWith(s, d, def), all = q.ruleConflicts(s, book), mine = all.filter((c) => c.rules.includes(me) || (c.kind === 'load' && d.id === null)); for (const c of mine.slice(0, 4)) {
      const top = c.rules[0] !== me && (c.kind === 'fight' || c.kind === 'never') ? book.findIndex((r) => r.id === c.rules[0]) : -1; out.append(h('p', c.level === 'warn' ? 'warnline' : 'noteline', numbered(book, c.text) + '. ', top >= 0 ? button('Put this one above', '', () => { d.index = top; this.go(this.slot, this.args); }) : null));
    }
    const now = def.enabled ? q.ruleTry(s, def, d.id ?? 0) : [], event = /./.test(def.when.kind) && !!wordAt(d, { part: 'when' })?.event; out.append(h('div', 'cap', 'At this moment it would')); if (!now.length) out.append(h('p', 'dim', !def.enabled ? 'Do nothing. It is switched off.' : event ? 'Wait. It starts the next time this happens.' : 'Do nothing. Nobody fits right now.'));
    for (const x of now.slice(0, 5)) out.append(h('p', x.ok ? '' : 'noteline', x.ok ? x.text + '.' : `Not manage it for ${x.name}. ${numbered(book, x.text)}.`)); if (now.length > 5) out.append(h('p', 'dim', `And ${now.length - 5} more.`));
  }
}
