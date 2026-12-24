/**
 * What the crew does without being told: sensible, not clever. The nearest free team goes to each
 * trouble, one team per fire, never into certain death. Every choice says why. A team with an order
 * from the player is left alone until it is done.
 */
import { report } from '../../core/log.ts';
import { compDef } from '../../core/state.ts';
import { JUDGE, SKILL, TIRED } from '../../data/crew.ts';
import type { CompState, CrewMember, CrewTask, SimState, Team } from '../../types.ts';
import { FIRE, HEAT, MAGAZINE } from '../../data/damage.ts';
import { brokenGear } from '../damage/gear.ts';
import { isMagazine, NEIGHBOURS, roomIndex } from '../damage/rooms.ts';
import { healthCap, mustPull, paceOf, teamDef, teamRef, woundedAt } from './api.ts';
import { assign, relieve, workable } from './index.ts';
import { fitIn, hurtWith, whereIs } from './people.ts';
import { doorsOf, findWay, isRealDoor } from './route.ts';

const low = (id: string): string => { const n = compDef(id).name; return n.charAt(0).toLowerCase() + n.slice(1); };
/** True the first time, and again after `every` seconds. */
export function tell(s: SimState, key: string, every = 1e9): boolean { const at = s.damage.told[key]; if (at !== undefined && s.time - at < every) return false; s.damage.told[key] = s.time; return true; }

/** A wounded one in this room whom nobody carries yet, worst off first. */
export function needsHelp(s: SimState, comp: string, by: Team | null): { t: Team; m: CrewMember } | null {
  let best: { t: Team; m: CrewMember } | null = null;
  for (const t of s.teams) for (const m of t.members) if (m.state === 'hurt' && m.care === 'team' && (m.at ? m.at === comp : t.comp === comp && t !== by && !t.pulling) && (!best || (m.left ?? 0) < (best.m.left ?? 0))) best = { t, m };
  return best;
}
export const free = (t: Team): boolean => !t.pulling && t.taskSource.by !== 'player' && fitIn(t) >= 2 && ['standby', 'rest', 'handle', 'man', 'fix', 'service'].includes(t.task.kind);
export const deadly = (c: Pick<CompState, 'fire' | 'water' | 'air'>): boolean => c.fire > JUDGE.fire || c.water > JUDGE.water || c.air < JUDGE.air;

/** No fire, but hot enough to send a team: about to catch, or a magazine that cooks in it. */
export const needsCooling = (id: string, heat: number): boolean => heat >= FIRE.ignite - 0.06 || (isMagazine(roomIndex[id]!) && heat > MAGAZINE.from + 0.05);
/** Nearest suitable free team, counting what it leaves behind as extra seconds. `skip`: teams that are spoken for. */
export function pick(s: SimState, comp: string, job: keyof typeof SKILL, least: number, skip: number[] = []): { t: Team; seconds: number } | null {
  let best: { t: Team; seconds: number } | null = null, sec = Infinity; const deck = compDef(comp).level === 0;
  for (const t of s.teams) {
    if (!free(t) || skip.includes(t.id) || SKILL[job][t.kind] < least || (t.fatigue > TIRED.relieve && t.task.kind === 'rest')) continue;
    const way = findWay(s, t.comp, t.pose, comp, { pace: paceOf(s, t, true) }); if (!way || (way.worst && way.worst.fire > 0.45)) continue;
    const leaves = t.kind === 'engineering' ? 70 : t.kind === 'deck' ? (deck ? 0 : 35) : t.kind === 'medical' && job !== 'treat' ? 200 : t.kind === 'operations' ? 150 : 0;
    const v = way.seconds + leaves + (t.task.kind === 'fix' ? 12 : 0) + t.fatigue * 40 + (1 - fitIn(t) / t.members.length) * 60 + hurtWith(t) * 60;
    if (v < sec) { sec = v; best = { t, seconds: way.seconds }; }
  }
  return best;
}
function send(s: SimState, k: Extract<CrewTask, { comp: string }>, job: keyof typeof SKILL, least: number, why: string): Team | null {
  const p = pick(s, k.comp, job, least); if (p) assign(s, p.t, k, { by: 'auto', why }); return p?.t ?? null;
}
/** Wounded who need somebody else: not those whose own team is about to bring them out. */
function waiting(s: SimState, comp: string): boolean {
  for (const t of s.teams) if (t.members.some((m) => m.state === 'hurt' && m.care === 'team' && whereIs(s, t, m) === comp && (m.at || !(t.pulling || mustPull(s, t))))) return true; return false;
}

export function decide(s: SimState): void {
  for (const t of s.teams) mind(s, t);
  const on = (kind: CrewTask['kind'], comp: string): Team | undefined => s.teams.find((t) => t.task.kind === kind && 'comp' in t.task && t.task.comp === comp && fitIn(t) > 0);
  // Fires, the ones next to a magazine first.
  const burning = s.comps.filter((c) => c.fire > 0 || needsCooling(c.id, c.heat) || c.heat > HEAT.safe + 0.12).sort((a, b) => heatFor(b) - heatFor(a));
  for (const c of burning) {
    if (on('firefight', c.id)) { doorsBehind(s, c); continue; }
    if (c.fire === 0 && !needsCooling(c.id, c.heat)) continue;
    if (doorsOf(c.id).every((d) => s.doors.find((x) => x.id === d.id)!.state === 'sealed')) { if (tell(s, `sealed:${c.id}`, 300)) report(s, 'info', 'Damage control', `${compDef(c.id).name} is sealed, nobody goes in. The fire has to choke.`, { ref: { kind: 'comp', id: c.id } }); continue; }
    if (deadly(c)) { if (tell(s, `deadly:${c.id}`, 60)) report(s, 'bad', 'Damage control', `Too dangerous to send anybody into ${low(c.id)}. Seal it, or order a team in.`, { ref: { kind: 'comp', id: c.id }, because: c.because }); continue; }
    const t = send(s, { kind: 'firefight', comp: c.id }, 'firefight', 0.6, c.fire > 0 ? 'Nearest free team to the fire' : 'It could catch fire, cooling it');
    if (!t && c.fire > 0 && tell(s, `nobody:${c.id}`, 45)) report(s, 'bad', 'Damage control', `Nobody is free for the fire in ${low(c.id)}.`, { ref: { kind: 'comp', id: c.id }, because: c.because });
    else if (t && tell(s, `sent:${c.id}`, 60)) report(s, 'info', t.callsign, `On our way to the fire, ${low(c.id)}.`, { cause: t.taskSource, ref: teamRef(t) });
  }
  for (const c of s.comps) {
    const hurt = c.id !== 'SCK' && waiting(s, c.id);
    if (hurt && !on('treat', c.id) && c.fire <= JUDGE.fire && c.water <= JUDGE.water && c.air > JUDGE.air) send(s, { kind: 'treat', comp: c.id }, 'treat', 1, 'Wounded there') ?? send(s, { kind: 'treat', comp: c.id }, 'treat', 0.3, 'Wounded there, and no medics free');
    if (woundedAt(s, 'SCK') && c.id === 'SCK' && !on('treat', 'SCK')) { const t = s.teams.find((x) => x.comp === 'SCK' && x.kind === 'medical' && free(x)); if (t) assign(s, t, { kind: 'treat', comp: 'SCK' }, { by: 'auto', why: 'Wounded there' }); }
    if (c.breach > 0 && !on('patch', c.id) && !deadly(c)) send(s, { kind: 'patch', comp: c.id }, 'patch', 0.8, 'Nearest free team to the hole');
  }
  // Repairs can wait, so only repair teams do them, and only where a person can work.
  const broken = s.comps.filter((c) => c.fire === 0 && c.smoke < 0.4 && c.water < 0.25 && c.heat < 0.5 && !on('fix', c.id) && !on('firefight', c.id) && (c.health < healthCap(c) - 0.02 || brokenGear(s, c.id, compDef(c.id).level).some((g) => g.health < 0.95))).sort((a, b) => worth(b) - worth(a));
  for (const c of broken) { if (!s.teams.some((t) => t.kind === 'repair' && t.task.kind === 'standby' && free(t) && t.fatigue < TIRED.relieve)) break; repairTeam(s, c); }
  for (const c of s.comps) if (s.damage.told[`sealed:${c.id}`] !== undefined && c.fire === 0) {
    if (c.heat > HEAT.safe - 0.04) continue; delete s.damage.told[`sealed:${c.id}`];
    if (doorsOf(c.id).some((d) => s.doors.find((x) => x.id === d.id)!.state === 'sealed')) report(s, 'good', 'Damage control', `${compDef(c.id).name} has cooled down. It is safe to open.`, { ref: { kind: 'comp', id: c.id } });
  }
  reopen(s);
}
const URGENCY: Record<string, number> = { RCT: 9, PMP: 8, ENP: 6, ENS: 6, STG: 6, LIF: 7, OPS: 6, CAT: 5, SEN: 5, CHG: 4, SCK: 4, FD3: 4, FD1: 4, HG2: 3, HG3: 3 };
const worth = (c: CompState): number => (URGENCY[c.id] ?? 2) * (1.4 - c.health);
function heatFor(c: CompState): number { return c.fire + (isMagazine(roomIndex[c.id]!) ? 2 : NEIGHBOURS[roomIndex[c.id]!]!.some((n) => isMagazine(n.to)) ? 1 : 0); }
function repairTeam(s: SimState, c: CompState): void {
  let best: Team | null = null, sec = Infinity;
  for (const t of s.teams) { if (t.kind !== 'repair' || t.task.kind !== 'standby' || !free(t) || t.fatigue > TIRED.relieve) continue; const w = findWay(s, t.comp, t.pose, c.id, { pace: paceOf(s, t, true) }); if (w && !(w.worst && w.worst.fire > 0.2) && w.seconds < sec) { sec = w.seconds; best = t; } }
  if (best) assign(s, best, { kind: 'fix', comp: c.id }, { by: 'auto', why: 'Nearest free repair team' });
}

/** Out of a room that kills. People do this without being told, even when the crew waits for orders. True when it left or stays on the player's word. */
export function flee(s: SimState, t: Team): boolean {
  if (!fitIn(t)) return true; const c = s.comps[roomIndex[t.comp]!]!, told = t.taskSource.by === 'player';
  if (deadly(c) && t.task.kind !== 'abandon' && !t.route.length) {
    if (told && t.task.kind !== 'standby') { if (tell(s, `stay:${t.id}:${t.comp}`, 60)) report(s, 'bad', t.callsign, `We stay in ${low(t.comp)} on your order. ${c.fire > JUDGE.fire ? 'It is too hot to last long' : c.water > JUDGE.water ? 'The water is at the ceiling' : 'The air is nearly gone'}.`, { ref: teamRef(t) }); return true; }
    if (assign(s, t, { kind: 'abandon' }, { by: 'auto', why: c.fire > JUDGE.fire ? 'Too hot to stay' : c.water > JUDGE.water ? 'The room is flooding' : 'No air left' })) report(s, 'bad', t.callsign, `Getting out, ${low(t.comp)}. ${c.fire > JUDGE.fire ? 'Too hot' : c.water > JUDGE.water ? 'Too much water' : 'No air'}.`, { cause: t.taskSource, ref: teamRef(t), because: c.because });
    return true;
  }
  if (told) return false;
  // Sitting about in smoke helps nobody.
  if ((t.task.kind === 'standby' || t.task.kind === 'man' || t.task.kind === 'handle' || t.task.kind === 'rest') && !t.route.length && (c.fire > JUDGE.leave[compDef(t.comp).level]! || c.smoke > JUDGE.smoke || c.water > JUDGE.wet)) { assign(s, t, { kind: 'abandon' }, { by: 'auto', why: c.fire > JUDGE.leave[compDef(t.comp).level]! ? 'Fire in here' : c.smoke > JUDGE.smoke ? 'Smoke in here' : 'Water in here' }); return true; }
  return false;
}
/** One team looking after itself: out of a room that kills, to bed when worn out, back when rested. */
function mind(s: SimState, t: Team): void {
  if (flee(s, t)) return;
  if (t.taskSource.by === 'player') return;
  if (t.fatigue > TIRED.relieve && (t.task.kind === 'standby' || t.task.kind === 'handle' || t.task.kind === 'fix')) { const q = s.comps[roomIndex['QTR']!]!; if (q.fire === 0 && q.smoke < 0.3 && s.teams.filter((o) => o.kind === t.kind && o.task.kind === 'rest').length === 0) assign(s, t, { kind: 'rest' }, { by: 'auto', why: 'Worn out' }); }
  else if (t.task.kind === 'rest' && t.fatigue < TIRED.rested) relieve(s, t, 'Rested');
  else if (t.task.kind === 'standby' && !t.route.length && (t.comp !== teamDef(t).home || teamDef(t).post.kind !== 'standby')) { const h = s.comps[roomIndex[teamDef(t).home]!]!; if (workable(h) && !t.trapped) relieve(s, t, 'Back to the usual post'); }
}

/** The fire party shuts the small doors round it to hold the smoke. The big hangar doors are left to the player: they stop the tows. */
function doorsBehind(s: SimState, c: CompState): void {
  if (!s.teams.some((t) => t.task.kind === 'firefight' && 'comp' in t.task && t.task.comp === c.id && t.comp === c.id)) return;
  let shut = 0; for (const d of doorsOf(c.id)) { const x = s.doors.find((y) => y.id === d.id)!; if (x.state !== 'open' || !isRealDoor(d.id) || d.id === 'HG1-HG2' || d.id === 'HG2-HG3') continue; if (x.cause?.by === 'player') continue; x.state = 'shut'; x.cause = { by: 'auto', why: 'The fire party shut it to hold the smoke' }; shut++; }
  if (shut) s.deck.rev++;
}
function reopen(s: SimState): void {
  const calm = (id: string): boolean => { const c = s.comps[roomIndex[id]!]!; return c.fire === 0 && c.smoke < 0.08 && c.heat < 0.3 && c.water < 0.05; };
  for (const x of s.doors) if (x.state === 'shut' && x.cause?.by === 'auto') { const [a, b] = x.id.split('-') as [string, string]; if (calm(a) && calm(b)) { x.state = 'open'; x.cause = null; s.deck.rev++; } }
}
