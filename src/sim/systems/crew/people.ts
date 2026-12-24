/** The sixty: who they are, who is hurt, who is dead. The only place that changes `CrewMember.state`. */
import { bump, emit, report } from '../../core/log.ts';
import { roll } from '../../core/rng.ts';
import { compDef, pose } from '../../core/state.ts';
import { FIRST, HURT, LAST, TEAMS } from '../../data/crew.ts';
import { DECK_POSTS, HANGAR_DROP } from '../../data/layout.ts';
import type { CrewMember, SimState, Team, Vec2 } from '../../types.ts';

export const levelZ = (level: 0 | 1 | 2): number => -HANGAR_DROP * level;
/** Where this team stands in a compartment: teams side by side, not on top of each other. */
export function standAt(comp: string, team: number): Vec2 {
  const c = compDef(comp), deck = DECK_POSTS[comp];
  if (deck) { const p = deck[(team - 1) % deck.length]!; return { x: p.x + Math.floor((team - 1) / deck.length) * (p.x > (c.x0 + c.x1) / 2 ? -1.6 : 1.6), y: p.y }; }
  const w = c.x1 - c.x0, h = c.y1 - c.y0, col = (team - 1) % 3, row = Math.floor((team - 1) / 3) % 4;
  return { x: c.x0 + w * (0.3 + col * 0.2), y: c.y0 + h * (0.26 + row * 0.16) };
}

export function makeTeams(seed: number): Team[] {
  // Family names are dealt like cards, so nobody shares one while there are enough.
  const cards = LAST.map((_, i) => i), used: Record<string, boolean> = {}; let n = 0;
  const name = (): string => { const k = n++, left = LAST.length - k % LAST.length, at = Math.floor(roll(seed, 'crew', 2, n) * left), l = cards[at]!; cards[at] = cards[left - 1]!; cards[left - 1] = l;
    for (let f = Math.floor(roll(seed, 'crew', 1, n) * FIRST.length); ; f++) { const full = `${FIRST[f % FIRST.length]!} ${LAST[l]!}`; if (!used[full]) { used[full] = true; return full; } } };
  return TEAMS.map((d) => {
    const members: CrewMember[] = []; for (let i = 0; i < d.size; i++) members.push({ name: name(), state: 'fit', hurtAt: null, left: null, care: 'team' });
    const p = standAt(d.home, d.id);
    return { id: d.id, kind: d.kind, callsign: d.callsign, lead: { name: members[0]!.name, skill: 0.9 + 0.2 * roll(seed, 'crew', 3, d.id) }, members, fatigue: 0, comp: d.home, pose: pose(p.x, p.y, levelZ(compDef(d.home).level)), route: [], task: { ...d.post }, taskSource: { by: 'auto', why: 'Usual post' }, progress: 0, trapped: false, pause: 0 };
  });
}

/** People by state, without making lists: this runs for every team in every step. */
export const fitIn = (t: Team): number => { let n = 0; for (const m of t.members) if (m.state === 'fit') n++; return n; };
/** Wounded beside their own team: they go where it goes. */
export const hurtWith = (t: Team): number => { let n = 0; for (const m of t.members) if (m.state === 'hurt' && m.care === 'team' && !m.at) n++; return n; };
export function headcount(s: SimState): { fit: number; hurt: number; dead: number } { const c = { fit: 0, hurt: 0, dead: 0 }; for (const t of s.teams) for (const m of t.members) c[m.state]++; return c; }
/** Living people in a compartment: its teams, the beds and whoever is being carried. */
export function peopleIn(s: SimState, comp: string): number {
  let n = 0; for (const t of s.teams) for (const m of t.members) { if (m.state === 'dead') continue; if (whereIs(s, t, m) === comp) n++; } return n;
}
/** Where the wounded one is now. */
export const whereIs = (s: SimState, t: Team, m: CrewMember): string => (m.care === 'team' ? m.at ?? t.comp : m.care === 'bed' ? 'SCK' : s.teams.find((x) => x.id === m.care)?.comp ?? t.comp);

const lower = (id: string): string => { const n = compDef(id).name; return n.charAt(0).toLowerCase() + n.slice(1); };

export function wound(s: SimState, t: Team, m: CrewMember, how: string, because: number | null, quiet = false): void {
  if (m.state !== 'fit') return;
  m.state = 'hurt'; m.hurtAt = s.time; m.care = 'team'; m.at = null; m.left = HURT.bleed[0] + (HURT.bleed[1] - HURT.bleed[0]) * roll(s.seed, 'crew', t.id * 100 + t.members.indexOf(m), s.tick); bump(s, 'wounded');
  emit(s, 'hurt', { kind: 'team', id: t.id }, t.pose);
  if (!quiet) report(s, 'warn', t.callsign, `${m.name} is hurt. ${how}, ${lower(t.comp)}.`, { ref: { kind: 'team', id: t.id }, because });
  relead(t);
}
export function kill(s: SimState, t: Team, m: CrewMember, how: string, because: number | null, quiet = false): void {
  if (m.state === 'dead') return; const at = whereIs(s, t, m);
  m.state = 'dead'; m.left = null; m.care = 'team'; m.at = null; if (m.hurtAt === null) m.hurtAt = s.time; bump(s, 'dead');
  emit(s, 'death', { kind: 'team', id: t.id }, t.pose);
  if (!quiet) report(s, 'bad', t.callsign, `${m.name} is dead. ${how}, ${lower(at)}.`, { ref: { kind: 'team', id: t.id }, because });
  relead(t);
}
/** Somebody takes over when the lead is down. A stand-in is not as good. */
function relead(t: Team): void {
  const lead = t.members.find((m) => m.name === t.lead.name); if (lead?.state === 'fit') return;
  const next = t.members.find((m) => m.state === 'fit'); if (!next) return;
  t.lead = { name: next.name, skill: Math.max(0.8, t.lead.skill - 0.06) };
}
