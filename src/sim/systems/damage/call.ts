/** One team on a fire it cannot beat: say so at once, with who could help and what that costs. The player decides. */
import { compDef } from '../../core/state.ts';
import { FIRE } from '../../data/damage.ts';
import type { Order, SimState, Team } from '../../types.ts';
import { clock, crewRates } from '../crew/api.ts';
import { pick } from '../crew/auto.ts';
import { fitIn } from '../crew/people.ts';
import { doorsOf } from '../crew/route.ts';
import { forecast, type Forecast } from './forecast.ts';
import { roomIndex, SIZE } from './rooms.ts';

const low = (id: string): string => { const n = compDef(id).name; return n.charAt(0).toLowerCase() + n.slice(1); };
export interface Helper {
  team: number; callsign: string;
  /** Seconds until they are there, and until the fire is out with them. Null: they do not beat it either. */
  there: number; out: number | null;
  /** What stops or slows down while they are away. */
  cost: string; order: Order;
}
export interface Call {
  comp: string; team: number; callsign: string;
  /** How it ends as things stand: "is lost in about 2 minutes". */
  end: string; t: number | null;
  /** Teams that would turn it, the best first. */
  helpers: Helper[];
  /** Seconds until the fire chokes with every door of the room sealed. Asked only when nobody can turn it. */
  choke: number | null;
  text: string;
}
/** What this door does in this state, in one true sentence. Shut and sealed are two different things: only sealed takes the air, and the people. */
export function doorMeans(s: SimState, door: string, state: 'open' | 'shut' | 'sealed'): string {
  const [a, b] = door.split('-') as [string, string], fire = (id: string): number => s.comps[roomIndex[id]!]!.fire, x = fire(a) >= fire(b) ? a : b, burns = fire(x) > 0 && compDef(x).level > 0;
  if (state === 'open') return burns ? 'Teams run straight through, and so do smoke and heat' : 'Air and people pass freely';
  if (state === 'shut') return burns ? 'Holds back smoke and heat. Teams still get through, and the fire keeps its air' : 'Slows smoke, heat and water. Teams still get through';
  if (!burns) return 'Nobody gets through, and no air, smoke or water either'; const left = doorsOf(x).filter((d) => d.id !== door && s.doors.find((y) => y.id === d.id)!.state !== 'sealed').length;
  if (left) return `Nobody gets through. The fire keeps its air until ${left === 1 ? 'the last other door' : `the ${left} other doors`} of the ${low(x)} ${left === 1 ? 'is' : 'are'} sealed too`;
  const t = forecast(s, 480, { doors: { [door]: 'sealed' } }).out.find((y) => y.comp === x)?.t; return `Nobody gets through. It cuts off the last air: the fire ${t !== undefined ? `chokes in about ${clock(t)}` : 'gets no more of it'}`;
}
/** Where a fire is heading: out before it does more harm, or not. */
function fate(s: SimState, comp: string, f: Forecast): { won: boolean; out: number | null; end: string; t: number | null } {
  const c = s.comps[roomIndex[comp]!]!, out = f.out.find((x) => x.comp === comp)?.t ?? null, lost = c.health > 0 ? f.lost.find((x) => x.comp === comp)?.t ?? null : null, sp = f.spreads.find((x) => x.from === comp && x.comp !== comp), t = Math.min(lost ?? Infinity, sp?.t ?? Infinity);
  return { won: out !== null && out < t, out, t: t === Infinity ? null : t, end: t === Infinity ? 'is held at best, until they drop' : t === lost ? `is lost in about ${clock(t)}` : `lets the fire into ${low(sp!.comp)} in about ${clock(t)}` };
}
/** What the ship does without this team, in a few words. */
export function costOf(s: SimState, t: Team, comp: string): string {
  const was = crewRates(s), gone: Team = { ...t, comp, route: [], task: { kind: 'firefight', comp } }, now = crewRates({ ...s, teams: s.teams.map((x) => (x === t ? gone : x)) }), out: string[] = [], n = (v: number): string => `${Math.round(v * 100)} percent`;
  if (now.deck < was.deck - 0.02) out.push(`loading drops to ${n(now.deck)}`, `tows to ${n(now.tow)}`); if (now.repair < was.repair - 0.02) out.push(`airframe repairs drop to ${n(now.repair)}`);
  if (now.reactor < was.reactor) out.push('the reactor loses about 2 notches'); if (now.pumps < was.pumps - 0.02) out.push('nobody mans the pumps'); if (now.sensors < was.sensors - 0.02) out.push(`the picture drops to ${n(now.sensors)}`);
  if (t.task.kind === 'fix') out.push(`the repair in ${low(t.task.comp)} stops`); if (t.kind === 'medical') out.push('nobody carries the wounded'); return out.join(', ') || 'nothing stops for it';
}
/** Null when the fire is won as things stand, when nobody is on it, or when no more people fit in. */
export function secondTeam(s: SimState, comp: string, f: Forecast = forecast(s), again = false): Call | null {
  const c = s.comps[roomIndex[comp]!]!, on = s.teams.filter((t) => t.task.kind === 'firefight' && t.task.comp === comp && fitIn(t) > 0); if (c.fire <= 0 || !on.length || on.length >= (SIZE[roomIndex[comp]!]! > 2 ? FIRE.roomBig : FIRE.room)) return null;
  const now = fate(s, comp, f); if (now.won) return null; const lead = on[0]!, helpers: Helper[] = [], skip: number[] = [];
  for (let k = 0; k < 3 && helpers.length < 2; k++) {
    const p = pick(s, comp, 'firefight', 0.6, skip); if (!p) break; skip.push(p.t.id); const g = fate(s, comp, forecast(s, 480, { send: [{ team: p.t.id, comp }] }));
    if (g.won) helpers.push({ team: p.t.id, callsign: p.t.callsign, there: p.seconds, out: g.out, cost: costOf(s, p.t, comp), order: { type: 'team', team: p.t.id, task: { kind: 'firefight', comp } } });
  }
  helpers.sort((a, b) => a.out! - b.out!);
  const doors: Record<string, 'sealed'> = {}; for (const d of doorsOf(comp)) doors[d.id] = 'sealed'; const choke = helpers.length || compDef(comp).level === 0 ? null : forecast(s, 480, { doors, nobody: true }).out.find((x) => x.comp === comp)?.t ?? null;
  const best = helpers[0], other = helpers[1], who = again ? 'Still losing it' : on.length > 1 ? 'We cannot beat this' : 'We cannot beat this alone';
  const text = `${who}: ${low(comp)} ${now.end}. ${best ? `${best.callsign} could be there in ${clock(best.there)} and have it out in about ${clock(best.out!)}, but ${best.cost}.${other ? ` Or ${other.callsign}: ${other.cost}.` : ''}` : `Nobody who is free can turn it.${choke !== null ? ` Sealed off, it chokes in about ${clock(choke)}.` : ''}`}`;
  return { comp, team: lead.id, callsign: lead.callsign, end: now.end, t: now.t, helpers, choke, text };
}
