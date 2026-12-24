import type { Contact, Drone, SimState, Tasking } from '../../sim/index.ts';
import { airborne, q } from '../../sim/index.ts';
import { FLIGHT } from '../../sim/data/flight.ts';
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
/** Flying time to a contact at cruise, allowing for it moving meanwhile. */
export function flyTime(s: SimState, d: Drone, k: Contact): number {
  const from = airborne(d) ? d.pose : s.ship, v = FLIGHT[d.type].cruise; let t = 0; for (let i = 0; i < 3; i++) t = Math.hypot(k.x + k.vx * t - from.x, k.y + k.vy * t - from.y) / v; return t;
}
/** One line for the tasking card: what we know about its target and who is on it. */
export function taskingNow(s: SimState, t: Tasking): string {
  const k = contactOf(s, t); if (!k) return t.kind === 'identify' || t.kind === 'intercept' || t.kind === 'strike' ? 'No contact yet' : '';
  const on = after(s, k); return `${k.label} ${contactIs(s, k)}, ${q.rangeText(q.rangeTo(s, k))}. ${on.length ? `${on.map((d) => d.tail).join(', ')} ${airborne(on[0]!) ? 'on the way' : 'to launch'}` : 'Nobody sent'}`;
}
