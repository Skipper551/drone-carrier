import { AIR } from '../../data/flight.ts';
import { clamp01, hypot } from '../../core/math.ts';
import { emit, report } from '../../core/log.ts';
import { airborne, systemHealth } from '../../core/state.ts';
import { WORK } from '../../data/missions.ts';
import { hostileJamAt } from '../sensors/api.ts';
import type { Drone, SimState } from '../../types.ts';
import { call, refOf } from './radio.ts';

/** Reach of the ship's own data link now, metres. */
export function linkRange(s: SimState): number { return AIR.link.ship * (s.power.got.sensors > 0 ? 1 : AIR.link.unpowered) * (0.4 + 0.6 * systemHealth(s, 'sensors')); }

/**
 * Work out who can talk to whom. The signal is a share of range left, 0 at the edge. It spreads from
 * the ship through relays, each hop only as good as its weakest part.
 */
export function updateLinks(s: SimState, deliver: (d: Drone) => void): void {
  const S = s.ship, k = AIR.link, best: Record<number, { q: number; via: number | null }> = {}, reach = linkRange(s), jammed: Record<number, number> = {}, loud = s.actors.some((a) => a.kind === 'jamDrone' && !a.dead) || s.clouds.some((c) => c.kind === 'jam' && c.side === 'hostile'), home = loud ? hostileJamAt(s, S.x, S.y) : 0;
  // Jamming at either end shortens a link.
  const cut = (id: number, other: number): number => 1 - WORK.jam * Math.max(jammed[id] ?? 0, other);
  for (const d of s.drones) if (airborne(d)) { jammed[d.id] = loud ? hostileJamAt(s, d.pose.x, d.pose.y) : 0; best[d.id] = { q: 1 - hypot(d.pose.x - S.x, d.pose.y - S.y) / (reach * cut(d.id, home)), via: null }; }
  const relays = s.drones.filter((d) => airborne(d) && d.type === 'relay');
  // At most as many hops as there are relays.
  for (let hop = 0; hop < relays.length; hop++) {
    let changed = false;
    for (const r of relays) {
      const from = best[r.id]!; if (from.q <= 0) continue;
      for (const d of s.drones) {
        if (d.id === r.id || !airborne(d)) continue; const b = best[d.id]!, q = Math.min(from.q, 1 - hypot(d.pose.x - r.pose.x, d.pose.y - r.pose.y) / (k.relay * cut(d.id, jammed[r.id] ?? 0)));
        // A direct link that is good stays direct, so the tie does not flip about.
        if (q > b.q + 0.02 && !(b.via === null && b.q > 1 - k.weak)) { best[d.id] = { q, via: r.id }; changed = true; }
      }
    }
    if (!changed) break;
  }
  const jammers = s.drones.filter((d) => airborne(d) && d.type === 'jammer' && d.mission?.kind === 'jam' && d.phase === 'station' && hypot(d.pose.x - S.x, d.pose.y - S.y) < k.jamNear);
  for (const d of s.drones) {
    if (!airborne(d)) { d.link = 'good'; d.linkLostAt = null; d.linkVia = null; if (d.pendingMission && d.place.kind !== 'gone') d.pendingMission = null; continue; }
    const b = best[d.id]!, was = d.link, edge = was === 'lost' ? 1 - k.regain : 0;
    let now: Drone['link'] = b.q <= edge ? 'lost' : b.q < 1 - k.weak ? 'weak' : 'good';
    if (now === 'good' && jammers.some((j) => j.id !== d.id && hypot(j.pose.x - d.pose.x, j.pose.y - d.pose.y) < k.jamNear)) now = 'weak';
    if (now === 'lost' && was !== 'lost') {
      const relay = d.linkVia === null ? null : s.drones.find((r) => r.id === d.linkVia);
      report(s, 'warn', 'Air', relay ? `Lost contact with ${d.tail}, ${relay.tail} no longer carries it. It follows its last orders.` : `Lost contact with ${d.tail}. It follows its last orders.`, { ref: refOf(d), cause: d.cause });
      d.linkLostAt = s.time;
    }
    d.link = now; d.linkVia = now === 'lost' ? null : b.via;
    if (now !== 'lost') {
      if (was === 'lost') { d.linkLostAt = null; call(s, d, 'good', `${d.tail} is back in contact, battery ${Math.round(clamp01(d.battery) * 100)} percent.`); emit(s, 'contact', refOf(d), { x: d.pose.x, y: d.pose.y, z: d.pose.z, frame: 'world' }); deliver(d); }
      d.lastKnown = { x: d.pose.x, y: d.pose.y, z: d.pose.z, h: d.pose.h, t: s.time, battery: d.battery };
    }
  }
}
