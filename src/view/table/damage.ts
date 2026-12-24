import type { BusId, CrewTask, Reason, SimState, SystemId } from '../../sim/index.ts';
import { compDef, q } from '../../sim/index.ts';
import { COMPS } from '../../sim/data/layout.ts';
import type { Call } from '../../sim/systems/damage/call.ts';
import type { Forecast, Trouble, Wounded } from '../../sim/systems/damage/forecast.ts';
import type { TeamPreview, Trapped } from '../../sim/systems/crew/api.ts';
import { mmss } from './ctx.ts';

export const MAG_ROOM = { magFwd: 'MGF', magAft: 'MGA' } as const;
export const roomName = (id: string): string => { const n = compDef(id).name; return n.charAt(0).toLowerCase() + n.slice(1); };

export interface Hurt { comp: string; n: number; /** Seconds the worst of them has. */ left: number; /** Callsign of whoever is seeing to them, and whether that is in time. */ care: string | null; inTime: boolean; /** The worst off, in a sentence. */ text: string }
export interface MagNow { id: 'magFwd' | 'magAft'; seconds: number | null; danger: number; /** 0 dry, 1 flooded for good. */ flooded: number; valves: boolean }
/** Everything that goes wrong aboard, worked out once a second and read by the plan, the cards and the menus alike. */
export interface Watch { key: string; f: Forecast; list: Trouble[]; by: Map<string, Trouble>; /** First new fire in each room: where it comes from and when. */ catches: Map<string, { from: string | null; t: number }>; mags: Record<string, MagNow>; trapped: Trapped[]; hurt: Hurt[]; lying: Wounded[]; /** The fire that one team cannot beat, and who could help. */ call: Call | null; /** If nobody fights anything: which magazine goes, and when. */ quiet: { id: 'magFwd' | 'magAft'; seconds: number } | null }

let asked: { s: SimState; key: string; t: number; call: Call | null } | null = null;
/** Who could help looks ahead several times, so it is asked again only every few seconds or when somebody new goes to a fire. */
function callNow(s: SimState, fires: string[], f: Forecast): Call | null {
  const key = s.teams.filter((t) => t.task.kind === 'firefight').map((t) => `${t.id}${'comp' in t.task ? t.task.comp : ''}`).join() + fires.join(); if (asked && asked.s === s && asked.key === key && s.time >= asked.t && s.time - asked.t < 4) return asked.call;
  let call: Call | null = null; for (const x of fires) if ((call = q.secondTeam(s, x, f))) break; asked = { s, key, t: s.time, call }; return call;
}
let last: { s: SimState; w: Watch } | null = null; const effects = new Map<string, string>();
export function watch(s: SimState): Watch {
  let key = `${s.seed}/${Math.floor(s.time)}/`; for (const d of s.doors) key += d.state.charAt(1); for (const t of s.teams) key += t.task.kind.charAt(0) + ('comp' in t.task ? t.task.comp : '') + t.comp; for (const m of s.magazines) key += (m.flooding > 0 ? 1 : 0) + (s.comps.find((c) => c.id === MAG_ROOM[m.id])!.flooding ? 'v' : '');
  if (last && last.s === s && last.w.key === key) return last.w;
  const f = q.forecast(s), list = q.troubles(s, f), catches: Watch['catches'] = new Map(), mags: Watch['mags'] = {}, hurt: Hurt[] = []; for (const x of f.spreads) if (!catches.has(x.comp)) catches.set(x.comp, { from: x.from, t: x.t });
  for (const m of s.magazines) { const w = q.magazineWarning(s, m.id, f), c = s.comps.find((x) => x.id === MAG_ROOM[m.id])!; if (w || m.flooding > 0 || c.flooding) mags[MAG_ROOM[m.id]] = { id: m.id, seconds: w?.seconds ?? null, danger: m.danger, flooded: m.flooding, valves: c.flooding }; }
  const lying = q.woundedNow(s, f), fires = list.filter((x) => x.kind === 'fire'), call = callNow(s, fires.map((x) => x.comp), f);
  for (const x of lying) { let h = hurt.find((y) => y.comp === x.comp); if (!h) hurt.push((h = { comp: x.comp, n: 0, left: x.lives, care: x.carer?.callsign ?? null, inTime: !!x.carer && x.carer.inTime && !x.carer.own, text: x.text })); h.n++; }
  const quiet = fires.some((x) => !x.working.length && !x.coming.length) ? q.unfought(s) : null;
  effects.clear(); last = { s, w: { key, f, list, by: new Map(list.map((x) => [x.comp, x])), catches, mags, trapped: q.trappedNow(s), hurt, lying, call, quiet } }; return last.w;
}

/** What moving this door changes for the fire, from the same forecast with that one door different. Empty when nothing. */
export function doorEffect(s: SimState, door: string, state: 'open' | 'shut' | 'sealed'): string {
  const w = watch(s); if (!w.list.some((x) => x.kind === 'fire') || s.doors.find((d) => d.id === door)?.state === state) return ''; const k = door + state, known = effects.get(k); if (known !== undefined) return known;
  const g = q.forecast(s, 480, { doors: { [door]: state } }), then = (id: string): number => g.spreads.find((x) => x.comp === id)?.t ?? Infinity; let text = '';
  for (const id of ['magAft', 'magFwd'] as const) { const a = w.f[id] ?? Infinity, b = g[id] ?? Infinity; if (w.mags[MAG_ROOM[id]]?.seconds != null && b === Infinity) text ||= `Saves the ${roomName(MAG_ROOM[id])}`; else if (b < a - 15) text ||= `Brings the ${roomName(MAG_ROOM[id])} closer to going up`; }
  for (const [id, x] of w.catches) { const b = then(id); if (b === Infinity) text ||= `Keeps the fire out of ${roomName(id)}`; else if (b > x.t + 20) text ||= `Holds the fire off ${roomName(id)} for another ${mmss(b - x.t)}`; }
  for (const x of g.spreads) { const a = w.catches.get(x.comp)?.t ?? Infinity; if (x.t < a - 20) text ||= `Lets the fire into ${roomName(x.comp)} in ${mmss(x.t)}`; }
  effects.set(k, text); return text;
}

/** How far a kind of team is from the right one for a job, in seconds of walking we would accept instead. */
const SUIT: Partial<Record<CrewTask['kind'], Partial<Record<string, number>>>> = {
  firefight: { repair: 0, engineering: 50, deck: 45, medical: 200 }, patch: { repair: 0, engineering: 45, deck: 90 }, fix: { repair: 0, engineering: 20 }, treat: { medical: 0, repair: 90, deck: 70 },
};
/** The team to send: near, free and trained for it. Those already on damage stay there. */
export function bestTeam(s: SimState, task: CrewTask): { id: number; name: string; p: TeamPreview } | null {
  let best: { id: number; name: string; p: TeamPreview } | null = null, cost = Infinity;
  for (const t of s.teams) {
    const suit = SUIT[task.kind]?.[t.kind]; if (suit === undefined || t.trapped || ['firefight', 'patch', 'treat', 'abandon'].includes(t.task.kind)) continue; const p = q.teamPreview(s, t.id, task); if (!p.ok) continue;
    const c = p.seconds + suit + (t.comp === 'RCT' && t.kind === 'engineering' ? 90 : 0) + t.fatigue * 40 + (t.task.kind === 'fix' || t.task.kind === 'reload' ? 25 : 0); if (c < cost) { cost = c; best = { id: t.id, name: t.callsign, p }; }
  }
  return best;
}
/** Open doors out of a room, the ones that can be shut now. */
export const openDoors = (s: SimState, comp: string): string[] => s.doors.filter((d) => d.state === 'open' && d.id.split('-').includes(comp) && !q.doorRefusal(s, d.id, 'shut')).map((d) => d.id);

const FEEDS: Record<BusId, SystemId[]> = { propulsion: ['engines', 'steering'], catapults: ['capacitors'], charging: ['chargers'], sensors: ['sensors'], weapons: ['magFwd', 'magAft'], life: ['life', 'pumps'] };
/** The rooms behind a power line, when damage there makes the power do less than it should. */
export function behindBus(s: SimState, bus: BusId): { share: number; text: string } | null {
  let worst: { share: number; text: string } | null = null;
  for (const d of COMPS) { if (bus === 'weapons' || !FEEDS[bus].includes(d.system)) continue; const c = s.comps.find((x) => x.id === d.id)!; if (c.health < 0.985 && (!worst || c.health < worst.share)) worst = { share: c.health, text: `${d.name} ${c.health <= 0.02 ? 'is destroyed' : `at ${Math.round(c.health * 100)}%`}. ${c.fire > 0 ? 'It is burning.' : s.teams.some((t) => t.task.kind === 'fix' && t.task.comp === d.id) ? 'A team is repairing it.' : 'Nobody is repairing it.'}` }; }
  return worst;
}
/** Why the reactor gives less than it could. */
export function reactorWhy(s: SimState): string {
  if (s.power.scram > 0) return ''; const c = s.comps.find((x) => x.id === 'RCT')!; if (c.health < 0.985) return `Reactor at ${Math.round(c.health * 100)}%`; return q.crewRates(s).reactor < 1 ? 'Nobody watches the reactor' : '';
}
/** What slows the crew's work, in words. Empty when everybody does what they should. */
export function crewSlow(s: SimState): string[] {
  const r = q.crewRates(s), out: string[] = [], n = (v: number): string => `${Math.round(v * 100)}%`; if (r.deck < 0.95) out.push(`Loading at ${n(r.deck)}`); if (r.tow < 0.95) out.push(`Towing at ${n(r.tow)}`); if (r.repair < 0.95) out.push(`Airframe repairs at ${n(r.repair)}`); if (r.sensors < 0.95) out.push(`Picture at ${n(r.sensors)}`); return out;
}
export type { Reason };
