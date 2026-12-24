/** Writing, moving, switching and deleting rules, and answering the ones that ask first. */
import { reason } from '../../core/log.ts';
import { clamp } from '../../core/math.ts';
import { isNumber, no, OK, type Handlers } from '../../core/orders.ts';
import { RULES } from '../../data/rules.ts';
import type { OrderResult, Ref, Rule, RuleHold, SimState } from '../../types.ts';
import { findDrone } from '../../core/state.ts';
import { powerOrders } from '../power/index.ts';
import { shipOrders } from '../ship/index.ts';
import { byRule, putBack, world } from './actions.ts';
import { ruleDriving } from './api.ts';
import { defOf, freshRule, ruleRefusal, tidy } from './make.ts';

const find = (s: SimState, id: number): Rule | undefined => s.rules.find((r) => r.id === id);
const gone = (): OrderResult => no(reason('noRule', 'That rule is not in the book'));
const ref = (r: Rule): Ref => ({ kind: 'rule', id: r.id });
/** Let go of everything a rule holds. Power goes back to what it was, unless somebody has changed it since or wants it otherwise. */
export function release(s: SimState, r: Rule, which: (h: RuleHold) => boolean = () => true): void {
  const go = r.holds.filter(which); if (!go.length) return; r.holds = r.holds.filter((h) => !go.includes(h));
  for (const h of go) {
    const back = putBack(h.key, h.was); if (!back || h.was === h.world || world(s, h.key) !== h.world || s.rules.some((o) => o.holds.some((g) => g.key === h.key))) continue;
    if (back.type === 'power') powerOrders.power!(s, back, byRule(r.id)); else if (back.type === 'push') powerOrders.push!(s, back, byRule(r.id)); else if (back.type === 'lights') shipOrders.lights!(s, back, byRule(r.id));
  }
}
/** Forget what it was doing. It looks round afresh, and does not react to what is already past. */
export function reset(s: SimState, r: Rule): void { release(s, r); r.tasks = []; r.latched = []; r.primed = false; r.restUntil = 0; r.rests = 0; r.restWhy = null; s.ruleAsks = s.ruleAsks.filter((a) => a.rule !== r.id); s.ruleLoad.next = 0; }

export const rulesOrders: Handlers = {
  ruleAdd(s, o) {
    if (s.rules.length >= RULES.most) return no(reason('full', `The book holds ${RULES.most} rules`, [], { actual: s.rules.length, limit: RULES.most })); const bad = ruleRefusal(s, o.def); if (bad) return no(bad);
    if (o.index !== undefined && !isNumber(o.index)) return no(reason('badPlace', 'That is not a place in the list'));
    s.rules.splice(clamp(Math.round(o.index ?? s.rules.length), 0, s.rules.length), 0, freshRule(s.nextId++, tidy(o.def))); s.ruleLoad.next = 0; return OK;
  },
  ruleEdit(s, o) {
    const r = find(s, o.rule); if (!r) return gone(); const bad = ruleRefusal(s, o.def); if (bad) return no(bad); const def = tidy(o.def), was = JSON.stringify({ ...defOf(r), name: '' });
    if (was !== JSON.stringify({ ...def, name: '' })) reset(s, r); delete r.ask; Object.assign(r, def); return OK;
  },
  ruleDelete(s, o) { const r = find(s, o.rule); if (!r) return gone(); reset(s, r); s.rules = s.rules.filter((x) => x !== r); return OK; },
  ruleOrder(s, o) {
    if (!Array.isArray(o.ids) || o.ids.length !== s.rules.length || new Set(o.ids).size !== o.ids.length || !o.ids.every((id) => find(s, id))) return no(reason('badOrder', 'The new order must name every rule once'));
    s.rules = o.ids.map((id) => find(s, id)!); s.ruleLoad.next = 0; return OK;
  },
  ruleSwitch(s, o) {
    const r = find(s, o.rule); if (!r) return gone(); if (r.enabled === !!o.on) return no(reason('already', `"${r.name}" is ${o.on ? 'on' : 'off'} already`, [ref(r)])); reset(s, r); r.enabled = !!o.on; return OK;
  },
  ruleTake(s, o) {
    const r = o.ref && ruleDriving(s, o.ref); if (!r || o.ref.kind === 'rule') return no(reason('noRule', 'No rule has that in its hands')); const id = String(o.ref.id), me = { by: 'player' } as const;
    if (o.ref.kind === 'drone') { const d = findDrone(s, Number(o.ref.id))!; d.manual = true; d.manualUntil = -1; d.cause = null; for (const m of s.deck.moves) if (m.drone === d.id && m.source.by === 'rule') m.source = me; }
    if (o.ref.kind === 'team') { const t = s.teams.find((x) => x.id === o.ref.id); if (t) t.taskSource = me; } if (o.ref.kind === 'door') { const d = s.doors.find((x) => x.id === id); if (d) d.cause = me; }
    const keys = o.ref.kind === 'ship' ? ['heading', 'speed'] : [`${o.ref.kind}:${id}`]; for (const h of r.holds.filter((x) => keys.includes(x.key))) { r.holds = r.holds.filter((x) => x !== h); const t = r.tasks.find((x) => x.key === h.task); if (t) { t.state = 'yielded'; t.over = { by: 'player', since: s.time }; } }
    r.overridden++; return OK;
  },
  ruleAnswer(s, o) {
    const a = s.ruleAsks.find((x) => x.id === o.ask), r = a && find(s, a.rule), t = r?.tasks.find((x) => x.key === a!.task && x.state === 'asked'); s.ruleLoad.next = a ? 0 : s.ruleLoad.next;
    if (!a || !t) return no(reason('noAsk', 'Nobody is waiting for that answer any more')); s.ruleAsks = s.ruleAsks.filter((x) => x !== a); t.state = o.yes ? 'allowed' : 'yielded'; t.next = 0; return OK;
  },
};
