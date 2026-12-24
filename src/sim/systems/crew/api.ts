/** What the crew's state means for everything else, and what the interface can ask about them. Pure. */
import { reason } from '../../core/log.ts';
import { clamp01, hypot, lerp } from '../../core/math.ts';
import { compDef, findDrone, mountDef, systemHealth } from '../../core/state.ts';
import { GEAR, HURT, SKILL, TEAMS, TIRED, WALK } from '../../data/crew.ts';
import type { CompState, CrewMember, CrewTask, DroneJob, Order, Reason, Ref, SimState, Team, TeamKind } from '../../types.ts';
import { isMagazine, roomIndex, SIZE } from '../damage/rooms.ts';
import { AIR, FIRE, HEAT, MAGAZINE } from '../../data/damage.ts';
import { brokenGear } from '../damage/gear.ts';
import { MOUNTS } from '../../data/layout.ts';
import { compAt } from '../../core/state.ts';
import { findWay, hasSky, region } from './route.ts';
import { fitIn, hurtWith, peopleIn, standAt, whereIs } from './people.ts';

export { headcount, peopleIn } from './people.ts';

const num = ['Nobody', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
export const count = (n: number): string => num[n] ?? String(n);
/** A length of time the way people say it: rounded, because nobody can promise more. */
export const clock = (sec: number): string => {
  const t = Math.max(1, Math.round(sec)); if (t < 20) return `${t} second${t === 1 ? '' : 's'}`; if (t < 58) return `${Math.round(t / 5) * 5} seconds`;
  const r = Math.round(t / 10) * 10; return r >= 300 || r % 60 === 0 ? `${Math.round(r / 60)} minute${Math.round(r / 60) === 1 ? '' : 's'}` : `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`;
};
const low = (id: string): string => { const n = compDef(id).name; return n.charAt(0).toLowerCase() + n.slice(1); };
export const teamRef = (t: Team): Ref => ({ kind: 'team', id: t.id });
export const teamDef = (t: Team): (typeof TEAMS)[number] => TEAMS[t.id - 1]!;

// ---------------------------------------------------------------- how well they work

/** Tired people work slower, but only once they are really tired. */
export const freshness = (t: Team): number => 1 - (1 - TIRED.worst) * clamp01((t.fatigue - TIRED.from) / (1 - TIRED.from));
/** Share of a full, fresh team, without skill. 1 at the start of a watch. */
export const strength = (t: Team): number => (fitIn(t) / t.members.length) * freshness(t);
/** How much this team gets done at a job, 1 is a full repair team with an ordinary lead. */
export const vigour = (t: Team, job: keyof typeof SKILL): number => strength(t) * SKILL[job][t.kind] * t.lead.skill;
export const arrived = (t: Team): boolean => t.route.length === 0;

/** Where a task has to be done. Null: anywhere. */
export function placeOf(s: SimState, t: Team | null, k: CrewTask): string | null {
  switch (k.kind) {
    case 'firefight': case 'patch': case 'fix': case 'treat': case 'man': return k.comp;
    case 'handle': return t ? teamDef(t).home : k.level ? 'HG2' : 'FD2';
    case 'service': case 'clear': { const d = findDrone(s, k.drone); return d ? compAt(d.level, d.pose.x, d.pose.y)?.id ?? null : null; }
    case 'reload': { const m = MOUNTS.find((x) => x.id === k.mount); return m ? mountRoom(k.mount) : null; }
    case 'rest': return 'QTR';
    default: return null;
  }
}
export const mountRoom = (id: string): string => { const m = mountDef(id); return compAt(0, Math.max(-109, Math.min(109, m.x)), Math.max(-26.9, Math.min(26.9, m.y)))!.id; };

/** Share of the people of one kind who are at their usual work. */
function onDuty(s: SimState, kind: TeamKind, ok: (t: Team) => boolean): number {
  let sum = 0, n = 0; for (const t of s.teams) if (t.kind === kind) { n++; if (ok(t)) sum += strength(t); } return n ? sum / n : 0;
}
const atDeckWork = (t: Team): boolean => t.task.kind === 'handle' || t.task.kind === 'standby' || t.task.kind === 'service' || t.task.kind === 'clear' || t.task.kind === 'reload';
/** Speed of hands-on deck work, 1 is normal. A team sent to a drone or a wreck helps there on top. */
export function crewWork(s: SimState, kind: DroneJob['kind'] | 'wreck', drone = 0): number {
  let r = kind === 'repair'
    ? lerp(0.4, 1, onDuty(s, 'repair', (t) => t.task.kind === 'standby' || t.task.kind === 'fix' || t.task.kind === 'service')) * (0.4 + 0.6 * systemHealth(s, 'workshop'))
    : lerp(0.35, 1, onDuty(s, 'deck', atDeckWork));
  if (drone) for (const t of s.teams) if ((t.task.kind === 'service' || t.task.kind === 'clear') && t.task.drone === drone && arrived(t) && placeOf(s, t, t.task) === t.comp) r += 0.5 * strength(t);
  return r;
}
/** Tow speed as a share of normal: robots pull, people walk the wings. */
export const crewTow = (s: SimState): number => lerp(0.5, 1, onDuty(s, 'deck', atDeckWork));
/** A mount reloads at this share of its normal speed. A team told to do it, and there, does it in full. */
export function crewReload(s: SimState, mount: string): number {
  let r = 0.35 * onDuty(s, 'deck', atDeckWork); for (const t of s.teams) if (t.task.kind === 'reload' && t.task.mount === mount && arrived(t) && t.comp === mountRoom(mount)) r = Math.max(r, strength(t)); return r;
}
/** Reactor output with whoever is watching it. Left alone it is run down a little to be safe. */
export function crewReactor(s: SimState): number { for (const t of s.teams) if (t.kind === 'engineering' && t.comp === 'RCT' && fitIn(t) >= 2) return 1; return 0.9; }
/** Pump hands: 1 when an engineering or repair team mans the pump room. */
export function pumpHands(s: SimState): number { let r = 0; for (const t of s.teams) if (t.comp === 'PMP' && arrived(t) && t.task.kind === 'man') r = Math.max(r, strength(t) * (t.kind === 'engineering' || t.kind === 'repair' ? 1 : 0.5)); return r; }
/** How fast and how well contacts are classified, 1 is normal, never quite 0. */
export function crewSensors(s: SimState): number {
  const c = s.comps[roomIndex['OPS']!]!; return Math.max(0.1, onDuty(s, 'operations', (t) => t.comp === 'OPS' && t.task.kind !== 'rest') * (0.3 + 0.7 * c.health) * (1 - 0.6 * c.smoke));
}
/** Operations teams at their desks. Standing rules run on them, six each. */
export const opsManned = (s: SimState): number => { let n = 0; for (const t of s.teams) if (t.kind === 'operations' && t.comp === 'OPS' && fitIn(t) >= 2) n++; return n; };
/** The bridge has no light and no picture: no power for life support, or the operations room is gone. */
export function bridgeDark(s: SimState): Reason | null {
  const c = s.comps[roomIndex['OPS']!]!;
  if (c.health < 0.15) return reason('opsLost', 'The operations room is burnt out, the bridge has lost its picture', [{ kind: 'comp', id: 'OPS' }], { actual: Math.round(c.health * 100), limit: 15 });
  if (s.power.got.life === 0) return reason('noLife', 'No power for life support. The bridge runs on emergency lights', [{ kind: 'bus', id: 'life' }], { fix: { type: 'power', bus: 'life', notches: 2 } });
  return null;
}
/** Everything the crew speeds up or slows down, for one panel. */
export interface CrewRates { deck: number; tow: number; repair: number; reactor: number; pumps: number; sensors: number }
export function crewRates(s: SimState): CrewRates { return { deck: crewWork(s, 'loadout'), tow: crewTow(s), repair: crewWork(s, 'repair'), reactor: crewReactor(s), pumps: pumpHands(s), sensors: crewSensors(s) }; }

// ---------------------------------------------------------------- orders: previews and refusals

export interface TeamPreview {
  ok: boolean;
  /** Why it would be refused. */
  why: Reason | null;
  /** Dangers and costs the player should know. Shown, never refused. */
  warn: Reason[];
  rooms: string[]; seconds: number;
  /** What this will do, in one line. */
  effect: string;
}
export function teamPreview(s: SimState, team: number, k: CrewTask): TeamPreview {
  const t = s.teams.find((x) => x.id === team), bad = (why: Reason): TeamPreview => ({ ok: false, why, warn: [], rooms: [], seconds: 0, effect: '' });
  if (!t) return bad(reason('noTeam', 'There is no such team'));
  const fit = fitIn(t); if (!fit) return bad(reason('nobodyFit', `${t.callsign} has nobody left on their feet`, [teamRef(t)], { actual: 0, limit: 1 }));
  const wrong = k.kind === 'abandon' ? null : taskRefusal(s, t, k); if (wrong) return bad(wrong);
  const to = k.kind === 'abandon' ? refuge(s, t) : placeOf(s, t, k); if (k.kind === 'abandon' && !to) return bad(reason('noWayOut', `${t.callsign} cannot get out, every way is sealed`, [teamRef(t)], fixSeal(s, t, 'FD2')));
  if (!to || to === t.comp) return { ok: true, why: null, warn: dangers(s, t, k, t.comp, null), rooms: [], seconds: 0, effect: effectOf(s, t, k) };
  const pace = paceOf(s, t, true), way = findWay(s, t.comp, t.pose, to, { pace });
  if (!way) { const x = fixSeal(s, t, to), id = x.fix?.type === 'door' ? x.fix.door : null; return bad(reason('sealed', `${t.callsign} cannot get to ${low(to)}. ${id ? `The door between ${id.split('-').map(low).join(' and ')} is sealed` : 'Every way is sealed'}`, [teamRef(t), ...(id ? [{ kind: 'door' as const, id }] : [])], x)); }
  return { ok: true, why: null, warn: dangers(s, t, k, to, way.worst), rooms: way.rooms, seconds: way.seconds, effect: effectOf(s, t, k) };
}
function fixSeal(s: SimState, t: Team, to: string): { fix?: Order } {
  const through = findWay(s, t.comp, t.pose, to, { seals: false }), id = through?.sealed[0]; return id ? { fix: { type: 'door', door: id, state: 'shut' } } : {};
}
/** Is there anything to do there for this team? */
export function taskRefusal(s: SimState, t: Team, k: CrewTask): Reason | null {
  const room = (id: string): Reason | null => (roomIndex[id] === undefined ? reason('noRoom', 'There is no such compartment') : null);
  switch (k.kind) {
    case 'firefight': { const r = room(k.comp); if (r) return r; const c = s.comps[roomIndex[k.comp]!]!; return c.fire === 0 && c.heat < Math.min(0.3, coolTo(k.comp) + 0.01) ? reason('noFire', `Nothing is burning in ${low(k.comp)}`, [{ kind: 'comp', id: k.comp }]) : null; }
    case 'patch': { const r = room(k.comp); if (r) return r; return s.comps[roomIndex[k.comp]!]!.breach <= 0 ? reason('noHole', `There is no hole in ${low(k.comp)}`, [{ kind: 'comp', id: k.comp }]) : null; }
    case 'fix': {
      const r = room(k.comp); if (r) return r; const c = s.comps[roomIndex[k.comp]!]!;
      if (c.fire > 0) return reason('burning', `Put the fire in ${low(k.comp)} out first`, [{ kind: 'comp', id: k.comp }], { actual: Math.round(c.fire * 100), limit: 0, fix: { type: 'team', team: t.id, task: { kind: 'firefight', comp: k.comp } } });
      return c.health >= healthCap(c) - 0.005 && !brokenGear(s, k.comp, compDef(k.comp).level).length ? reason('sound', c.worst < 0.5 ? `Nothing more can be done for ${low(k.comp)} at sea. It is at ${Math.round(c.health * 100)} percent` : `Nothing is broken in ${low(k.comp)}`, [{ kind: 'comp', id: k.comp }]) : null;
    }
    case 'treat': { const r = room(k.comp); if (r) return r; return woundedAt(s, k.comp) === 0 && !(t.kind === 'medical' && k.comp === 'SCK') ? reason('noWounded', `Nobody is hurt in ${low(k.comp)}`, [{ kind: 'comp', id: k.comp }]) : null; }
    case 'man': return room(k.comp);
    case 'service': case 'clear': { const d = findDrone(s, k.drone); return !d || d.place.kind === 'air' || d.place.kind === 'gone' ? reason('notAboard', `${d?.tail ?? 'That airframe'} is not aboard`) : k.kind === 'clear' && d.place.kind !== 'wreck' ? reason('noWreck', `${d.tail} is not a wreck`, [{ kind: 'drone', id: d.id }]) : null; }
    case 'reload': return MOUNTS.some((m) => m.id === k.mount) ? null : reason('noMount', 'There is no such mount');
    default: return null;
  }
}
/** What burnt out can only be patched up. */
export const healthCap = (c: { worst: number }): number => 0.5 + 0.5 * c.worst;
/** Wounded lying there without help. */
export function woundedAt(s: SimState, comp: string): number { let n = 0; for (const t of s.teams) for (const m of t.members) if (m.state === 'hurt' && m.care === 'team' && whereIs(s, t, m) === comp) n++; return n; }

type Air = Pick<CompState, 'fire' | 'smoke' | 'water' | 'air'>;
/** Seconds of life a wounded one loses per second on top of the clock, lying in this. `close` is the share of the fire that reaches them. */
export const bleedRate = (c: Air, close: number): number => c.fire * HURT.fireBleed * close + c.smoke * HURT.smokeBleed + (c.water > 0.5 ? HURT.waterBleed * c.water : 0) + (c.air < AIR.faint ? HURT.airBleed : 0);
/** Chance per second for one of a team to get hurt in this, by cause. */
export function harmRate(c: Air, kind: TeamKind, close: number): { fire: number; smoke: number; water: number; faint: number; all: number } {
  const g = GEAR[kind], fire = HURT.fire * c.fire * c.fire * c.fire * g * 1.6 * close, smoke = HURT.smoke * Math.max(0, c.smoke - HURT.smokeFrom) / (1 - HURT.smokeFrom) * g, water = c.water > HURT.waterFrom ? HURT.water : 0, faint = c.air < AIR.faint ? HURT.faint : 0;
  return { fire, smoke, water, faint, all: fire + smoke + water + faint };
}
/** Share of the fire in a room that reaches somebody standing here: all of it below deck, only near the seat in the hangar and on deck. */
export function closeTo(s: SimState, comp: string, x: number, y: number): number { const c = s.comps[roomIndex[comp]!]!; return compDef(comp).level === 2 || SIZE[roomIndex[comp]!]! < 2 || hypot(x - c.seat.x, y - c.seat.y) < FIRE.reach + FIRE.spread * c.fire ? 1 : 0.1; }
/** The same for a wounded one, wherever they lie. */
export function closeOf(s: SimState, t: Team, m: CrewMember): number {
  if (m.care === 'team' && !m.at) return t.task.kind === 'firefight' && arrived(t) ? 1 : closeTo(s, t.comp, t.pose.x, t.pose.y);
  const at = whereIs(s, t, m), by = typeof m.care === 'number' ? s.teams.find((x) => x.id === m.care) : null, p = by ? by.pose : standAt(at, t.id); return closeTo(s, at, p.x, p.y);
}
/** Must this team bring its own wounded out before it goes on? */
export function mustPull(s: SimState, t: Team): boolean {
  if (!hurtWith(t) || !fitIn(t) || t.task.kind === 'treat' || t.task.kind === 'abandon') return false; const m = t.members.find((x) => x.state === 'hurt' && x.care === 'team' && !x.at)!;
  return bleedRate(s.comps[roomIndex[t.comp]!]!, closeOf(s, t, m)) > HURT.harmful && refuge(s, t) !== null;
}

function dangers(s: SimState, t: Team, k: CrewTask, to: string, worst: { comp: string; fire: number } | null): Reason[] {
  const c = s.comps[roomIndex[to]!]!, out: Reason[] = [], ref: Ref = { kind: 'comp', id: to };
  if (worst && worst.fire > 0.3) out.push(reason('throughFire', `The way leads through the fire in ${low(worst.comp)}`, [{ kind: 'comp', id: worst.comp }], { actual: Math.round(worst.fire * 100) }));
  if (c.fire > 0.7) out.push(reason('tooHot', `The fire there is at ${Math.round(c.fire * 100)} percent. Somebody will get hurt`, [ref], { actual: Math.round(c.fire * 100), limit: 70 }));
  if (c.water > 0.6) out.push(reason('deep', `The room is ${Math.round(c.water * 100)} percent under water`, [ref], { actual: Math.round(c.water * 100), limit: 60 }));
  if (c.air < 0.35) out.push(reason('noAir', `Hardly any air left in there, ${Math.round(c.air * 100)} percent`, [ref], { actual: Math.round(c.air * 100), limit: 35 }));
  if (k.kind === 'firefight') { const there = s.teams.filter((x) => x !== t && x.task.kind === 'firefight' && x.task.comp === to).length, room = SIZE[roomIndex[to]!]! > 2 ? FIRE.roomBig : FIRE.room; if (there >= room) out.push(reason('crowded', `Only ${room} teams can work in there at a time`, [ref], { actual: there + 1, limit: room })); }
  if (hurtWith(t) && k.kind !== 'treat') out.push(reason('carrying', `${count(hurtWith(t))} of ${t.callsign} ${hurtWith(t) === 1 ? 'is' : 'are'} hurt and ${hurtWith(t) === 1 ? 'waits' : 'wait'} here for a stretcher`, [teamRef(t)]));
  if (t.fatigue > 0.7) out.push(reason('worn', `${t.callsign} is worn out and works at ${Math.round(freshness(t) * 100)} percent`, [teamRef(t)], { actual: Math.round(t.fatigue * 100), limit: 70 }));
  if (t.kind === 'engineering' && t.comp === 'RCT' && to !== 'RCT') out.push(reason('reactorAlone', 'Nobody watches the reactor then, it loses about 2 notches', [{ kind: 'comp', id: 'RCT' }]));
  if (t.kind === 'deck' && !['handle', 'service', 'clear', 'standby', 'reload'].includes(k.kind)) out.push(reason('deckShort', 'Tows and loading get slower without this team', [teamRef(t)]));
  return out;
}
function effectOf(s: SimState, t: Team, k: CrewTask): string {
  switch (k.kind) {
    case 'firefight': { const v = vigour(t, 'firefight'); return v > 0.8 ? 'Holds a middling fire, two teams put it out' : v > 0.4 ? 'Good for a small fire, or as a second team' : 'Not trained for it, better than nobody'; }
    case 'patch': return 'Closes the hole, the pumps do the rest'; case 'fix': return `Repairs ${low(k.comp)}`; case 'treat': return 'Carries the wounded to the sick bay';
    case 'rest': return 'Rests in the crew quarters'; case 'standby': return 'Holds here until told otherwise'; case 'abandon': return 'Drops everything and gets out'; case 'man': return `Stays in ${low(k.comp)}`;
    case 'reload': return 'Reloads the mount at full speed'; case 'service': case 'clear': return 'Speeds up the work there'; case 'handle': return 'Back to moving airframes';
  }
}
/** Heat at which a hose team leaves a room that is out. A magazine must not stay warm. */
export const coolTo = (comp: string): number => (isMagazine(roomIndex[comp]!) ? MAGAZINE.from : HEAT.safe);
/** Pace in m/s in the room it is in. */
export function paceOf(s: SimState, t: Team, hurry: boolean): number {
  const c = s.comps[roomIndex[t.comp]!]!; let carried = hurtWith(t); for (const o of s.teams) for (const m of o.members) if (m.care === t.id && m.state === 'hurt') carried++;
  return (hurry ? WALK.run : WALK.walk) * (1 - WALK.smoke * c.smoke) * (1 - WALK.water * c.water) * (carried ? 1 - WALK.carry : 1) * (0.7 + 0.3 * freshness(t));
}
/** Nearest room that is safe to stand in, out in the open for choice. */
export function refuge(s: SimState, t: Team): string | null {
  let best: string | null = null, sec = Infinity;
  for (const c of s.comps) { if (c.id === t.comp || c.fire > 0.05 || c.smoke > 0.25 || c.water > 0.25 || c.air < 0.6 || c.heat > 0.45) continue; const w = findWay(s, t.comp, t.pose, c.id, { pace: WALK.run }); if (!w) continue; const k = w.seconds + (w.worst?.fire ?? 0) * 200 + (compDef(c.id).level === 2 ? 15 : 0) + (isMagazine(roomIndex[c.id]!) ? 60 : 0); if (k < sec) { sec = k; best = c.id; } }
  return best;
}

// ---------------------------------------------------------------- doors and people behind them

/**
 * Who would be cut off if this door were sealed, or null when nobody would. Ask before giving the
 * order. `actual` is the number of people, `refs` their teams.
 */
export function sealCheck(s: SimState, door: string): Reason | null {
  const now = s.doors.find((d) => d.id === door); if (!now) return null; if (now.state === 'sealed') return null;
  const [a, b] = door.split('-') as [string, string], cut: Team[] = []; let n = 0, air = Infinity;
  for (const side of [a, b]) {
    const r = region(s, side, { door, sealed: true }); if (hasSky(r)) continue;
    for (const t of s.teams) if (r[t.comp] && !cut.includes(t) && t.members.some((m) => m.state !== 'dead' && whereIs(s, t, m) === t.comp)) cut.push(t);
    let here = 0; for (const id of Object.keys(r)) here += peopleIn(s, id); n += here; if (here) air = Math.min(air, airLeft(s, r, here));
    if (r[other(side, a, b)]) break;
  }
  if (!n) return null;
  const names = cut.map((t) => t.callsign).join(', ');
  return reason('behindDoor', `${count(n)} ${n === 1 ? 'person has' : 'people have'} no other way out: ${names || 'the wounded in there'}. Air for ${clock(air)}`, [{ kind: 'door', id: door }, ...cut.map(teamRef)], { actual: n, limit: 0 });
}
const other = (x: string, a: string, b: string): string => (x === a ? b : a);
/** Seconds until people in a sealed region faint, with the fires that burn there now. */
export function airLeft(s: SimState, rooms: Record<string, boolean>, people: number): number {
  let size = 0, air = 0, use = people * AIR.person; for (const id of Object.keys(rooms)) { const i = roomIndex[id]!, c = s.comps[i]!; size += SIZE[i]!; air += Math.max(0, c.air - AIR.faint) * SIZE[i]!; use += c.fire * FIRE.air; }
  return use > 0 ? Math.min(3600, air / use) : 3600;
}
export interface Trapped { team: number; callsign: string; comp: string; people: number; air: number; door: string | null; cause: import('../../types.ts').OrderSource | null }
/** Everybody who is shut in, how long they can breathe, and the door that would free them. */
export function trappedNow(s: SimState): Trapped[] {
  const out: Trapped[] = [];
  for (const t of s.teams) {
    if (!t.trapped) continue; const r = region(s, t.comp); let n = 0; for (const id of Object.keys(r)) n += peopleIn(s, id);
    const door = findWay(s, t.comp, t.pose, 'FD2', { seals: false })?.sealed[0] ?? null;
    out.push({ team: t.id, callsign: t.callsign, comp: t.comp, people: t.members.filter((m) => m.state !== 'dead' && m.care === 'team' && !m.at).length, air: airLeft(s, r, n), door, cause: door ? s.doors.find((d) => d.id === door)!.cause : null });
  }
  return out;
}

// ---------------------------------------------------------------- what everybody is doing

export interface TeamNow { team: number; callsign: string; doing: 'going' | 'working' | 'waiting' | 'stuck' | 'down'; where: string; to: string | null; seconds: number; why: string; fit: number; hurt: number; dead: number; fatigue: number; trapped: boolean }
export function teamNow(s: SimState, t: Team): TeamNow {
  const c = { fit: 0, hurt: 0, dead: 0 }; for (const m of t.members) c[m.state]++;
  const to = t.route.length ? t.route[t.route.length - 1]! : null, way = to ? findWay(s, t.comp, t.pose, to, { pace: paceOf(s, t, true) }) : null, idle = t.task.kind === 'standby' || t.task.kind === 'rest';
  return { team: t.id, callsign: t.callsign, doing: !c.fit ? 'down' : t.trapped ? 'stuck' : to ? 'going' : idle ? 'waiting' : 'working', where: t.comp, to, seconds: way?.seconds ?? 0, why: t.taskSource.by === 'auto' ? t.taskSource.why : t.taskSource.by === 'player' ? 'Your order' : t.taskSource.by === 'rule' ? 'A standing rule' : 'Orders from the fleet', ...c, fatigue: t.fatigue, trapped: t.trapped };
}
export const teamsNow = (s: SimState): TeamNow[] => s.teams.map((t) => teamNow(s, t));
