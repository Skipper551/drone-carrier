/** One drag from a tasking to a drone: the right mission, the right loadout and the way to a catapult. */
import { reason } from '../../core/log.ts';
import { no, OK, type Handler } from '../../core/orders.ts';
import { airborne, findDrone, onBoard } from '../../core/state.ts';
import { AIRFRAMES } from '../../data/airframes.ts';
import { FLIGHT } from '../../data/flight.ts';
import type { Drone, Mission, OrderResult, OrderSource, Reason, SimState, Tasking } from '../../types.ts';
import { contactById } from '../sensors/api.ts';
import { takenBy } from './radio.ts';

/** What this drone would do about a tasking, or why it cannot help. */
export function missionForTasking(s: SimState, d: Drone, k: Tasking): Mission | Reason {
  const can = FLIGHT[d.type].can, id = Number(k.data['contact'] ?? 0), c = contactById(s, id), a = k.area, name = AIRFRAMES[d.type].name.toLowerCase(), refs = [{ kind: 'tasking' as const, id: k.id }];
  const go = (): Mission | Reason => (a ? { kind: can.includes('scout') ? 'scout' : 'patrol', x: a.x, y: a.y, r: a.r } : reason('noPlace', 'Nobody knows where that is yet', refs)), wrong = (what: string): Reason => reason('cannot', `${d.tail} is a ${name}, this needs ${what}`, refs);
  const at = (m: Mission): Mission | Reason => (c ? m : k.kind === 'identify' || k.kind === 'intercept' ? go() : reason('noContact', 'We have no contact for that yet. Find it first', refs));
  switch (k.kind) {
    case 'search': return can.includes('scout') || can.includes('patrol') ? go() : wrong('a scout');
    case 'identify': return can.includes('intercept') ? at({ kind: 'intercept', contact: id }) : go();
    case 'intercept': return can.includes('intercept') && d.type !== 'scout' ? at({ kind: 'intercept', contact: id }) : wrong('an interceptor');
    case 'strike': return can.includes('attack') ? at({ kind: 'attack', contact: id }) : wrong('a strike drone');
    case 'hunt': return can.includes('listen') ? (c ? { kind: 'attack', contact: id } : a ? { kind: 'listen', x: a.x, y: a.y, r: a.r } : go()) : wrong('a submarine hunter');
    case 'escort': return can.includes('escort') ? at({ kind: 'escort', target: id }) : wrong('something that can escort');
    case 'rescue': return can.includes('rescue') ? at({ kind: 'rescue', contact: id }) : wrong('a heavy lifter');
    case 'deliver': return can.includes('deliver') ? at({ kind: 'deliver', target: id }) : wrong('a heavy lifter');
    case 'relay': return can.includes('relay') && a ? { kind: 'relay', x: a.x, y: a.y } : wrong('a relay');
    default: return go();
  }
}
/** Loadout a mission cannot do without, null when what it carries will do. */
export function loadoutFor(d: Drone, m: Mission): string | null {
  const has = (k: string): boolean => (d.stores[k] ?? 0) > 0;
  if (m.kind === 'rescue' && !has('seats')) return 'winch'; if (m.kind === 'deliver' && !has('cargo')) return 'cargo';
  if ((m.kind === 'attack' || (m.kind === 'intercept' && d.type === 'interceptor')) && !d.armed) return AIRFRAMES[d.type].loadouts.find((l) => l.armed)?.id ?? null;
  return null;
}

type Give = (order: Extract<Parameters<Handler<'mission'>>[1], { type: 'mission' }>) => OrderResult;
export function sortie(s: SimState, o: { drone: number; tasking: number }, src: OrderSource, give: Give, launch: () => OrderResult): OrderResult {
  const d = findDrone(s, o.drone), k = s.taskings.find((x) => x.id === o.tasking); if (!d) return no(reason('noDrone', 'No such airframe')); if (!k || k.status !== 'active') return no(reason('gone', 'That tasking is not open'));
  const m = missionForTasking(s, d, k); if ('code' in m) return no(m); const load = loadoutFor(d, m);
  if (airborne(d)) return load ? no(reason('loadout', `${d.tail} is flying without what this needs`, [{ kind: 'drone', id: d.id }])) : give({ type: 'mission', drone: d.id, mission: m });
  if (!onBoard(d)) return give({ type: 'mission', drone: d.id, mission: m });
  const old = d.mission; d.mission = m; if (load) { takenBy(d, src); d.plan = [{ do: 'load', loadout: load }, { do: 'launch' }]; return OK; }
  const at = d.place.kind === 'spot' ? d.place.spot : null; if (at === 'C1' || at === 'C2' || at === 'PAD') { takenBy(d, src); return OK; }
  const r = launch(); if (!r.ok) d.mission = old; return r;
}
