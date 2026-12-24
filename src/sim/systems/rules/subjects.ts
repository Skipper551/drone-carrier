/** What rules are about: drones, compartments, contacts, taskings and the ship. Contacts are the picture, never the truth. */
import { compDef } from '../../core/state.ts';
import { AIRFRAMES } from '../../data/airframes.ts';
import type { SubjectKind } from '../../data/rules.ts';
import type { CompState, Contact, Drone, Ref, RuleChip, SimState, Tasking } from '../../types.ts';

export interface Subject { kind: SubjectKind; key: string; ref: Ref; name: string; drone?: Drone; comp?: CompState; contact?: Contact; tasking?: Tasking }

export const roomName = (id: string): string => { const n = compDef(id).name; return n.charAt(0).toLowerCase() + n.slice(1); };
const SHIP: Subject = { kind: 'ship', key: 'ship:0', ref: { kind: 'ship', id: 0 }, name: 'the ship' };
/** A drone counts as something new after every launch, so a rule may act on the next flight as well. */
export const ofDrone = (d: Drone): Subject => ({ kind: 'drone', key: `drone:${d.id}@${d.sorties}`, ref: { kind: 'drone', id: d.id }, name: d.tail, drone: d });
export const ofComp = (c: CompState): Subject => ({ kind: 'comp', key: `comp:${c.id}`, ref: { kind: 'comp', id: c.id }, name: roomName(c.id), comp: c });
export const ofContact = (c: Contact): Subject => ({ kind: 'contact', key: `contact:${c.id}`, ref: { kind: 'contact', id: c.id }, name: c.label, contact: c });
export const ofTasking = (k: Tasking): Subject => ({ kind: 'tasking', key: `tasking:${k.id}`, ref: { kind: 'tasking', id: k.id }, name: k.title, tasking: k });

/** Everything of one kind, made once per look. */
export class Subjects {
  private kinds: Partial<Record<SubjectKind, Subject[]>> = {};
  private keys: Record<string, Subject> = {};
  private s: SimState;
  constructor(s: SimState) { this.s = s; }
  all(kind: SubjectKind): Subject[] {
    let xs = this.kinds[kind]; if (xs) return xs; const s = this.s;
    xs = kind === 'drone' ? s.drones.filter((d) => d.place.kind !== 'gone' && d.place.kind !== 'wreck').map(ofDrone) : kind === 'comp' ? s.comps.map(ofComp)
      : kind === 'contact' ? s.contacts.filter((c) => c.looks !== 'own').map(ofContact) : kind === 'tasking' ? s.taskings.filter((k) => k.status === 'offered' || k.status === 'active').map(ofTasking) : [SHIP];
    this.kinds[kind] = xs; for (const x of xs) this.keys[x.key] = x; return xs;
  }
  /** The subject behind a task key, null when it is gone. */
  get(key: string): Subject | null { const base = key.split('#')[0]!; this.all(base.split(':')[0] as SubjectKind); return this.keys[base] ?? null; }
}

export const SCOPE_KIND: Record<string, SubjectKind> = { drone: 'drone', type: 'drone', tail: 'drone', loadout: 'drone', ship: 'ship', comp: 'comp', room: 'comp', contact: 'contact', domain: 'contact', tasking: 'tasking' };
export function inScope(c: RuleChip, x: Subject): boolean {
  switch (c.kind) {
    case 'type': return x.drone?.type === c.args['type'];
    case 'tail': return x.drone?.tail === c.args['tail'];
    case 'loadout': return x.drone?.loadout === c.args['loadout'];
    case 'room': return x.comp?.id === c.args['comp'];
    case 'domain': return x.contact?.domain === c.args['domain'];
    default: return true;
  }
}
export const typeName = (d: Drone): string => AIRFRAMES[d.type].name.toLowerCase();
