import { report } from '../../core/log.ts';
import { ACTORS } from '../../data/actors.ts';
import { TRACK } from '../../data/sensors.ts';
import type { Contact, SimState } from '../../types.ts';
import { bearingText, looksName, rangeTo, secondsToShip, seer, sideOf } from './api.ts';

const WHERE: Record<Contact['domain'], string> = { air: 'in the air', surface: 'on the surface', sub: 'under water', missile: 'inbound' };
const ref = (c: Contact): { ref: { kind: 'contact'; id: number } } => ({ ref: { kind: 'contact', id: c.id } });
const count = (n: number): string => ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'][n] ?? String(n);

/** Radio calls about the picture, once a second. Says who saw it and why they think so, and says each thing once. */
export function tell(s: SimState): void {
  const fresh = s.contacts.filter((c) => !c.told.seen && s.time - c.firstSeen >= 1), weapons = fresh.filter((c) => c.domain === 'missile'), rest = fresh.filter((c) => c.domain !== 'missile');
  if (weapons.length) {
    const c = weapons.reduce((a, b) => (secondsToShip(s, b) < secondsToShip(s, a) ? b : a)), t = secondsToShip(s, c), what = looksName(c.looks ?? 'missile');
    report(s, 'bad', 'Sensors', `${weapons.length === 1 ? `${what[0]!.toUpperCase()}${what.slice(1)}` : `${count(weapons.length)} ${what}s`} inbound, ${bearingText(s, c)}${t < 600 ? `, ${Math.round(t)} seconds` : ''}.`, ref(c));
  }
  // Each looks different, but a crowd is one piece of news.
  if (rest.length > TRACK.group) { const c = rest.reduce((a, b) => (rangeTo(s, b) < rangeTo(s, a) ? b : a)); report(s, 'warn', 'Sensors', `${count(rest.length)} new contacts, nearest ${c.label}, ${bearingText(s, c)}.`, ref(c)); }
  else for (const c of rest) { const who = seer(s, c); report(s, 'info', 'Sensors', c.by?.kind === 'drone' ? `${who} sees something ${WHERE[c.domain]}. ${c.label}, ${bearingText(s, c)}.` : `${who}: new contact ${c.label} ${WHERE[c.domain]}, ${bearingText(s, c)}.`, ref(c)); }
  for (const c of fresh) { c.told.seen = true; if (c.domain === 'missile') c.told.as = c.looks; }
  for (const c of s.contacts) { opinion(s, c); lost(s, c); }
}

function opinion(s: SimState, c: Contact): void {
  if (!c.looks || !c.told.seen || c.told.as === c.looks) return;
  const sure = c.confidence >= TRACK.sure, a = looksName(c.looks, true), was = c.told.as;
  // A first guess is only worth saying when it is bad news. Anything certain is said once.
  if (!sure && c.guess !== 'hostile') return;
  c.told.as = c.looks; const t = s.contactTruth[c.id], actor = t?.kind === 'actor' ? s.actors.find((x) => x.id === t.id) : null;
  const name = sure && actor && actor.side !== 'hostile' && actor.name !== ACTORS[actor.kind].name ? `, the ${actor.name}` : '', who = seer(s, c), level = c.guess === 'hostile' ? 'warn' : 'info';
  const text = !sure ? `${c.label} may be ${a}, ${Math.round(c.confidence * 100)} percent. ${c.how === 'eyes' || c.how === 'camera' ? `${who}, from far off` : `${who} only, nobody has seen it`}.`
    : c.looks === 'own' ? `${c.label} is one of ours without a link.`
      : was !== null && was !== c.looks ? `${c.label} is ${a}${name}, not ${looksName(was, true)}. ${who} ${c.how === 'radio' ? 'call' : 'had a good look'}.`
        : c.how === 'radio' ? `${c.label} answers our call: ${looksName(c.looks)}${name}.`
          : c.how === 'eyes' || c.how === 'camera' ? `${who} ${c.by?.kind === 'drone' ? 'has' : 'have'} eyes on ${c.label}: ${a}${name}.` : `${c.label} is ${a}${name}. ${who} is certain.`;
  report(s, level, 'Sensors', text, ref(c));
}

/** Losing sight of something that matters. Harmless ones just fade. */
function lost(s: SimState, c: Contact): void {
  if (c.told.lost || s.time - c.seenAt < TRACK.lost[c.domain]) return; c.told.lost = true;
  if (sideOf(c) !== 'hostile' || c.domain === 'missile' || c.how === 'fleet') return;
  report(s, 'warn', 'Sensors', `Lost sight of ${c.label}, last ${bearingText(s, c)}.`, ref(c));
}
