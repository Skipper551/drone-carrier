/** What triggers and conditions test. Numbers have a little slack once true, so a rule does not flicker at its limit. */
import { DEG, hypot, KN } from '../../core/math.ts';
import { airborne, frameOf, onBoard, spotDef } from '../../core/state.ts';
import { SPOTS } from '../../data/layout.ts';
import type { SpotDef } from '../../data/layout.ts';
import { ARMS } from '../../data/missions.ts';
import type { BusId, Drone, RuleChip, SimState, Tasking } from '../../types.ts';
import { isMagazine, NEIGHBOURS, roomIndex, ROOMS } from '../damage/rooms.ts';
import { occupantOf } from '../deck/api.ts';
import { nightNow } from '../ship/api.ts';
import { launchCheck, landCheck, marginSeconds, missionForTasking, pickCatapult, shotsLeft } from './reads.ts';
import type { Subject } from './subjects.ts';

type Args = RuleChip['args'];
/** True or false for a state. A text names one happening, so the next one counts again. */
export type Test = (s: SimState, x: Subject, a: Args, was: boolean) => boolean | string;

export const n = (a: Args, k: string): number => Number(a[k]);
const over = (v: number, a: Args, k: string, slack: number, was: boolean): boolean => v > n(a, k) - (was ? slack : 0);
const under = (v: number, a: Args, k: string, slack: number, was: boolean): boolean => v < n(a, k) + (was ? slack : 0);
const compare = (v: number, a: Args, k: string, slack: number, was: boolean): boolean => (a['cmp'] === 'above' ? over(v, a, k, slack, was) : under(v, a, k, slack, was));

export const at = (d: Drone): SpotDef | null => (d.place.kind === 'spot' ? spotDef(d.place.spot) : null);
export const onCatapult = (d: Drone): boolean => { const k = at(d)?.kind; return frameOf(d).vertical ? k === 'pad' : k === 'cat'; };
export const inStack = (d: Drone): boolean => airborne(d) && d.phase === 'marshal' && d.leg === 0;
/** Everybody who still has to come down, on final and going round as well: the ship must hold her course for them too. */
export const toLand = (s: SimState): number => { let c = 0; for (const d of s.drones) if (airborne(d) && (d.phase === 'marshal' || d.phase === 'final' || d.phase === 'waveOff' || d.phase === 'bolter' || (d.phase === 'hover' && d.leg === 1))) c++; return c; };
export const inZone = (s: SimState, d: Drone, zone: string): boolean => {
  if (zone === 'air') return airborne(d); if (zone === 'stack') return inStack(d); if (!onBoard(d)) return false; const p = at(d);
  switch (zone) {
    case 'deck': return d.level === 0; case 'hangar': return d.level === 1; case 'plug': return !!p?.charger; case 'cat': return p?.kind === 'cat' || p?.kind === 'pad';
    case 'parked': return !!p && p.kind !== 'cat' && p.kind !== 'pad' && p.kind !== 'lift';
    case 'still': return !!p && p.kind !== 'cat' && p.kind !== 'pad' && !d.job && !d.plan.length && !d.charge && d.phase === 'none' && !s.deck.moves.some((m) => m.drone === d.id);
    default: return false;
  }
};
/** Does a spot belong to a group, seen from this drone, or from a small one when there is none. */
export function inGroup(p: SpotDef, group: string, d: Drone | null = null): boolean {
  const heavy = d ? frameOf(d).vertical : false; if (p.kind === 'cat' || p.kind === 'pad' || p.kind === 'lift' || (p.kind === 'heavy') !== heavy) return false;
  switch (group) {
    case 'charger': return p.charger; case 'deckCharger': return p.charger && p.level === 0; case 'ready': return p.level === 0 && !p.charger && p.x > 0;
    case 'aft': return p.level === 0 && p.x < 0; case 'bow': return p.level === 0 && p.x > 0; case 'deck': return p.level === 0; case 'hangar': return p.level === 1; default: return false;
  }
}
function freeIn(s: SimState, group: string): number {
  let c = 0; for (const p of SPOTS) if (inGroup(p, group) && !s.deck.closedSpots[p.id] && !occupantOf(s, p.id) && !s.deck.moves.some((m) => m.to === p.id || m.onward === p.id)) c++; return c;
}
const catFree = (s: SimState): boolean => s.deck.cats.some((c) => c.health > 0.2 && !occupantOf(s, c.id) && !s.deck.moves.some((m) => m.to === c.id));

/** Rooms to walk through to the nearest magazine, from every room. */
const TO_MAGAZINE: number[] = (() => {
  const far: number[] = Array.from({ length: ROOMS }, (_, i) => (isMagazine(i) ? 0 : 99));
  for (let k = 0; k < ROOMS; k++) for (let i = 0; i < ROOMS; i++) for (const e of NEIGHBOURS[i]!) far[i] = Math.min(far[i]!, far[e.to]! + 1); return far;
})();

export const launchGood = (s: SimState, d: Drone): number => { const from = onCatapult(d) ? (at(d)!.id as 'C1' | 'C2' | 'PAD') : pickCatapult(s, d); return from ? launchCheck(s, d.id, from).odds.good * 100 : 0; };
export const landGood = (s: SimState, d: Drone): number => landCheck(s, d.id).odds.good * 100;
/** Drones that are doing something about a tasking. */
export function onTasking(s: SimState, k: Tasking): Drone[] {
  return s.drones.filter((d) => { if (!d.mission) return false; const m = missionForTasking(s, d, k); return !('code' in m) && JSON.stringify(m) === JSON.stringify(d.mission); });
}
const away = (s: SimState, x: Subject): number => { const p = x.drone ? x.drone.pose : x.contact; return p && !(x.drone && onBoard(x.drone)) ? hypot(p.x - s.ship.x, p.y - s.ship.y) / 1000 : 0; };
const side = (x: Subject): string => x.contact!.playerId ?? x.contact!.guess;
const sure = (x: Subject): number => (x.contact!.playerId ? 1 : x.contact!.confidence) * 100;

export const TRIGGER: Record<string, Test> = {
  batteryBelow: (_s, x, a, was) => under(x.drone!.battery * 100, a, 'value', 3, was),
  batteryAbove: (_s, x, a, was) => over(x.drone!.battery * 100 + 0.5, a, 'value', 5, was),
  spareBelow: (s, x, a, was) => airborne(x.drone!) && under(marginSeconds(s, x.drone!), a, 'seconds', 20, was),
  hullBelow: (_s, x, a, was) => under(x.drone!.hull * 100, a, 'value', 3, was),
  landed: (_s, x) => onBoard(x.drone!) && x.drone!.phase === 'none' && x.drone!.landing !== null && 'down',
  launched: (_s, x) => airborne(x.drone!) && x.drone!.sorties > 0 && 'up',
  onStation: (_s, x) => x.drone!.phase === 'station',
  stacked: (_s, x) => inStack(x.drone!),
  boltered: (_s, x) => x.drone!.bolters > 0 && String(x.drone!.bolters),
  ready: (_s, x) => { const d = x.drone!; return onCatapult(d) && d.phase === 'none' && d.fold < 0.01 && !d.job; },
  linkLost: (_s, x) => x.drone!.link === 'lost',
  linkBack: (_s, x) => airborne(x.drone!) && x.drone!.link === 'lost',
  empty: (_s, x) => ARMS.some((r) => r.store in x.drone!.stores) && shotsLeft(x.drone!) === 0,
  workDone: (_s, x) => x.drone!.job !== null && x.drone!.job.kind !== 'lash',
  towWaits: (s, x, a) => s.deck.moves.some((m) => m.drone === x.drone!.id && m.waited >= n(a, 'seconds') && (m.phase === 'waiting' || m.phase === 'liftWait')),
  fire: (_s, x) => x.comp!.fire > 0,
  smoke: (_s, x, a, was) => over(x.comp!.smoke * 100, a, 'value', 10, was),
  water: (_s, x, a, was) => over(x.comp!.water * 100, a, 'value', 5, was),
  list: (s, _x, a, was) => over(Math.abs(s.ship.list) / DEG, a, 'degrees', 1, was),
  heat: (s, _x, a, was) => over(s.power.heat * 100, a, 'value', 10, was),
  capacitorBelow: (s, _x, a, was) => under(s.power.capacitor * 100, a, 'value', 15, was),
  stackOf: (s, _x, a) => toLand(s) >= n(a, 'count'),
  onFinal: (s) => s.drones.some((d) => d.phase === 'final' || d.phase === 'rollout' || inStack(d) || (d.cleared && airborne(d))),
  stripFoul: (s) => s.deck.strip.foul.length > 0,
  stripClear: (s) => s.deck.strip.foul.length === 0,
  placeFree: (s, _x, a) => freeIn(s, String(a['group'])) > 0,
  liftThere: (s, _x, a) => { const l = s.deck.lifts.find((y) => y.id === a['lift']); return !!l && l.pos === n(a, 'level') && l.target === n(a, 'level'); },
  every: (s, _x, a) => String(Math.floor(s.time / Math.max(1, n(a, 'seconds')))),
  newContact: () => true,
  hostile: (_s, x) => side(x) === 'hostile',
  near: (s, x, a, was) => away(s, x) < n(a, 'km') + (was ? 0.3 : 0),
  offered: (_s, x) => x.tasking!.status === 'offered',
  unmanned: (s, x) => x.tasking!.status === 'active' && onTasking(s, x.tasking!).length === 0,
};

export const CONDITION: Record<string, Test> = {
  battery: (_s, x, a, was) => compare(x.drone!.battery * 100, a, 'value', 3, was),
  hull: (_s, x, a, was) => compare(x.drone!.hull * 100, a, 'value', 3, was),
  wear: (_s, x, a, was) => compare(x.drone!.wear * 100, a, 'value', 3, was),
  shots: (_s, x, a) => compare(shotsLeft(x.drone!), a, 'count', 0, false),
  range: (s, x, a, was) => compare(away(s, x), a, 'km', 0.3, was),
  zone: (s, x, a) => inZone(s, x.drone!, String(a['zone'])),
  type: (_s, x, a) => x.drone!.type === a['type'],
  armed: (_s, x) => x.drone!.armed,
  folded: (_s, x) => x.drone!.fold > 0.5,
  mission: (_s, x) => x.drone!.mission !== null,
  tasked: (s, x) => s.taskings.some((k) => k.status === 'active' && onTasking(s, k).includes(x.drone!)),
  charging: (_s, x) => x.drone!.charge > 0,
  launchOdds: (s, x, a, was) => onBoard(x.drone!) && compare(launchGood(s, x.drone!), a, 'value', 1, was),
  landOdds: (s, x, a, was) => airborne(x.drone!) && compare(landGood(s, x.drone!), a, 'value', 2, was),
  placeFree: (s, _x, a) => freeIn(s, String(a['group'])) >= n(a, 'count'),
  stack: (s, _x, a) => compare(toLand(s), a, 'count', 0, false),
  stripClear: (s) => s.deck.strip.foul.length === 0,
  catFree: (s) => catFree(s),
  wind: (s, _x, a, was) => compare(s.ship.wod.speed / KN, a, 'knots', 1, was),
  speed: (s, _x, a, was) => compare(s.ship.speed / KN, a, 'knots', 0.5, was),
  list: (s, _x, a, was) => compare(Math.abs(s.ship.list) / DEG, a, 'degrees', 0.5, was),
  motion: (s, _x, a, was) => compare(s.ship.deckMotion * 100, a, 'value', 5, was),
  bus: (s, _x, a) => compare(s.power.got[a['bus'] as BusId], a, 'notches', 0, false),
  capacitor: (s, _x, a, was) => compare(s.power.capacitor * 100, a, 'value', 5, was),
  heat: (s, _x, a, was) => compare(s.power.heat * 100, a, 'value', 5, was),
  nearMagazine: (_s, x, a) => TO_MAGAZINE[roomIndex[x.comp!.id]!]! <= n(a, 'rooms'),
  night: (s) => nightNow(s) > 0.5,
  anyFire: (s) => s.comps.some((c) => c.fire > 0),
  teamFree: (s, _x, a) => s.teams.some((t) => t.kind === a['team'] && t.taskSource.by !== 'player' && ['standby', 'rest', 'handle', 'man'].includes(t.task.kind) && t.members.filter((m) => m.state === 'fit').length >= 2),
  fatigue: (s, _x, a, was) => compare((s.teams.reduce((v, t) => v + t.fatigue, 0) / Math.max(1, s.teams.length)) * 100, a, 'value', 3, was),
  side: (_s, x, a) => side(x) === a['side'],
  sure: (_s, x, a, was) => compare(sure(x), a, 'value', 3, was),
};
export const holds = (s: SimState, x: Subject, c: RuleChip, was: boolean): boolean => { const v = CONDITION[c.kind]!(s, x, c.args, c.not ? !was : was); return c.not ? !v : !!v; };
