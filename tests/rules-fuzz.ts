/** Books full of nonsense: whatever the player writes, the ship must stay in one piece and the log readable. */
import { applyOrder, checkInvariants, createState, q, SCENARIOS, step, type RuleChip, type RuleDef, type SimState } from '../src/sim/index.ts';
import { ACTIONS, CONDITIONS, SCOPES, TRIGGERS, type RuleWords } from '../src/sim/data/rules.ts';
import { SCOPE_KIND } from '../src/sim/systems/rules/subjects.ts';

/** Triggers that are true most of the time, so half of the rules have something to do. */
const OFTEN: Record<string, RuleChip[]> = {
  drone: [{ kind: 'batteryAbove', args: { value: 0 } }, { kind: 'batteryBelow', args: { value: 100 } }], comp: [{ kind: 'fire', args: {} }], contact: [{ kind: 'near', args: { km: 20 } }], tasking: [{ kind: 'offered', args: {} }],
  ship: [{ kind: 'stripClear', args: {} }, { kind: 'every', args: { seconds: 10 } }, { kind: 'placeFree', args: { group: 'aft' } }, { kind: 'capacitorBelow', args: { value: 100 } }],
};
/** Small repeatable dice, so a bad seed can be looked at again. */
export function dice(seed: number): (n: number) => number { let a = (seed * 2654435761) >>> 0 || 1; return (n) => { a ^= a << 13; a >>>= 0; a ^= a >>> 17; a ^= a << 5; a >>>= 0; return a % n; }; }
export function randomRule(s: SimState, roll: (n: number) => number, name: string): RuleDef {
  const of = <T>(xs: T[]): T => xs[roll(xs.length)]!, word = (words: RuleWords, about: string | null): RuleChip => {
    const kind = of(Object.keys(words).filter((k) => !about || words[k]!.about.includes(about as never))), c = q.newChip(s, words, kind);
    for (const a of words[kind]!.args) c.args[a.name] = a.type === 'number' ? a.min + a.step * roll(Math.round((a.max - a.min) / a.step) + 1) : of(q.optionsOf(s, a)).id; return c;
  };
  const scope = word(SCOPES, null), about = SCOPE_KIND[scope.kind]!, ifs = Array.from({ length: Math.max(0, roll(5) - 2) }, () => ({ ...word(CONDITIONS, about), ...(roll(4) === 0 ? { not: true } : {}) }));
  return { name, enabled: true, scope, when: roll(2) ? of(OFTEN[about]!) : word(TRIGGERS, about), ifs, then: Array.from({ length: 1 + roll(2) }, () => word(ACTIONS, about)), cooldown: of([0, 0, 0, 20, 60]), ...(roll(12) === 0 ? { ask: true } : {}) };
}
export interface Nonsense { state: SimState; orders: number; busiest: number; reports: number }
export function nonsense(seed: number, seconds: number, rules = 12): Nonsense {
  const roll = dice(seed), s = createState(SCENARIOS[seed % 3 ? 'sandbox' : 'firstWatch']!, seed), out: Nonsense = { state: s, orders: 0, busiest: 0, reports: 0 };
  for (let i = 0; i < rules; i++) { const def = randomRule(s, roll, `Rule ${i}`), r = applyOrder(s, { type: 'ruleAdd', def }, { by: 'player' }); if (!r.ok) throw new Error(`${JSON.stringify(def)}: ${r.reason.text}`); }
  let last = 0; const acts: number[] = [];
  for (let i = 0; i < seconds * 10 && !s.outcome; i++) {
    if (i === 300) { const at = roll(2) ? 'CHG' : 'HG2'; s.comps.find((c) => c.id === at)!.fire = 0.3; } if (i % 200 === 0 && s.drones.length) { const d = s.drones[roll(s.drones.length)]!; applyOrder(s, roll(2) ? { type: 'launch', drone: d.id } : { type: 'move', drone: d.id, to: 'A3' }, { by: 'player' }); }
    if (i % 900 === 0) { const r = s.rules[roll(s.rules.length)]!; applyOrder(s, { type: 'ruleSwitch', rule: r.id, on: !r.enabled }, { by: 'player' }); }
    step(s); if (i % 10 === 0) { const bad = checkInvariants(s); if (bad.length) throw new Error(`seed ${seed}, t=${s.time.toFixed(1)}: ${bad.join('; ')}`); q.rulesNow(s); }
    if (i % 300 === 0) q.ruleConflicts(s);
    for (const a of s.ruleLog) if (a.t > s.time - 0.05) acts.push(a.t); for (const r of s.reports) if (r.id > last) { last = r.id; if (r.from === 'Rules') out.reports++; }
  }
  out.orders = acts.length; acts.forEach((t, i) => { out.busiest = Math.max(out.busiest, acts.filter((u, k) => k >= i && u < t + 60).length); }); return out;
}
