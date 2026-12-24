/**
 * A captain who writes a good set of standing rules, accepts the watch and then keeps his hands in his
 * pockets. No weapons of the ship. It is the floor for balance: what the rules alone can do. A better
 * bot should beat it, and a watch it wins without help is too easy.
 */
import { applyOrder, createState, step, type RuleChip, type RuleDef, type ScenarioDef, type SimState } from '../sim/index.ts';
import { STARTER_RULES } from '../sim/data/rules.ts';

const chip = (kind: string, args: RuleChip['args'] = {}): RuleChip => ({ kind, args });
const rule = (name: string, scope: RuleChip, when: RuleChip, ifs: RuleChip[], then: RuleChip[], cooldown = 0): RuleDef => ({ name, enabled: true, scope, when, ifs, then, cooldown });
const ANY = chip('drone'), PARKED = chip('zone', { zone: 'parked' });
const starter = (name: string): RuleDef => ({ ...STARTER_RULES.find((r) => r.name === name)!, enabled: true });
/** With enough left for a second try after a bolter. */
const early = (seconds: number): RuleDef => rule('Home with time to spare', ANY, chip('spareBelow', { seconds }), [chip('zone', { zone: 'air' })], [chip('recall')]);
/** Stricter than the starter rule: it waits until the ship has finished her turn. */
const STEADY = rule('Poor odds, stay down', ANY, chip('ready'), [chip('launchOdds', { cmp: 'below', value: 98 })], [chip('keepDown')]);
const WIND_OUT = rule('Into the wind for launches', ANY, chip('ready'), [], [chip('intoWind', { for: 'launch' })]);

/** Take the taskings, send the best drone, bring everybody home, plug them in, and look after the ship. */
export const RULES_ONLY: RuleDef[] = [
  STEADY, early(80), starter('Low battery, come home'), starter('Lowest battery lands first'), starter('Second team near a magazine'), starter('Keep her upright'), starter('Into the wind for landings'),
  WIND_OUT,
  rule('Say yes to the fleet', chip('tasking'), chip('offered'), [], [chip('accept')]),
  rule('Somebody goes', chip('tasking'), chip('unmanned'), [], [chip('sortie')], 30),
  rule('With a mission, go', ANY, chip('ready'), [chip('mission')], [chip('launch')]),
  starter('Meet hostile drones'),
  starter('After landing, plug in'),
];
/** Nobody asks for anything: scouts and interceptors fly round after round, to work the deck. */
export const DECK_DRILL: RuleDef[] = [
  STEADY, early(120), starter('Low battery, come home'), starter('Lowest battery lands first'), starter('After landing, plug in'), starter('Into the wind for landings'), WIND_OUT,
  ...(['interceptor', 'scout'] as const).map((type) => rule(type === 'scout' ? 'Charged scouts fly' : 'Charged interceptors fly', chip('type', { type }), chip('batteryAbove', { value: 95 }), [chip('stack', { cmp: 'below', count: 2 })], [chip('launch')])),
];

export interface Played { state: SimState; lost: string[]; launches: number; landings: number; fired: Record<string, number>; ms: number }
/** Write the rules like a player would, then only watch. */
export function playRules(def: ScenarioDef, seed: number, book: RuleDef[], seconds: number, each?: (s: SimState) => void): Played {
  const s = createState(def, seed); for (const r of [...s.rules]) applyOrder(s, { type: 'ruleDelete', rule: r.id }, { by: 'player' });
  for (const d of book) { const r = applyOrder(s, { type: 'ruleAdd', def: d }, { by: 'player' }); if (!r.ok) throw new Error(`${d.name}: ${r.reason.text}`); }
  const t0 = performance.now(); for (let i = 0; i < seconds * 10 && !s.outcome; i++) { step(s); each?.(s); }
  return { state: s, lost: s.drones.filter((d) => d.place.kind === 'gone' || d.place.kind === 'wreck').map((d) => d.tail), launches: s.stats['launches'] ?? 0, landings: s.stats['landings'] ?? 0, fired: Object.fromEntries(s.rules.map((r) => [r.name, r.fired])), ms: (performance.now() - t0) / (s.tick || 1) };
}
