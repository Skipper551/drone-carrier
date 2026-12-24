import type { Ref, SimState } from '../../sim/index.ts';
import { airborne, compDef, q } from '../../sim/index.ts';
import { DOORS } from '../../sim/data/layout.ts';
import { actionsFor, type Action } from '../table/actions.ts';
import { lower } from './describe.ts';

/** A loss that is under way. Decisions that can wait never come here. */
export interface Crisis { key: string; kind: 'fire' | 'flood' | 'air' | 'power' | 'threat'; place: string; what: string; /** Seconds until it costs something, when that can be told. */ left: number | null; ref: Ref; act: Action | null; weight: number }

const NEXT: Record<string, string[]> = {}; for (const d of DOORS) { (NEXT[d.a] ??= []).push(d.b); (NEXT[d.b] ??= []).push(d.a); }
const first = (s: SimState, ref: Ref, ids: string[]): Action | null => { const xs = actionsFor(s, ref); for (const id of ids) { const a = xs.find((x) => x.id === id && !x.off); if (a) return a; } return null; };

export function findCrises(s: SimState): Crisis[] {
  const out: Crisis[] = [];
  for (const c of s.comps) {
    const d = compDef(c.id), ref: Ref = { kind: 'comp', id: c.id };
    if (c.fire > 0.04) {
      const mag = d.system === 'magFwd' || d.system === 'magAft', near = (NEXT[c.id] ?? []).find((n) => ['magFwd', 'magAft'].includes(compDef(n).system)), fighting = s.teams.some((t) => t.task.kind === 'firefight' && t.task.comp === c.id);
      out.push({ key: 'fire' + c.id, kind: 'fire', place: `Fire, ${lower(d.name)}`, what: mag ? 'The magazine is burning. Flood it or lose the ship.' : near ? `It is next to the ${lower(compDef(near).name)}.` : fighting ? 'A team is on it.' : 'Nobody is fighting it.', left: null, ref, act: mag ? first(s, ref, ['flood']) : fighting ? null : first(s, ref, ['firefight']), weight: mag ? 0 : near ? 60 : 200 * (1.3 - c.fire) });
    }
    if (c.water > 0.08 && !c.flooding && (c.breach > 0 || c.water > 0.25)) out.push({ key: 'flood' + c.id, kind: 'flood', place: `Flooding, ${lower(d.name)}`, what: c.breach > 0 ? 'The hole is still open. She will start to list.' : 'Water is standing. The pumps have it.', left: null, ref, act: first(s, ref, ['patch']), weight: 260 * (1.4 - c.water) });
  }
  for (const m of s.magazines) if (m.danger > 0.05 && m.flooding <= 0) { const id = m.id === 'magFwd' ? 'MGF' : 'MGA', ref: Ref = { kind: 'comp', id }; if (!out.some((x) => x.key === 'fire' + id)) out.push({ key: 'mag' + m.id, kind: 'fire', place: `${compDef(id).name} is heating up`, what: `${Math.round(m.danger * 100)}% of the way to going off.`, left: null, ref, act: first(s, ref, ['flood']), weight: 90 * (1 - m.danger) }); }
  for (const d of s.drones) {
    const ref: Ref = { kind: 'drone', id: d.id };
    if (d.cookoff !== null) out.push({ key: 'cook' + d.id, kind: 'fire', place: `${d.tail} is about to cook off`, what: 'Live weapons in the heat.', left: d.cookoff, ref, act: first(s, ref, ['drop', 'over']), weight: d.cookoff });
    if (airborne(d) && d.phase !== 'final' && d.phase !== 'rollout') { const m = q.marginSeconds(s, d); if (m < 45) out.push({ key: 'dry' + d.id, kind: 'air', place: m < 0 ? `${d.tail} will not make it home` : `${d.tail} is running dry`, what: d.phase === 'marshal' || d.phase === 'return' ? 'It needs the strip next.' : 'It is still on its mission.', left: Math.max(0, m), ref, act: first(s, ref, d.phase === 'marshal' || d.phase === 'return' ? ['land', 'recall'] : ['recall']), weight: Math.max(0, m) }); }
  }
  const inbound = s.contacts.filter((c) => c.domain === 'missile' && (c.playerId ?? c.guess) !== 'friendly');
  if (inbound.length) {
    let t = Infinity, id = inbound[0]!.id; for (const c of inbound) { const dx = s.ship.x - c.x, dy = s.ship.y - c.y, r = Math.hypot(dx, dy), v = (c.vx * dx + c.vy * dy) / Math.max(1, r); if (v > 5 && r / v < t) { t = r / v; id = c.id; } }
    if (t < 120) out.push({ key: 'inbound', kind: 'threat', place: inbound.length > 1 ? `${inbound.length} missiles inbound` : 'Missile inbound', what: 'Turn a mount towards them.', left: t, ref: { kind: 'contact', id }, act: { id: 'decoy', label: 'Drop decoys', orders: [{ type: 'decoy' }] }, weight: t });
  }
  if (s.power.scram > 0) out.push({ key: 'scram', kind: 'power', place: 'Reactor tripped', what: `Only ${s.power.available} notches until it restarts.`, left: s.power.scram, ref: { kind: 'bus', id: 'propulsion' }, act: null, weight: 150 });
  else if (s.power.heat > 0.85 && s.power.push) out.push({ key: 'heat', kind: 'power', place: 'Reactor overheating', what: 'It will trip and take half the power with it.', left: (1 - s.power.heat) * 120, ref: { kind: 'bus', id: 'propulsion' }, act: { id: 'push', label: 'Stop pushing', orders: [{ type: 'push', on: false }] }, weight: (1 - s.power.heat) * 120 });
  return out.sort((a, b) => a.weight - b.weight);
}
