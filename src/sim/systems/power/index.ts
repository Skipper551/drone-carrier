import { emit, reason, report } from '../../core/log.ts';
import { approach, clamp01 } from '../../core/math.ts';
import { isNumber, no, OK, type Handlers } from '../../core/orders.ts';
import { DT, systemHealth } from '../../core/state.ts';
import { BUSES, BUS_NAME, POWER } from '../../data/power.ts';
import type { BusId, OrderSource, SimState } from '../../types.ts';
import { crewReactor } from '../crew/api.ts';
import { allocate, capacitorRate } from './api.ts';

export { spendCapacitor, capReserve, capacitorRate } from './api.ts';

/** Notches the reactor can give now. */
function supply(s: SimState): number {
  const p = s.power, whole = p.reactorMax + (p.push ? POWER.push.notches : 0) - (p.scram > 0 ? POWER.push.scramNotches : 0);
  return Math.max(0, Math.floor(whole * systemHealth(s, 'reactor') * crewReactor(s) + 1e-9));
}

/** Share out the power again. `cause` is blamed for anything newly cut. Runs inside orders too, so a paused game shows the result at once. */
function share(s: SimState, cause: OrderSource): void {
  const p = s.power, before = p.shed; p.available = supply(s); p.got = allocate(p.available, p.want, p.priority);
  p.shed = [];
  for (const b of BUSES) if (p.got[b] < p.want[b]) p.shed.push({ bus: b, cause: before.find((x) => x.bus === b)?.cause ?? cause });
  const fresh = p.shed.filter((x) => !before.some((y) => y.bus === x.bus)).map((x) => x.bus);
  if (fresh.length) {
    emit(s, 'power', { kind: 'bus', id: fresh[0]! }, { x: 0, y: 0, mag: fresh.length });
    report(s, 'warn', 'Engineering', `Not enough power. ${sentence(fresh, p.got)}.`, { cause, ref: { kind: 'bus', id: fresh[0]! } });
  }
}
function sentence(cut: BusId[], got: Record<BusId, number>): string {
  const t = cut.map((b) => (got[b] === 0 ? `${BUS_NAME[b]} is off` : `${BUS_NAME[b]} cut to ${got[b]}`)).join(', '); return t[0]!.toUpperCase() + t.slice(1);
}

export function powerSystem(s: SimState): void {
  const p = s.power, k = POWER.push, was = p.available;
  if (p.scram > 0) { p.scram = Math.max(0, p.scram - DT); if (p.scram === 0) report(s, 'good', 'Engineering', 'Reactor back on line.', { ref: { kind: 'comp', id: 'RCT' } }); }
  const hot = p.heat; p.heat = p.push ? p.heat + DT / k.heatTime : approach(p.heat, 0, DT / k.coolTime);
  if (p.push && hot < k.warnAt && p.heat >= k.warnAt) report(s, 'warn', 'Engineering', `Reactor heat ${Math.round(p.heat * 100)} percent. It shuts itself down in ${Math.round((1 - p.heat) * k.heatTime)} seconds.`, { ref: { kind: 'comp', id: 'RCT' } });
  if (p.push && p.heat >= 1) {
    p.heat = 1; p.push = false; p.scram = k.scramSeconds;
    emit(s, 'scram', { kind: 'comp', id: 'RCT' }, { x: -31, y: 0 });
    report(s, 'bad', 'Engineering', `Reactor scram, too hot. Down ${k.scramNotches} notches for ${k.scramSeconds} seconds.`, { ref: { kind: 'comp', id: 'RCT' } });
  }
  const now = supply(s);
  share(s, { by: 'auto', why: now < was ? (p.scram > 0 ? 'Reactor scram' : systemHealth(s, 'reactor') < 1 ? 'Reactor damaged' : crewReactor(s) < 1 ? 'Nobody watches the reactor' : 'Reactor push ended') : 'Asked for more than the reactor makes' });
  p.capacitor = clamp01(p.capacitor + capacitorRate(s) * DT);
}

const bus = (b: BusId): { kind: 'bus'; id: BusId } => ({ kind: 'bus', id: b });

export const powerOrders: Handlers = {
  power(s, o, src) {
    const max = POWER.max[o.bus]; if (max === undefined) return no(reason('noBus', 'There is no such power line'));
    if (!(isNumber(o.notches) && o.notches >= 0 && o.notches <= max)) return no(reason('busRange', `${BUS_NAME[o.bus][0]!.toUpperCase()}${BUS_NAME[o.bus].slice(1)} takes 0 to ${max} notches`, [bus(o.bus)], { actual: o.notches, limit: max }));
    s.power.want[o.bus] = Math.round(o.notches); share(s, src); return OK;
  },
  powerPriority(s, o, src) {
    if (o.priority.length !== BUSES.length || BUSES.some((b) => !o.priority.includes(b))) return no(reason('badPriority', 'The priority list must name every power line once'));
    s.power.priority = [...o.priority]; share(s, src); return OK;
  },
  capReserve(s, o) {
    if (!(isNumber(o.level) && o.level >= 0 && o.level <= 1)) return no(reason('badReserve', 'The reserve is between 0 and 100 percent'));
    s.power.capReserve = o.level; return OK;
  },
  push(s, o, src) {
    const p = s.power, k = POWER.push, ref = [{ kind: 'comp' as const, id: 'RCT' }];
    if (o.on === p.push) return OK;
    if (o.on && p.scram > 0) return no(reason('scram', `Reactor is shut down for ${Math.ceil(p.scram)} more seconds`, ref));
    if (o.on && p.heat > k.againBelow) return no(reason('hot', `Reactor heat is ${Math.round(p.heat * 100)} percent, wait until it is under ${Math.round(k.againBelow * 100)}`, ref, { actual: p.heat * 100, limit: k.againBelow * 100 }));
    p.push = o.on; share(s, src);
    report(s, 'info', 'Engineering', o.on ? `Pushing the reactor, ${k.notches} notches more. Watch the heat.` : 'Reactor push off.', { cause: src, ref: ref[0]! });
    return OK;
  },
};
