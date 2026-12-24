/** Questions about the rules, for the editor and the table. None of them changes anything. */
import { hasSpot, spotDef } from '../../core/state.ts';
import { reason } from '../../core/log.ts';
import { AIRFRAMES } from '../../data/airframes.ts';
import { BUS_NAME } from '../../data/power.ts';
import { ACTIONS, RULES, SCOPES, TRIGGERS } from '../../data/rules.ts';
import { applyOrder } from '../../orders.ts';
import type { BusId, Reason, Ref, Rule, RuleChip, RuleDef, RuleTask, SimState } from '../../types.ts';
import { ACTION, byRule, yours } from './actions.ts';
import { chipText, ruleSentence } from './make.ts';
import { inScope, SCOPE_KIND, Subjects, type Subject } from './subjects.ts';
import { holds, TRIGGER } from './words.ts';

export type { Choice, RuleArg, RuleWord, RuleWords } from '../../data/rules.ts';
export { newChip, optionsOf, ruleChoices, ruleRefusal, ruleSentence, chipText } from './make.ts';

export type RuleMood = 'off' | 'resting' | 'asking' | 'acting' | 'overridden' | 'refused' | 'waiting' | 'ready';
export interface RuleTaskNow { ref: Ref; name: string; mood: 'done' | 'keeping' | 'asking' | 'overridden' | 'yours' | 'refused' | 'waiting' | 'open'; text: string; why: Reason | null; since: number; by: number | 'player' | null; next: number }
export interface RuleNow { id: number; place: number; name: string; enabled: boolean; mood: RuleMood; line: string; sentence: string; fired: number; lastFired: number | null; lastText: string | null; overridden: number; holds: Ref[]; tasks: RuleTaskNow[]; why: Reason | null }

const nameOf = (s: SimState, id: number): string => s.rules.find((r) => r.id === id)?.name ?? 'a rule that is gone';
function taskNow(s: SimState, r: Rule, t: RuleTask, view: Subjects): RuleTaskNow | null {
  const x = view.get(t.key); if (!x) return null; const act = t.act === null ? null : r.then[t.act], keep = !!act && !!ACTIONS[act.kind]!.keep, name = x.name.charAt(0).toUpperCase() + x.name.slice(1);
  const it = (mood: RuleTaskNow['mood'], text: string, by: RuleTaskNow['by'] = null): RuleTaskNow => ({ ref: x.ref, name: x.name, mood, text, why: t.why, since: t.over?.since ?? t.since, by, next: Math.max(0, t.next - s.time) });
  if (t.state === 'asked') return it('asking', `${name}: waits for your answer`); if (t.state === 'yielded') return it('yours', `${name}: left alone, you decided otherwise`, 'player');
  if (t.state === 'kept') return it(keep ? 'keeping' : 'done', `${name}: ${act ? chipText(ACTIONS, act) : 'done'}${keep ? '' : ', done'}`);
  if (t.over) return it('overridden', `${name}: overruled by ${t.over.by === 'player' ? 'you' : `"${nameOf(s, t.over.by)}"`}`, t.over.by);
  if (t.why) return it(t.waiting ? 'waiting' : 'refused', `${name}: ${t.why.text}`); return it('open', `${name}: about to`);
}
const ORDER: [RuleTaskNow['mood'], RuleMood][] = [['asking', 'asking'], ['overridden', 'overridden'], ['refused', 'refused'], ['keeping', 'acting'], ['open', 'acting']];
/** What a rule last did about one thing, and nobody else's deed. */
const deed = (s: SimState, r: Rule, k: RuleTask, within = Infinity): string | null => s.ruleLog.findLast((a) => a.rule === r.id && a.on === k.key && a.t >= k.since - 0.5 && s.time - a.t < within)?.text ?? null;
/** Every rule as it stands: what it does, what stops it, and who overrules it. In book order. */
export function rulesNow(s: SimState): RuleNow[] {
  const view = new Subjects(s);
  return s.rules.map((r, place) => {
    const pairs = r.enabled ? r.tasks.flatMap((k) => { const n = taskNow(s, r, k, view); return n ? [{ k, n }] : []; }) : [], tasks = pairs.map((p) => p.n), last = s.ruleLog.findLast((a) => a.rule === r.id), refs: Ref[] = [];
    for (const h of r.holds) { const [k, id] = h.key.split(':'); refs.push(k === 'bus' ? { kind: 'bus', id: id! } : k === 'door' ? { kind: 'door', id: id! } : k === 'spot' ? { kind: 'spot', id: id! } : k === 'team' ? { kind: 'team', id: Number(id) } : k === 'lift' ? { kind: 'lift', id: id! } : k === 'tasking' ? { kind: 'tasking', id: Number(id) } : id && id !== '0' ? { kind: 'drone', id: Number(id) } : { kind: 'ship', id: 0 }); }
    // The newest thing in its hands. It may have had nothing to order there, if the drone was on its way already.
    const work = (key: string): string => { const p = pairs.find((x) => x.k.key === key); return (p && (deed(s, r, p.k) ?? p.n.text.replace(/, done$/, ''))) ?? 'At work'; };
    // Waiting for its own conditions is what a rule does all day. Only being held up is worth a word.
    const held = tasks.find((t) => t.mood === 'waiting' && t.why?.code !== 'if'), main = !r.enabled ? null : ORDER.map(([m, as]) => ({ t: tasks.find((t) => t.mood === m), as })).find((v) => v.t);
    const mood: RuleMood = !r.enabled ? 'off' : r.restUntil > s.time ? 'resting' : main ? main.as : held ? 'waiting' : r.holds.length ? 'acting' : 'ready';
    const line = mood === 'off' ? 'Off' : mood === 'resting' ? `Stands down for ${Math.ceil(r.restUntil - s.time)} seconds. ${r.restWhy?.text ?? ''}` : main ? (main.as === 'acting' ? deed(s, r, pairs.find((p) => p.n === main.t)!.k, 60) : null) ?? main.t!.text : held ? held.text : mood === 'acting' ? work(r.holds.at(-1)!.task) : 'Nothing to do';
    return { id: r.id, place, name: r.name, enabled: r.enabled, mood, line, sentence: ruleSentence(r), fired: r.fired, lastFired: r.lastFired, lastText: last?.text ?? null, overridden: r.overridden, holds: refs, tasks, why: r.restUntil > s.time ? r.restWhy : (main?.t ?? held)?.why ?? null };
  });
}

/** The rule that drives a thing at this moment, null when it is the player, the crew or nobody. */
export function ruleDriving(s: SimState, ref: Ref): Rule | null {
  const id = String(ref.id), hold = (...keys: string[]): Rule | null => s.rules.find((r) => r.holds.some((h) => keys.includes(h.key))) ?? null, by = (c: { by: string; ruleId?: number } | null | undefined): Rule | null => (c?.by === 'rule' ? s.rules.find((r) => r.id === c.ruleId) ?? null : null);
  switch (ref.kind) {
    case 'drone': return hold(...['trip', 'mission', 'clear', 'launch', 'charge', 'wings'].map((k) => `${k}:${id}`)) ?? by(s.drones.find((d) => d.id === ref.id)?.cause);
    case 'bus': return hold(`bus:${id}`); case 'spot': return hold(`spot:${id}`); case 'door': return hold(`door:${id}`) ?? by(s.doors.find((d) => d.id === id)?.cause); case 'team': return by(s.teams.find((t) => t.id === ref.id)?.taskSource);
    case 'lift': return hold(`lift:${id}`); case 'tasking': return hold(`tasking:${id}`); case 'ship': return hold('heading', 'speed'); case 'rule': return s.rules.find((r) => r.id === ref.id) ?? null; default: return null;
  }
}

// ---------------------------------------------------------------- quarrels seen in advance

export interface RuleConflict { kind: 'fight' | 'never' | 'loop' | 'trap' | 'crowd' | 'nobody' | 'load'; level: 'warn' | 'note'; rules: number[]; text: string; refs: Ref[] }
type Book = (RuleDef & { id: number })[];
const N = (c: RuleChip, k: string): number => Number(c.args[k]);

/** What an action takes hold of, as far as the words alone tell. */
function wishes(c: RuleChip): { key: string; value: string; what: string }[] {
  const g = String(c.args['group'] ?? ''), one = (key: string, value: string, what: string): { key: string; value: string; what: string }[] => [{ key, value, what }];
  switch (c.kind) {
    case 'land': return one('drone clear', 'land', 'the landing'); case 'hold': return one('drone clear', 'hold', 'the landing'); case 'go': return one('drone trip', g, `where the drone goes`); case 'spot': return one('drone trip', String(c.args['spot']), 'where the drone goes');
    case 'stage': case 'launch': return [...one('drone trip', 'launch', 'where the drone goes'), ...(c.kind === 'launch' ? one('drone launch', 'go', 'the launch') : [])]; case 'keepDown': return one('drone launch', 'down', 'the launch');
    case 'load': return one('drone trip', `load ${c.args['loadout']}`, 'the drone'); case 'repair': return one('drone trip', 'repair', 'the drone'); case 'charge': return one('drone charge', String(c.args['rate']), 'its charge'); case 'wings': return one('drone wings', String(c.args['to']), 'its wings');
    case 'front': return one('stack', 'front', 'the order of the stack'); case 'sortStack': return one('stack', 'battery', 'the order of the stack'); case 'bringIn': return [...one('stack', 'battery', 'the order of the stack'), ...one('drone clear', 'land', 'the landing')];
    case 'intoWind': return one('heading', `wind ${c.args['for']}`, 'the course'); case 'heading': return one('heading', String(c.args['degrees']), 'the course'); case 'speed': return one('speed', String(c.args['knots']), 'the speed');
    case 'bus': return one(`bus ${c.args['bus']}`, String(c.args['notches']), `power for ${BUS_NAME[c.args['bus'] as BusId]}`); case 'busFirst': return one('priority', String(c.args['bus']), 'the first place in line for power'); case 'push': return one('push', String(c.args['on']), 'the reactor'); case 'lights': return one('lights', String(c.args['to']), 'the deck lights');
    case 'lift': return one(`lift ${c.args['lift']}`, String(c.args['level']), `lift ${String(c.args['lift']).slice(1)}`); case 'seal': return one('comp doors', 'sealed', 'the doors'); case 'open': return one('comp doors', 'open', 'the doors'); default: return [];
  }
}
const ZONE: Record<string, string[]> = { air: ['fly', 'stack'], stack: ['stack'], deck: ['deck', 'deckPlug', 'cat', 'strip'], hangar: ['below', 'belowPlug'], plug: ['deckPlug', 'belowPlug'], cat: ['cat'], parked: ['deck', 'deckPlug', 'below', 'belowPlug'], still: ['deck', 'deckPlug', 'below', 'belowPlug'], strip: ['strip'] };
const EVERYWHERE = [...new Set(Object.values(ZONE).flat())], BY_TRIGGER: Record<string, string> = { landed: 'strip', launched: 'air', onStation: 'air', stacked: 'stack', boltered: 'air', ready: 'cat', linkLost: 'air', linkBack: 'air' };
const GOES: Record<string, string[]> = { charger: ZONE['plug']!, deckCharger: ['deckPlug'], ready: ['deck'], aft: ['deck', 'deckPlug'], bow: ['deck', 'deckPlug'], deck: ['deck', 'deckPlug'], hangar: ['below', 'belowPlug'] };
function whereAt(r: RuleDef, conditionsOnly = false): string[] {
  let z = conditionsOnly || !BY_TRIGGER[r.when.kind] ? EVERYWHERE : ZONE[BY_TRIGGER[r.when.kind]!]!; for (const c of r.ifs) if (c.kind === 'zone') { const in_ = ZONE[String(c.args['zone'])] ?? EVERYWHERE; z = z.filter((k) => in_.includes(k) !== !!c.not); } return z;
}
const goesTo = (r: RuleDef): string[] | null => { const c = r.then.find((x) => x.kind === 'go' || x.kind === 'spot'); if (!c) return null; if (c.kind === 'go') return GOES[String(c.args['group'])] ?? []; const p = String(c.args['spot']); if (!hasSpot(p)) return []; const d = spotDef(p); return [d.level ? (d.charger ? 'belowPlug' : 'below') : d.charger ? 'deckPlug' : 'deck']; };
/** Limits a rule sets on a number: battery from its trigger and conditions, and the like. */
function limits(r: RuleDef): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {}, set = (k: string, lo: number, hi: number): void => { const o = out[k] ?? [-Infinity, Infinity]; out[k] = [Math.max(o[0], lo), Math.min(o[1], hi)]; };
  const T: Record<string, [string, string, 1 | -1]> = { batteryBelow: ['battery', 'value', -1], batteryAbove: ['battery', 'value', 1], hullBelow: ['hull', 'value', -1], heat: ['heat', 'value', 1], capacitorBelow: ['capacitor', 'value', -1], list: ['list', 'degrees', 1], stackOf: ['stack', 'count', 1] }, w = T[r.when.kind];
  if (w) { const v = N(r.when, w[1]); if (w[2] > 0) set(w[0], v, Infinity); else set(w[0], -Infinity, v); }
  for (const c of r.ifs) if (c.args['cmp']) { const v = Object.values(c.args).find((y) => typeof y === 'number') as number, k = c.kind === 'bus' ? `bus ${c.args['bus']}` : c.kind; if ((c.args['cmp'] === 'above') !== !!c.not) set(k, v, Infinity); else set(k, -Infinity, v); } return out;
}
function canMeet(a: RuleDef, b: RuleDef): boolean { const p = limits(a), q = limits(b); return !Object.keys(p).some((k) => q[k] && (p[k]![1] <= q[k]![0] || q[k]![1] <= p[k]![0])); }

/**
 * Quarrels the book is asking for, before they happen. Give it a changed copy of the rules to check a
 * rule that is still being written. The first of two rules always is the one higher up.
 */
export function ruleConflicts(s: SimState, book: Book = s.rules): RuleConflict[] {
  const out: RuleConflict[] = [], on = book.filter((r) => r.enabled), view = new Subjects(s), about = new Map(on.map((r) => [r.id, view.all(SCOPE_KIND[r.scope.kind]!).filter((x) => inScope(r.scope, x))]));
  const add = (kind: RuleConflict['kind'], level: RuleConflict['level'], rules: Book, text: string, refs: Ref[] = []): void => { out.push({ kind, level, rules: rules.map((r) => r.id), text, refs: [...rules.map((r) => ({ kind: 'rule' as const, id: r.id })), ...refs] }); };
  if (on.length > s.ruleLoad.capacity) add('load', 'warn', [], `${on.length} rules are on, and the operations teams can follow ${s.ruleLoad.capacity}. Every rule acts ${s.ruleLoad.capacity <= 0 ? RULES.slowest : Math.min(RULES.slowest, (on.length - s.ruleLoad.capacity) * RULES.perExtra)} seconds later`, [{ kind: 'comp', id: 'OPS' }]);
  on.forEach((a, i) => {
    const mine = about.get(a.id)!, kind = SCOPE_KIND[a.scope.kind]!;
    if (kind === 'drone' && !mine.length) { add('nobody', 'note', [a], `"${a.name}" has nobody to look after: no such drone is left`); return; }
    for (const c of a.then) {
      if (c.kind === 'spot' && mine.length > 1) add('crowd', 'note', [a], `"${a.name}" can send several drones to ${c.args['spot']}. Only one fits, the others wait`, [{ kind: 'spot', id: String(c.args['spot']) }]);
      if (c.kind === 'load' && kind === 'drone') { const no = mine.filter((x) => !AIRFRAMES[x.drone!.type].loadouts.some((l) => l.id === c.args['loadout'])); if (mine.length && no.length === mine.length) add('nobody', 'note', [a], `"${a.name}" asks for a loadout none of its drones can carry`); }
    }
    for (const b of on.slice(i + 1)) {
      if (SCOPE_KIND[b.scope.kind] === 'drone' && !about.get(b.id)!.length) continue;
      const sameKind = kind === SCOPE_KIND[b.scope.kind], shared = sameKind && kind !== 'ship' ? about.get(b.id)!.filter((x) => mine.some((y) => y.key === x.key)) : []; const meet = !sameKind || canMeet(a, b), za = whereAt(a), zb = whereAt(b), place = !sameKind || kind !== 'drone' || za.some((z) => zb.includes(z));
      const twin = sameKind && a.scope.kind === b.scope.kind && JSON.stringify([a.scope.args, a.when]) === JSON.stringify([b.scope.args, b.when]);
      for (const p of wishes(a.then[0]!)) for (const q of b.then.flatMap(wishes)) {
        if (p.key !== q.key || p.value === q.value || !meet || !place) continue; const own = /^(drone|comp) /.test(p.key); if (own && sameKind && !shared.length) continue; if (own && !sameKind) continue;
        const never = twin && !a.ifs.length && b.then.length === 1 && b.then[0]!.kind !== 'go';
        const who = own && shared.length === 1 ? ` for ${shared[0]!.name}` : '', refs = own && shared.length === 1 ? [shared[0]!.ref] : [];
        if (never) add('never', 'warn', [a, b], `"${b.name}" never gets its way${who}. "${a.name}" is higher up, starts at the same moment and also wants ${p.what}`, refs);
        else add('fight', 'warn', [a, b], `"${a.name}" and "${b.name}" both want ${p.what}${who}, each in its own way. When both apply, "${a.name}" wins`, refs); break;
      }
      // Each puts the drone where the other one picks it up.
      const ga = goesTo(a), gb = goesTo(b); if (ga && gb && shared.length && meet) { const ca = whereAt(a, true), cb = whereAt(b, true); if (ca.length < EVERYWHERE.length && cb.length < EVERYWHERE.length && ga.every((z) => cb.includes(z) && !ca.includes(z)) && gb.every((z) => ca.includes(z) && !cb.includes(z))) add('loop', 'warn', [a, b], `"${a.name}" and "${b.name}" can send a drone back and forth, each from where the other one puts it`); }
      const t = (r: RuleDef): boolean => r.then.some((c) => c.kind === 'team'), d = (r: RuleDef): boolean => r.then.some((c) => c.kind === 'seal'); if ((t(a) && d(b)) || (t(b) && d(a))) if (shared.length) { const [st, sl] = t(a) ? [a, b] : [b, a]; add('trap', 'warn', [a, b], `"${sl.name}" can shut in the team that "${st.name}" sends`); }
    }
  });
  return out.filter((c, i) => out.findIndex((o) => o.text === c.text) === i);
}

/** What a rule would do this moment, played through on a copy of the ship. */
export interface RuleTry { ref: Ref; name: string; ok: boolean; text: string; why: Reason | null }
export function ruleTry(s: SimState, def: RuleDef, id = 0): RuleTry[] {
  const c = JSON.parse(JSON.stringify(s)) as SimState, view = new Subjects(c), out: RuleTry[] = [], word = TRIGGERS[def.when.kind]; if (!word || !SCOPES[def.scope.kind]) return out;
  const line = (x: Subject, ok: boolean, text: string, why: Reason | null = null): void => { out.push({ ref: x.ref, name: x.name, ok, text, why }); };
  for (const x of view.all(SCOPE_KIND[def.scope.kind]!)) {
    if (!inScope(def.scope, x) || word.event || !TRIGGER[def.when.kind]!(c, x, def.when.args, false)) continue; const bad = def.ifs.find((k) => !holds(c, x, k, false)); if (bad) continue; let why: Reason | null = null, over: Reason | null = null, did = false;
    for (const chip of def.then) {
      const step = ACTION[chip.kind]!(c, x, chip.args, { rule: id, taken: (key, value) => c.rules.some((r) => r.holds.some((h) => h.key === key && h.value !== value)) }); if ('code' in step) { why ??= step; continue; }
      const mine = [...step.wants, ...step.parts.flatMap((p) => (p.want ? [p.want] : []))].flatMap((w) => { const [k, d] = w.key.split(':'); return k !== 'spot' && k !== 'team' && d ? c.drones.filter((y) => String(y.id) === d && y.manual) : []; })[0]; if (mine) { why ??= yours(mine); continue; }
      const place = id ? c.rules.findIndex((r) => r.id === id) : c.rules.length, top = c.rules.slice(0, place).find((r) => r.holds.some((h) => step.wants.some((w) => w.key === h.key && w.value !== h.value))); if (top) { over ??= reason('over', `"${top.name}" has the say there`, [{ kind: 'rule', id: top.id }]); continue; }
      const res = step.parts.map((p) => applyOrder(c, p.order, byRule(id))), no = res.find((r) => !r.ok); if (step.parts.length && !res.some((r) => r.ok)) { why ??= no && !no.ok ? no.reason : null; continue; } line(x, true, step.text); did = true; break;
    }
    if (!did) line(x, false, (over ?? why)?.text ?? 'Nothing to do', over ?? why);
  }
  return out;
}
