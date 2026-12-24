import type { Order, OrderSource, Ref, Rule, RuleChip, RuleDef, SimState } from '../../sim/index.ts';
import { q } from '../../sim/index.ts';
import { ACTIONS, CONDITIONS, RULES, SCOPES, STARTER_RULES, TRIGGERS, type RuleArg, type RuleWord, type RuleWords, type SubjectKind } from '../../sim/data/rules.ts';

/**
 * Standing rules as the player reads and writes them, without any page around it. A rule is one
 * sentence: when somebody does something, do this, or else that, unless something else is so.
 */
export type Slot = { part: 'scope' } | { part: 'when' } | { part: 'if'; i: number } | { part: 'then'; i: number };
/** A rule on its way: any part may still be missing. An empty name means one is made up. */
export interface Draft { id: number | null; name: string; enabled: boolean; scope: RuleChip | null; when: RuleChip | null; ifs: RuleChip[]; then: RuleChip[]; cooldown: number; ask: boolean; index: number }
export type Token = { t: 'text'; s: string } | { t: 'word' | 'empty'; s: string; slot: Slot } | { t: 'arg'; s: string; slot: Slot; arg: string };
type Loose = Pick<RuleDef, 'ifs' | 'then'> & { scope: RuleChip | null; when: RuleChip | null; ask?: boolean };

export const wordsOf = (p: Slot['part']): RuleWords => (p === 'scope' ? SCOPES : p === 'when' ? TRIGGERS : p === 'if' ? CONDITIONS : ACTIONS);
export const chipAt = (d: Loose, s: Slot): RuleChip | null => (s.part === 'scope' ? d.scope : s.part === 'when' ? d.when : (s.part === 'if' ? d.ifs : d.then)[s.i] ?? null);
export const wordAt = (d: Loose, s: Slot): RuleWord | null => { const c = chipAt(d, s); return c ? wordsOf(s.part)[c.kind] ?? null : null; };
export const aboutOf = (scope: RuleChip | null): SubjectKind | null => (scope ? SCOPES[scope.kind]?.about[0] ?? null : null);
const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

/** One chip as pieces: its words, and each setting by itself. Conditions always read the positive way, "unless" does the turning. */
function pieces(slot: Slot, c: RuleChip): Token[] {
  const w = wordsOf(slot.part)[c.kind]; if (!w) return [{ t: 'word', s: c.kind, slot }];
  return w.say.split(/(\{\w+(?:\|\w+)?\})/).filter(Boolean).map((p): Token => (p.startsWith('{') ? { t: 'arg', slot, arg: /\w+/.exec(p)![0], s: q.chipText({ x: { ...w, say: p } }, { kind: 'x', args: c.args }) } : { t: 'word', slot, s: p }));
}
/** The rule as one sentence in pieces that can be pressed. What is missing shows as a gap to fill. */
export function tokens(d: Loose): Token[] {
  const out: Token[] = [], say = (s: string): void => { out.push({ t: 'text', s }); }, put = (slot: Slot, empty: string): void => { const c = chipAt(d, slot); if (c) out.push(...pieces(slot, c)); else out.push({ t: 'empty', s: empty, slot }); };
  const only = d.ifs.map((c, i) => ({ c, i })).filter((x) => !x.c.not), not = d.ifs.map((c, i) => ({ c, i })).filter((x) => x.c.not);
  if (!(d.when && TRIGGERS[d.when.kind]?.whole)) { say('When '); put({ part: 'scope' }, 'who?'); say(' '); } put({ part: 'when' }, 'does what?');
  only.forEach((x) => { say(' and '); put({ part: 'if', i: x.i }, ''); }); say(d.ask ? ', ask me and then ' : ', ');
  if (!d.then.length) put({ part: 'then', i: 0 }, 'do what?'); d.then.forEach((_, i) => { if (i) say(', or if that cannot be done, '); put({ part: 'then', i }, ''); });
  not.forEach((x, k) => { say(k ? ' or ' : ', unless '); put({ part: 'if', i: x.i }, ''); }); say('.'); return out;
}
export const sentence = (d: Loose): string => cap(tokens(d).map((t) => t.s).join(''));

// ---------------------------------------------------------------- what can go into a gap

export interface Tile { label: string; group: string; chip: RuleChip; hint?: string; /** Has settings still to be looked at. */ more: boolean }
/** Words with one short list of settings: every setting is a tile, which saves a step and reads better than a gap. */
const FLAT = new Set(['type', 'domain', 'zone', 'go', 'charge', 'wings', 'intoWind', 'push', 'side', 'lights']);
/** Where the sentence with gaps says too little to choose by. */
const PLAIN: Record<string, string> = {
  'if:shots': 'it has … shots left', 'if:type': 'it is of one type', 'if:speed': 'she makes … knots', 'if:bus': 'a power line has … notches', 'if:stack': '… drones wait to land', 'if:placeFree': 'some places are free', 'if:teamFree': 'a team is free',
  'when:stackOf': 'has drones waiting to land', 'when:placeFree': 'finds a place free', 'when:every': 'every … seconds', 'when:liftThere': 'has a lift arrive',
  'then:spot': 'tow it to one spot', 'then:load': 'load it with …', 'then:speed': 'make … knots', 'then:bus': 'give a power line … notches', 'then:busFirst': 'put a power line first', 'then:lift': 'send a lift', 'then:bringIn': 'clear them to land, lowest battery first', 'then:team': 'send teams there',
};
export function tilesFor(s: SimState, slot: Slot, about: SubjectKind | null): Tile[] {
  const words = wordsOf(slot.part), out: Tile[] = [];
  for (const [kind, w] of Object.entries(words)) {
    if (slot.part !== 'scope' && about && !w.about.includes(about)) continue; const a = w.args[0], base = q.newChip(s, words, kind), group = slot.part === 'scope' && kind === 'type' ? 'Drones' : w.group;
    if (a && w.args.length === 1 && FLAT.has(kind) && !(slot.part === 'if' && kind === 'type')) { for (const o of q.optionsOf(s, a)) { const chip = { kind, args: { [a.name]: o.id } }; out.push({ label: slot.part === 'scope' ? cap(q.chipText(words, chip).replace(/^any /, '')) : q.chipText(words, chip), group, chip, more: false, ...(w.hint ? { hint: w.hint } : {}) }); } continue; }
    const gap = w.say.replace(/\{\w+(?:\|\w+)?\}/g, '…').replace(/…( …)+/g, '…'); out.push({ label: slot.part === 'scope' ? w.label : PLAIN[`${slot.part}:${kind}`] ?? gap, group, chip: base, more: w.args.length > 0, ...(w.hint ? { hint: w.hint } : {}) });
  }
  return out;
}
/** Is this the tile that stands in the sentence now? */
export const isTile = (t: Tile, c: RuleChip | null): boolean => !!c && c.kind === t.chip.kind && (t.more || Object.entries(t.chip.args).every(([k, v]) => c.args[k] === v));
const NICE: Record<string, number[]> = { '%': [10, 20, 25, 30, 40, 50, 60, 75, 90], s: [10, 30, 60, 120, 180, 300, 600], km: [1, 2, 3, 5, 8, 10, 15, 20], kn: [0, 5, 10, 12, 15, 20, 25, 30], '°': [1, 2, 3, 4, 5, 8, 10, 15] };
/** The numbers people reach for, so most settings are one press. */
export function quick(a: RuleArg): number[] {
  if (a.type !== 'number') return []; if (a.max > 100 && a.unit === '°') return [0, 45, 90, 135, 180, 225, 270, 315];
  const all = (a.max - a.min) / a.step + 1; return all <= 13 ? Array.from({ length: all }, (_, i) => a.min + i * a.step) : [...new Set([...(NICE[a.unit] ?? []), a.def])].filter((v) => v >= a.min && v <= a.max).sort((x, y) => x - y);
}

// ---------------------------------------------------------------- the draft

export const blank = (s: SimState): Draft => ({ id: null, name: '', enabled: true, scope: null, when: null, ifs: [], then: [], cooldown: 0, ask: false, index: s.rules.length });
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
export const draftOf = (s: SimState, r: RuleDef, id: number | null): Draft => ({ id, name: r.name, enabled: r.enabled, scope: copy(r.scope), when: copy(r.when), ifs: copy(r.ifs), then: copy(r.then), cooldown: r.cooldown, ask: !!r.ask, index: id === null ? s.rules.length : Math.max(0, s.rules.findIndex((x) => x.id === id)) });
/** The next gap to fill, null when the sentence is whole. */
export const gapOf = (d: Draft): Slot | null => (!d.scope ? { part: 'scope' } : !d.when ? { part: 'when' } : !d.then.length ? { part: 'then', i: 0 } : null);
/** Put a chip in place. A new subject takes along what still makes sense for it and drops the rest. */
export function setChip(d: Draft, slot: Slot, c: RuleChip): void {
  if (slot.part === 'scope') { d.scope = c; const k = aboutOf(c)!, fits = (w: RuleWords, x: RuleChip): boolean => !!w[x.kind]?.about.includes(k); if (d.when && !fits(TRIGGERS, d.when)) d.when = null; d.ifs = d.ifs.filter((x) => fits(CONDITIONS, x)); d.then = d.then.filter((x) => fits(ACTIONS, x)); }
  else if (slot.part === 'when') d.when = c; else if (slot.part === 'then') d.then[slot.i] = c; else { const not = d.ifs[slot.i]?.not ?? c.not; d.ifs[slot.i] = { kind: c.kind, args: c.args, ...(not ? { not: true } : {}) }; }
}
const SHORT: Record<string, string> = {
  batteryBelow: 'battery under {value}%', batteryAbove: 'charged to {value}%', spareBelow: '{seconds} s to spare', hullBelow: 'hull under {value}%', onStation: 'on station', stacked: 'in the stack', boltered: 'missed the wires', ready: 'ready to go', linkLost: 'link lost', linkBack: 'link back', empty: 'out of shots', workDone: 'work done', towWaits: 'tow waits',
  fire: 'fire', smoke: 'smoke over {value}%', water: 'water over {value}%', list: 'list over {degrees}°', heat: 'reactor at {value}%', capacitorBelow: 'capacitors under {value}%', stackOf: '{count} wait to land', onFinal: 'somebody lands', stripFoul: 'strip foul', stripClear: 'strip clear', placeFree: 'place free', liftThere: 'lift there', every: 'every {seconds} s', newContact: 'new', hostile: 'hostile', near: 'within {km} km', offered: 'offered', unmanned: 'nobody on it',
};
/** A name nobody has to type: who, when and what, as much of it as fits. */
export function nameFor(s: SimState, d: Pick<Draft, 'scope' | 'when' | 'then' | 'id'>): string {
  if (!d.scope || !d.when || !d.then[0]) return 'New rule'; const plain = ['drone', 'ship', 'comp'].includes(d.scope.kind), who = plain ? '' : cap(q.chipText(SCOPES, d.scope).replace(/^any /, '')), when = (SHORT[d.when.kind] ?? d.when.kind).replace(/\{(\w+)\}/g, (_m, k: string) => String(d.when!.args[k])), what = q.chipText(ACTIONS, d.then[0]).replace(/^clear them to land, lowest.*/, 'land them, lowest battery first').replace(' the nearest free', ' a free');
  const most = RULES.nameLength - 2, tries = [who ? `${who}, ${when}: ${what}` : `${cap(when)}: ${what}`, `${cap(when)}: ${what}`, who ? `${who}: ${what}` : cap(what), cap(what)], full = tries.find((t) => t.length <= most) ?? cap(what).slice(0, most).replace(/\s+\S*$/, ''), taken = (n: string): boolean => s.rules.some((r) => r.id !== d.id && r.name === n);
  let name = full; for (let i = 2; taken(name); i++) name = `${full} ${i}`; return name;
}
export const defFrom = (s: SimState, d: Draft): RuleDef | null => (gapOf(d) ? null : { name: d.name.trim() || nameFor(s, d), enabled: d.enabled, scope: d.scope!, when: d.when!, ifs: d.ifs, then: d.then, cooldown: d.cooldown, ...(d.ask ? { ask: true } : {}) });
/** Stands for a rule that has no place in the book yet. */
export const NEW = -1;
export function bookWith(s: SimState, d: Draft, def: RuleDef): (RuleDef & { id: number })[] { const out: (RuleDef & { id: number })[] = s.rules.filter((r) => r.id !== d.id); out.splice(Math.min(d.index, out.length), 0, { ...def, id: d.id ?? NEW }); return out; }
export function saveOrders(s: SimState, d: Draft, def: RuleDef): Order[] {
  if (d.id === null) return [{ type: 'ruleAdd', def, index: d.index }]; const ids = bookWith(s, d, def).map((r) => r.id), moved = ids.some((id, i) => s.rules[i]?.id !== id);
  return [{ type: 'ruleEdit', rule: d.id, def }, ...(moved ? [{ type: 'ruleOrder', ids } as Order] : [])];
}

// ---------------------------------------------------------------- the book

/** Rules are known by their place in the book. */
export const placeOf = (s: SimState, id: number): number => s.rules.findIndex((r) => r.id === id) + 1;
/** Rules named in a text get their number in front, so they can be found in the list. */
export const numbered = (book: readonly { name: string }[], t: string): string => book.reduce((x, r, i) => x.split(`"${r.name}"`).join(`${i + 1}. ${r.name}`), t);
export const starterLeft = (s: SimState): RuleDef[] => STARTER_RULES.filter((r) => !s.rules.some((x) => x.name === r.name));
export const starterOrders = (s: SimState): Order[] => starterLeft(s).map((def) => ({ type: 'ruleAdd', def }));
/** "Rule 3: When any drone ..., call it home." for whatever a rule has in its hands. */
export function ruleLine(s: SimState, ref: Ref): string { const r = ref.kind === 'rule' ? null : q.ruleDriving(s, ref); return r ? `Rule ${placeOf(s, r.id)}: ${sentence(r)}` : ''; }
/** "Rule 3, Keep her upright", empty for anybody else's order. */
export const ruleShort = (s: SimState, w: OrderSource | null): string => { const r = w?.by === 'rule' ? s.rules.find((x) => x.id === w.ruleId) : null; return r ? `Rule ${placeOf(s, r.id)}, ${r.name}` : ''; };
