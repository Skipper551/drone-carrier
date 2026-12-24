/** What only one type does: buoys of the submarine hunter, the swarm that comes home one by one, the jammer's hot pods. */
import { bump, emit, reason, report } from '../../core/log.ts';
import { hypot } from '../../core/math.ts';
import { no, OK, type Handler } from '../../core/orders.ts';
import { airborne, findDrone } from '../../core/state.ts';
import { AIRFRAMES } from '../../data/airframes.ts';
import { BUOY, POD, SWARM } from '../../data/missions.ts';
import type { Drone, SimState } from '../../types.ts';
import { call, refOf, takenBy } from './radio.ts';

/** On station to listen: one buoy wherever none of ours hears yet. */
export function layBuoys(s: SimState, d: Drone): void {
  const m = d.mission; if (m?.kind !== 'listen' || !(d.stores.buoy! > 0) || s.time < d.nextShot) return;
  if (s.buoys.some((b) => hypot(b.x - d.pose.x, b.y - d.pose.y) < BUOY.apart) || hypot(m.x - d.pose.x, m.y - d.pose.y) > m.r + BUOY.apart) return;
  const left = --d.stores.buoy!; d.nextShot = s.time + BUOY.gap; s.buoys.push({ id: s.nextId++, x: d.pose.x, y: d.pose.y, until: s.time + BUOY.life, drone: d.id }); bump(s, 'buoys');
  emit(s, 'buoy', refOf(d), { x: d.pose.x, y: d.pose.y, z: 0, frame: 'world', mag: 0.2 });
  call(s, d, left ? 'info' : 'warn', left ? `${d.tail} has a buoy in the water, ${left} left.` : `${d.tail} has dropped its last buoy. They listen for ${Math.round(BUOY.life / 60)} minutes.`);
}
/** Their batteries run out and they sink. */
export function sinkBuoys(s: SimState): void {
  if (!s.buoys.length || s.buoys.every((b) => b.until > s.time)) return; s.buoys = s.buoys.filter((b) => b.until > s.time);
  if (!s.buoys.length) report(s, 'info', 'Sensors', 'The last buoy has gone quiet.');
}

/** On patrol with everything fired and nothing of its own still on the way: come home. */
export function emptyHanded(s: SimState, d: Drone): boolean { return d.mission?.kind === 'patrol' && !d.armed && d.sorties > 0 && (d.stores.fired ?? 0) === d.sorties && !s.projectiles.some((q) => q.shooter?.kind === 'drone' && q.shooter.id === d.id); }

/** Units that wait in the net are picked out one at a time, and the strip stays blocked. */
export const netSeconds = (d: Drone): number => (d.type === 'swarm' ? d.units * SWARM.perUnit : 0);
/** One unit goes with each shot. The leader stays, it carries the link. */
export function spendUnit(d: Drone): void { if (d.type === 'swarm') d.units = Math.max(1, d.units - 1); }
/** What an airframe is after its loadout has been put on. */
export function refit(d: Drone): void { if (d.type === 'swarm') d.units = SWARM.units; }

export const abandon: Handler<'abandon'> = (s, o, src) => {
  const d = findDrone(s, o.drone); if (!d) return no(reason('noDrone', 'No such airframe')); const me = [refOf(d)];
  if (d.type !== 'swarm') return no(reason('cannot', `${d.tail} is a ${AIRFRAMES[d.type].name.toLowerCase()}, there is nothing to leave behind`, me));
  if ((!airborne(d) && d.phase !== 'rollout') || d.phase === 'launch') return no(reason('notFlying', `${d.tail} is not flying`, me));
  if (d.link === 'lost') return no(reason('noLink', `${d.tail} does not hear us`, me));
  const most = d.units - 1, n = o.units ?? most; if (most < 1) return no(reason('noUnits', `Only the leader of ${d.tail} is left`, me)); if (!Number.isInteger(n) || n < 1 || n > most) return no(reason('badCount', `Between 1 and ${most}, please`, me, { actual: n, limit: most }));
  takenBy(d, src); d.units -= n; if (d.stores.charge !== undefined) { d.stores.charge = Math.min(d.stores.charge, d.units - 1); if (d.stores.charge === 0) d.armed = false; }
  bump(s, 'unitsAbandoned', n); call(s, d, 'warn', `${d.tail} leaves ${n} ${n === 1 ? 'unit' : 'units'} behind, ${d.units === 1 ? 'only the leader comes home' : `${d.units} come home`}.`); return OK;
};

/** The pods are too hot to plug in for a while after landing. Seconds left. */
export const podsHot = (s: { time: number }, d: Drone): number => Math.max(0, (d.stores.hot ?? 0) - s.time);
export function landedHot(s: SimState, d: Drone): void { if (d.type === 'jammer') { d.stores.hot = s.time + POD.cool; call(s, d, 'info', `The pods of ${d.tail} need ${POD.cool} seconds to cool before it can charge.`, 'Deck'); } }
