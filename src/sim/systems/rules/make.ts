/** Rules as written: choices for an editor, checks with plain reasons, and the rule as one sentence. */
import { reason } from '../../core/log.ts';
import { isNumber } from '../../core/orders.ts';
import { hasSpot } from '../../core/state.ts';
import { AIRFRAMES } from '../../data/airframes.ts';
import { COMPS, SPOTS } from '../../data/layout.ts';
import { ACTIONS, CONDITIONS, RULES, SCOPES, TRIGGERS, type Choice, type ChoiceSource, type RuleArg, type RuleWord, type RuleWords } from '../../data/rules.ts';
import type { Reason, Rule, RuleChip, RuleDef, SimState } from '../../types.ts';
import { roomName, SCOPE_KIND } from './subjects.ts';

export const freshRule = (id: number, def: RuleDef): Rule =>
  ({ ...(JSON.parse(JSON.stringify(def)) as RuleDef), id, fired: 0, lastFired: null, overridden: 0, latched: [], primed: false, tasks: [], holds: [], restUntil: 0, rests: 0, restWhy: null });
/** Only what the player wrote. */
export const defOf = (r: RuleDef): RuleDef => ({ name: r.name, enabled: r.enabled, scope: r.scope, when: r.when, ifs: r.ifs, then: r.then, cooldown: r.cooldown, ...(r.ask ? { ask: true } : {}) });

const low = (t: string): string => t.charAt(0).toLowerCase() + t.slice(1), cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const LOADOUTS: Choice[] = Object.values(AIRFRAMES).flatMap((a) => a.loadouts).filter((l, i, all) => all.findIndex((o) => o.id === l.id) === i).map((l) => ({ id: l.id, label: l.name }));
const TYPES: Choice[] = Object.entries(AIRFRAMES).map(([id, a]) => ({ id, label: a.name })), ROOMS: Choice[] = COMPS.map((c) => ({ id: c.id, label: c.name }));
const PLACES: Choice[] = SPOTS.filter((p) => p.kind === 'park' || p.kind === 'bay' || p.kind === 'heavy').map((p) => ({ id: p.id, label: p.name }));
/** What a list argument can be on this watch. */
export function ruleChoices(s: SimState, from: ChoiceSource): Choice[] {
  switch (from) { case 'types': return TYPES; case 'loadouts': return LOADOUTS; case 'comps': return ROOMS; case 'spots': return PLACES; case 'tails': return s.drones.filter((d) => d.place.kind !== 'gone').map((d) => ({ id: d.tail, label: d.tail })); }
}
export const optionsOf = (s: SimState, a: RuleArg): Choice[] => (a.type === 'choice' ? a.options : a.type === 'list' ? ruleChoices(s, a.from) : []);
/** A word with its usual settings, for a new chip in the editor. */
export function newChip(s: SimState, words: RuleWords, kind: string): RuleChip {
  const args: RuleChip['args'] = {}; for (const a of words[kind]?.args ?? []) args[a.name] = a.type === 'list' && !optionsOf(s, a).some((o) => o.id === a.def) ? optionsOf(s, a)[0]?.id ?? '' : a.def; return { kind, args };
}

function chipRefusal(s: SimState, words: RuleWords, c: RuleChip | null | undefined, what: string): Reason | null {
  const w = c && typeof c === 'object' && typeof c.kind === 'string' && Object.hasOwn(words, c.kind) ? words[c.kind]! : null; if (!w || !c) return reason('badWord', `The rule needs ${/^[aeiou]/.test(what) ? 'an' : 'a'} ${what} the crew knows`);
  if (!c.args || typeof c.args !== 'object') return reason('badArgs', `"${w.label}" is not filled in`);
  for (const a of w.args) {
    const v = c.args[a.name];
    if (a.type === 'number') { if (!isNumber(v)) return reason('badNumber', `"${w.label}" needs a number for ${a.label}`); if (v < a.min || v > a.max) return reason('range', `"${w.label}": ${a.label} goes from ${a.min} to ${a.max}`, [], { actual: v, limit: v < a.min ? a.min : a.max }); }
    // A tail number of an airframe that is gone, or not here yet, is allowed. The rule waits for it.
    else if (a.type === 'list' && a.from === 'tails') { if (typeof v !== 'string' || !v || v.length > 12) return reason('badChoice', `"${w.label}" needs a tail number`); }
    else if (!optionsOf(s, a).some((o) => o.id === v)) return reason('badChoice', `"${w.label}" needs a ${a.label} from the list`);
  }
  return null;
}
/** Why this rule cannot go into the book, or null. */
export function ruleRefusal(s: SimState, def: RuleDef): Reason | null {
  if (!def || typeof def !== 'object' || typeof def.name !== 'string' || !def.name.trim()) return reason('noName', 'Give the rule a name'); if (def.name.trim().length > RULES.nameLength) return reason('longName', `Keep the name under ${RULES.nameLength} letters`, [], { actual: def.name.trim().length, limit: RULES.nameLength });
  const scope = chipRefusal(s, SCOPES, def.scope, 'subject'); if (scope) return scope; const when = chipRefusal(s, TRIGGERS, def.when, 'trigger'); if (when) return when;
  const kind = SCOPE_KIND[def.scope.kind]!, about = (w: RuleWord): Reason | null => (w.about.includes(kind) ? null : reason('mismatch', `"${w.label}" makes no sense for ${low(SCOPES[def.scope.kind]!.label)}`));
  const t = about(TRIGGERS[def.when.kind]!); if (t) return t; if (def.when.not || def.scope.not) return reason('noNot', 'Only conditions can be turned round');
  if (!Array.isArray(def.ifs) || def.ifs.length > RULES.mostIfs) return reason('manyIfs', `A rule has at most ${RULES.mostIfs} conditions`, [], { limit: RULES.mostIfs });
  for (const c of def.ifs) { const r = chipRefusal(s, CONDITIONS, c, 'condition') ?? about(CONDITIONS[c.kind]!); if (r) return r; }
  if (!Array.isArray(def.then) || !def.then.length) return reason('noAction', 'The rule does nothing yet. Give it an action'); if (def.then.length > RULES.mostThens) return reason('manyThens', `A rule tries at most ${RULES.mostThens} actions`, [], { limit: RULES.mostThens });
  for (const c of def.then) { const r = chipRefusal(s, ACTIONS, c, 'action') ?? about(ACTIONS[c.kind]!); if (r) return r; if (c.not) return reason('noNot', 'Only conditions can be turned round'); if (c.kind === 'spot' && !hasSpot(String(c.args['spot']))) return reason('noSpot', 'There is no such spot'); }
  if (!isNumber(def.cooldown) || def.cooldown < 0 || def.cooldown > RULES.cooldownMost) return reason('range', `The pause between two goes is 0 to ${RULES.cooldownMost} seconds`, [], { limit: RULES.cooldownMost }); return null;
}
/** Known words with known arguments only, so nothing strange gets into a save. */
export function tidy(def: RuleDef): RuleDef {
  const chip = (words: RuleWords, c: RuleChip): RuleChip => ({ kind: c.kind, ...(c.not ? { not: true } : {}), args: Object.fromEntries(words[c.kind]!.args.map((a) => [a.name, c.args[a.name]!])) });
  return { name: def.name.trim(), enabled: !!def.enabled, scope: chip(SCOPES, def.scope), when: chip(TRIGGERS, def.when), ifs: def.ifs.map((c) => chip(CONDITIONS, c)), then: def.then.map((c) => chip(ACTIONS, c)), cooldown: def.cooldown, ...(def.ask ? { ask: true } : {}) };
}

// ---------------------------------------------------------------- in words

const MANY: Record<string, string> = { notch: 'notches' };
function argText(a: RuleArg | undefined, v: number | string | undefined): string {
  if (!a || v === undefined) return '?'; if (a.type === 'number') return String(v); if (a.type === 'choice') return a.options.find((o) => o.id === v)?.label ?? String(v);
  if (a.from === 'comps') return ROOMS.some((r) => r.id === v) ? `the ${roomName(String(v))}` : String(v); if (a.from === 'tails') return String(v) || '?';
  const o = (a.from === 'types' ? TYPES : a.from === 'loadouts' ? LOADOUTS : PLACES).find((c) => c.id === v); return o ? (a.from === 'spots' ? o.label : o.id === 'strike' ? 'strike drone' : low(o.label)) : String(v);
}
export function chipText(words: RuleWords, c: RuleChip): string {
  const w = words[c.kind]; if (!w) return c.kind; let say = w.say;
  if (c.not) say = w.not ?? (/ (is|are) /.test(say) ? say.replace(/ (is|are) /, ' $1 not ') : `not so that ${say}`);
  return say.replace(/\{(\w+)(?:\|(\w+))?\}/g, (_m, name: string, unit?: string) => { const v = c.args[name], t = argText(w.args.find((a) => a.name === name), v); return unit ? `${t} ${Number(v) === 1 ? unit : MANY[unit] ?? `${unit}s`}` : t; });
}
/** The whole rule as one sentence anybody can read. */
export function ruleSentence(def: RuleDef): string {
  const w = TRIGGERS[def.when.kind], when = chipText(TRIGGERS, def.when), head = w?.whole ? when : `When ${chipText(SCOPES, def.scope)} ${when}`, ifs = def.ifs.map((c) => chipText(CONDITIONS, c));
  const thens = def.then.map((c) => chipText(ACTIONS, c)); return cap(`${head}${ifs.length ? `, and if ${ifs.join(' and ')}` : ''}: ${def.ask ? 'ask you, then ' : ''}${thens.join('. If that cannot be done, ')}.`);
}
