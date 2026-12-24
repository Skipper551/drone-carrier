/** Helpers for deck tests: build a deck, give orders, run it with the impossible-state checks on. */
import { applyOrder, checkInvariants, createState, DT, step, type Drone, type Move, type Order, type OrderResult, type SimState, type SpotId } from '../src/sim/index.ts';
import { AIRFRAMES } from '../src/sim/data/airframes.ts';
import { wrapTau } from '../src/sim/core/math.ts';
import { STRIP } from '../src/sim/data/layout.ts';
import type { AirgroupEntry, ScenarioDef } from '../src/sim/data/scenario.ts';
import type { DroneTypeId } from '../src/sim/types.ts';

export const calm = (airgroup: AirgroupEntry[]): ScenarioDef => ({
  id: 'test', name: 'Test', blurb: '', minutes: 0, env: { windFrom: 0, windSpeed: 0, seaState: 0 }, ship: { heading: 0, speed: 0 },
  power: { propulsion: 2, catapults: 2, charging: 6, sensors: 2, weapons: 0, life: 2 }, airgroup, beats: [], win: { when: [], title: '' }, lose: [],
});
export const at = (spot: SpotId, type: DroneTypeId = 'interceptor', more: Partial<AirgroupEntry> = {}): AirgroupEntry => ({ type, num: 0, spot, ...more });
/** A deck with these airframes: `deck('A1', 'H5', ['HV1', 'lifter'])`. */
export function deck(...xs: (SpotId | [SpotId, DroneTypeId, Partial<AirgroupEntry>?] | AirgroupEntry)[]): SimState {
  return createState(calm(xs.map((x) => (typeof x === 'string' ? at(x) : Array.isArray(x) ? at(x[0], x[1], x[2]) : x)).map((e, i) => ({ ...e, num: e.num || i + 1 }))), 1);
}
/** As if it had just been trapped and stopped, wings still out. */
export function putOnStrip(s: SimState, id: number): Drone {
  const d = s.drones.find((x) => x.id === id)!, dx = STRIP.to.x - STRIP.from.x, dy = STRIP.to.y - STRIP.from.y, l = Math.sqrt(dx * dx + dy * dy), wide = AIRFRAMES[d.type].folds;
  d.place = { kind: 'strip' }; d.level = 0; d.frame = 'ship'; d.phase = 'none'; if (wide) { d.fold = 0; d.foldTarget = 0; }
  const x = STRIP.from.x + (dx / l) * STRIP.stop, y = STRIP.from.y + (dy / l) * STRIP.stop, h = wrapTau(Math.atan2(dy, dx)); d.pose = { x, y, z: 0, h, px: x, py: y, pz: 0, ph: h }; s.deck.rev++; return d;
}
export const on = (s: SimState, spot: SpotId): Drone => { const d = s.drones.find((x) => x.place.kind === 'spot' && x.place.spot === spot); if (!d) throw new Error(`Nobody on ${spot}`); return d; };
export const spotOf = (d: Drone): string => (d.place.kind === 'spot' ? d.place.spot : d.place.kind);
export const moveFor = (s: SimState, d: Drone): Move | undefined => s.deck.moves.find((m) => m.drone === d.id);
export const order = (s: SimState, o: Order): OrderResult => applyOrder(s, o, { by: 'player' });
export function must(s: SimState, o: Order): void { const r = order(s, o); if (!r.ok) throw new Error(`Refused ${JSON.stringify(o)}: ${r.reason.text}`); }
export function refused(s: SimState, o: Order): string { const r = order(s, o); if (r.ok) throw new Error(`Accepted ${JSON.stringify(o)}`); return r.reason.code; }

/** Step with checks. Stops early when `until` says so. Returns seconds run. */
export function run(s: SimState, seconds: number, until?: () => boolean): number {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    if (until?.()) return i * DT;
    step(s); const bad = checkInvariants(s);
    if (bad.length) throw new Error(`t=${s.time.toFixed(1)} ${bad.join('; ')}\n${describe(s)}`);
  }
  return seconds;
}
export const idle = (s: SimState): boolean => s.deck.moves.length === 0;
export function describe(s: SimState): string {
  return s.deck.moves.map((m) => { const d = s.drones.find((x) => x.id === m.drone); return `${d?.tail} ${m.from}>${m.to}${m.onward ? '>' + m.onward : ''} ${m.phase} leg${m.leg} ${m.dist.toFixed(1)}/${m.legs[m.leg]?.length.toFixed(1)} waited ${m.waited.toFixed(0)} ${m.why?.text ?? ''}`; }).join('\n')
    + '\n' + s.drones.map((d) => `${d.tail}:${spotOf(d)}`).join(' ') + ` strip:${JSON.stringify(s.deck.strip.claim)} lifts:${s.deck.lifts.map((l) => `${l.id}=${l.pos.toFixed(2)}>${l.target}#${l.claim}`).join(' ')}`;
}
