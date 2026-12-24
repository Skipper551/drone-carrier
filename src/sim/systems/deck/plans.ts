/** Plans: a drone works through its steps one after the other. Waiting for a spot is not a failure, it waits. */
import { reason, report } from '../../core/log.ts';
import { frameOf, hasSpot, onBoard, spotDef } from '../../core/state.ts';
import { isNumber } from '../../core/orders.ts';
import { QUEUE } from '../../data/deck.ts';
import type { Drone, OrderSource, PlanStep, Reason, Ref, SimState, SpotId } from '../../types.ts';
import { pickCatapult } from '../flight/api.ts';
import { startMove } from './moves.ts';
import { moveOf, moveRefusal, nearestFree, spotRefusal } from './trip.ts';
import { beginJob, chargeRefusal, loaded, loadoutOf, setCharge, sound, standsOn } from './work.ts';

const me = (d: Drone): Ref => ({ kind: 'drone', id: d.id });
const source = (d: Drone): OrderSource => (d.manual ? { by: 'player' } : d.cause ?? { by: 'auto', why: 'plan' });
/** Reasons that go away by themselves or when something else moves. */
const passing = (s: SimState, no: Reason, to: SpotId): boolean => no.code === 'launching' || no.code === 'noSwapRoom' || no === s.deck.closedSpots[to];

const workshop = (id: SpotId): boolean => spotDef(id).workshop;
const plug = (id: SpotId): boolean => spotDef(id).charger;
const wantsPlace = (d: Drone, step: PlanStep): ((id: SpotId) => boolean) | null => {
  const at = standsOn(d); const need = step.do === 'load' || step.do === 'repair' ? workshop : step.do === 'charge' ? plug : null; return need && !(at && need(at)) ? need : null;
};
const launchPad = (d: Drone): boolean => { const k = standsOn(d) ? spotDef(standsOn(d)!).kind : null; return frameOf(d).vertical ? k === 'pad' : k === 'cat'; };

/** What a planned drone is waiting for, null when it is getting on with it. */
export function planWhy(s: SimState, d: Drone): Reason | null {
  const step = d.plan[0]; if (!step || !onBoard(d)) return null; const m = moveOf(s, d.id); if (m) return m.why;
  if (d.job) return null; if (step.do === 'goto') return moveRefusal(s, d, step.to, step.via);
  if (wantsPlace(d, step)) return step.do === 'charge' ? reason('noPlug', 'Every plug it can reach is taken', [me(d)]) : reason('noBay', 'No hangar bay is free to work on it', [me(d)]);
  if (step.do === 'launch' && !launchPad(d)) return reason('noCatapult', 'Both catapults are broken', [{ kind: 'cat', id: 'C1' }, { kind: 'cat', id: 'C2' }]);
  return null;
}
export function planRefusal(s: SimState, d: Drone, plan: unknown): Reason | null {
  if (!Array.isArray(plan) || plan.length > 8) return reason('badPlan', 'That is not a plan', [me(d)]);
  for (const [i, x] of (plan as PlanStep[]).entries()) switch (x?.do) {
    case 'goto': { const r = hasSpot(x.to) ? spotRefusal(s, d, x.to, x.via ?? null) : reason('noSpot', 'There is no such spot', [me(d)]); if (r && !passing(s, r, x.to)) return r; break; }
    case 'load': if (!loadoutOf(d, x.loadout)) return reason('noLoadout', `${d.tail} cannot carry that`, [me(d)]); break;
    case 'charge': if (!isNumber(x.until) || x.until < 0 || x.until > 1) return reason('badPlan', 'Charge to between 0 and 100 percent', [me(d)]); break;
    case 'repair': break;
    case 'launch': if (i < plan.length - 1) return reason('badPlan', 'Launching has to come last', [me(d)]); break;
    default: return reason('badPlan', 'That is not a plan', [me(d)]);
  }
  return null;
}
export const copyPlan = (plan: PlanStep[]): PlanStep[] => plan.map((x) => (x.do === 'goto' ? { do: 'goto', to: x.to, via: x.via ?? null } : x.do === 'load' ? { do: 'load', loadout: x.loadout } : x.do === 'charge' ? { do: 'charge', until: x.until } : { do: x.do }));

/** Take the plan as far as it goes this step. */
export function runPlan(s: SimState, d: Drone): void {
  for (let i = 0; i < 8; i++) {
    const step = d.plan[0]; if (!step || !onBoard(d) || d.place.kind === 'wreck' || d.phase !== 'none') return;
    const m = moveOf(s, d.id), at = standsOn(d);
    if (step.do === 'goto') {
      if (!m && at === step.to) { d.plan.shift(); continue; }
      if (m && (m.to === step.to || m.onward === step.to || m.priority === QUEUE.priority.strip)) return;
      const no = moveRefusal(s, d, step.to, step.via);
      if (!no) { startMove(s, d, step.to, step.via, source(d)); return; }
      if (!passing(s, no, step.to)) { d.plan = []; report(s, 'warn', 'Deck', `${no.text}. ${d.tail} drops its plan.`, { cause: d.cause, ref: me(d) }); }
      return;
    }
    if (m || d.job) return;
    const load = step.do === 'load' ? loadoutOf(d, step.loadout) : null;
    if (step.do === 'load' ? !load || loaded(d, load) : step.do === 'repair' ? sound(d) : step.do === 'charge' && d.battery >= Math.min(step.until, 0.995)) { d.plan.shift(); continue; }
    const need = wantsPlace(d, step);
    if (need) { if ((s.tick + d.id) % 10) return; const to = nearestFree(s, d, need); if (!to) return; d.plan.unshift({ do: 'goto', to, via: null }); continue; }
    if (step.do === 'load') { beginJob(s, d, 'loadout', load); return; }
    if (step.do === 'repair') { beginJob(s, d, 'repair'); return; }
    if (step.do === 'charge') {
      if (d.charge) return; const no = chargeRefusal(d); if (!no) { setCharge(s, d, 1); return; }
      d.plan.shift(); report(s, 'warn', 'Deck', `${no.text}.`, { cause: d.cause, ref: me(d) }); continue;
    }
    // Launching itself is the flight system's business. Here it only has to stand ready.
    if (launchPad(d) || (s.tick + d.id) % 10) return;
    const to = pickCatapult(s, d); if (!to) return; d.plan.unshift({ do: 'goto', to, via: null });
  }
}
