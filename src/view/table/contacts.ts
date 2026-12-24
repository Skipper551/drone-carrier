import type { Contact, Drone, SimState, Tasking } from '../../sim/index.ts';
import { airborne, q } from '../../sim/index.ts';
import { mmss } from './ctx.ts';

/** Words about contacts, the same on the chart, under the pointer and on the tasking card. */

const OLD = 10;
/** How sure we are, or why the mark is not to be trusted. */
export function contactState(s: SimState, k: Contact): string {
  const age = s.time - k.seenAt; if (age > OLD) return `last seen ${mmss(age)} ago`; if (k.jammed) return 'jammed'; return k.playerId ? 'your mark' : `${Math.round(k.confidence * 100)}% sure`;
}
/** "raider? 35% sure" */
export const contactIs = (s: SimState, k: Contact): string => { const n = q.contactName(k).toLowerCase(); return `${n}${n.endsWith('?') ? '' : ','} ${contactState(s, k)}`; };
/** The open tasking this contact belongs to. */
export const taskingOf = (s: SimState, k: Contact): Tasking | null => s.taskings.find((t) => (t.status === 'active' || t.status === 'offered') && t.data['contact'] === k.id) ?? null;
export const contactOf = (s: SimState, t: Tasking): Contact | null => s.contacts.find((k) => k.id === t.data['contact']) ?? null;
/** Our drones that are after it now. */
export const after = (s: SimState, k: Contact): Drone[] => s.drones.filter((d) => d.mission && 'contact' in d.mission && d.mission.contact === k.id && d.place.kind !== 'gone');
/** How long this drone needs to a contact from where it is now, tow and launch included, and whether that is soon enough. */
export function thereIn(s: SimState, d: Drone, k: Contact, t: Tasking | null): string {
  if (d.phase === 'station') return 'with it now'; const need = q.secondsToReach(s, d, k); if (need === null) return 'cannot catch it';
  const spare = t?.deadline === null || !t ? Infinity : t.deadline - s.time - need; return `there in ${mmss(need)}${spare < 0 ? `, ${mmss(-spare)} too late` : ''}`;
}
/** The drone that would be there first, of those that carry what the job needs. */
function first(s: SimState, t: Tasking, k: Contact): Drone | null {
  let best: Drone | null = null, soon = Infinity;
  for (const d of s.drones) { if (d.mission || d.battery < 0.3 || 'code' in q.missionForTasking(s, d, t) || (t.kind !== 'identify' && !q.shotsLeft(d))) continue; const n = q.secondsToReach(s, d, k); if (n !== null && n < soon) { soon = n; best = d; } } return best;
}
/** One line for the tasking card: what we know about its target and who is on it. */
export function taskingNow(s: SimState, t: Tasking): string {
  const k = contactOf(s, t); if (!k) return t.kind === 'identify' || t.kind === 'intercept' || t.kind === 'strike' ? 'No contact yet' : '';
  const nobody = (): string => { const d = t.status === 'active' && t.kind === 'intercept' ? first(s, t, k) : null; return d ? `Nobody sent. ${d.tail} could be ${thereIn(s, d, k, t)}` : 'Nobody sent'; }, on = after(s, k); return `${k.label} ${contactIs(s, k)}, ${q.rangeText(q.rangeTo(s, k))}. ${on.length ? on.map((d) => `${d.tail} ${airborne(d) ? '' : 'to launch, '}${thereIn(s, d, k, t)}`).join('. ') : nobody()}`;
}
