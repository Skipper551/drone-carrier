import type { Ref, SimState } from '../../sim/index.ts';
import { airborne, compDef, q } from '../../sim/index.ts';
import type { Inbound } from '../../sim/queries.ts';
import { MAGAZINE } from '../../sim/data/damage.ts';
import { DEG } from '../../sim/core/math.ts';
import { actionsFor, type Action } from '../table/actions.ts';
import { mmss } from '../table/ctx.ts';
import { spotDef } from '../../sim/core/state.ts';
import { roomName, watch } from '../table/damage.ts';

/** A loss that is under way. Decisions that can wait never come here. */
export interface Crisis { key: string; kind: 'fire' | 'flood' | 'air' | 'power' | 'threat' | 'people'; place: string; what: string; /** Seconds until it costs something, when that can be told. */ left: number | null; ref: Ref; /** One or two orders that help, the better one first. */ acts: Action[]; weight: number }

const pick = (s: SimState, ref: Ref, ids: string[]): Action[] => { const xs = actionsFor(s, ref); return ids.map((id) => xs.find((x) => x.id === id && !x.off)).filter((x): x is Action => !!x).slice(0, 2); };
const names = (s: SimState, ids: number[]): string => ids.map((id) => s.teams.find((t) => t.id === id)!.callsign).join(' and ');
/** Who sees to it. Saying so keeps the player from sending a second lot. */
function onIt(s: SimState, comp: string, kinds: string[]): string {
  const at = s.teams.filter((t) => 'comp' in t.task && t.task.comp === comp && kinds.includes(t.task.kind)), here = at.filter((t) => t.comp === comp && !t.route.length).map((t) => t.id), far = at.filter((t) => t.comp !== comp || t.route.length).map((t) => t.id);
  return here.length ? `${names(s, here)} at work.` : far.length ? `${names(s, far)} on the way.` : 'Nobody is on it.';
}

function aboard(s: SimState): Crisis[] {
  const out: Crisis[] = [], w = watch(s), f = w.f;
  for (const [id, m] of Object.entries(w.mags)) {
    if (m.flooded >= 1) continue; const ref: Ref = { kind: 'comp', id }, name = compDef(id).name, need = (1 - m.flooded) * MAGAZINE.flood, loss = (q.lossOf[id] ?? '').replace(/^A/, 'a').replace(/\.$/, '');
    if (m.valves) out.push({ key: 'mag' + id, kind: 'fire', place: `${name}, flooding`, what: `${Math.ceil(need)} s until it is safe and ${loss} is gone.`, left: m.seconds, ref, acts: pick(s, ref, ['flood']), weight: 5 });
    else if (m.seconds !== null) out.push({ key: 'mag' + id, kind: 'fire', place: `${name} is going to go up`, what: `Flood it ${m.seconds > need + 1 ? `within ${mmss(m.seconds - need)}` : 'now'} or lose the ship. Flooding ruins ${loss}.`, left: m.seconds, ref, acts: pick(s, ref, ['flood', 'firefight']), weight: m.seconds * 0.4 });
    else if (m.danger > 0.05) out.push({ key: 'mag' + id, kind: 'fire', place: `${name} is warm`, what: 'It is holding for now.', left: null, ref, acts: pick(s, ref, ['firefight', 'flood']), weight: 400 });
  }
  for (const x of w.trapped) {
    const ref: Ref = { kind: 'team', id: x.team }, d = x.door ? s.doors.find((k) => k.id === x.door) : null, other = d && !w.by.get(d.id.split('-').find((r) => r !== x.comp) ?? '')?.fire, free: Action[] = x.door ? [{ id: 'free', label: 'Let them out', orders: [{ type: 'door', door: x.door, state: 'open' }] }] : [];
    out.push({ key: 'trap' + x.team, kind: 'people', place: `${x.callsign} cannot get out`, what: `${x.people} people in the ${roomName(x.comp)}. ${x.door ? `Sealed at the ${q.doorName(x.door)}.` : 'Every way is sealed.'}${other ? '' : ' There is fire on the other side.'}`, left: x.air < 3599 ? x.air : null, ref, acts: free, weight: x.air });
  }
  for (const c of s.comps) {
    const d = compDef(c.id), ref: Ref = { kind: 'comp', id: c.id }, x = w.by.get(c.id), mag = !!w.mags[c.id];
    if (x && c.fire > 0 && !(mag && w.mags[c.id]!.seconds !== null)) {
      const call = w.call?.comp === c.id ? w.call : null, t = Math.min(x.next?.t ?? Infinity, x.lostIn ?? Infinity), out2 = x.outIn !== null && x.outIn < t, people = onIt(s, c.id, ['firefight']), few = s.teams.filter((k) => k.task.kind === 'firefight' && k.task.comp === c.id).length < 2;
      out.push({ key: 'fire' + c.id, kind: 'fire', place: `Fire, ${roomName(c.id)}`, what: call ? `${people} Too few to beat it. ${call.helpers.length ? call.helpers.map((h) => `${h.callsign}: ${h.cost}.`).join(' ') : `Nobody who is free can turn it.${call.choke !== null ? ` Sealed off it chokes in ${mmss(call.choke)}.` : ''}`}` : `${x.text}. ${people}${w.quiet && !x.working.length && !x.coming.length ? ` If nobody fights it, the ${roomName(w.quiet.id === 'magAft' ? 'MGA' : 'MGF')} goes in ${mmss(w.quiet.seconds)}.` : ''}`, left: out2 || t === Infinity ? null : t, ref, acts: call?.helpers.length ? call.helpers.map((h) => ({ id: 'second' + h.team, label: `${h.callsign}, out in ${mmss(h.out!)}`, orders: [h.order], note: `There in ${mmss(h.there)}, but ${h.cost}` })) : out2 ? [] : pick(s, ref, few ? ['firefight', 'doors'] : ['doors']), weight: out2 ? 500 + x.outIn! : t === Infinity ? 420 : 30 + t * (d.system === 'deck' ? 1.2 : 1) });
    } else if (x && c.fire <= 0 && w.catches.has(c.id) && w.catches.get(c.id)!.t < 150 && !mag) { const t = w.catches.get(c.id)!.t; out.push({ key: 'hot' + c.id, kind: 'fire', place: `${d.name} is about to catch fire`, what: onIt(s, c.id, ['firefight']), left: t, ref, acts: pick(s, ref, ['firefight', 'doors']), weight: 60 + t }); }
    if (c.breach > 0 && !mag) { const full = f.full.find((k) => k.comp === c.id)?.t ?? null; out.push({ key: 'flood' + c.id, kind: 'flood', place: `Flooding, ${roomName(c.id)}`, what: `${full !== null ? '' : c.water > 0.6 ? 'Full to the waterline. ' : 'The pumps hold it. '}${onIt(s, c.id, ['patch'])}`, left: full, ref, acts: s.teams.some((t) => t.task.kind === 'patch' && t.task.comp === c.id) ? [] : pick(s, ref, ['patch']), weight: full !== null ? 80 + full : 450 }); }
  }
  for (const k of w.hurt) { const ref: Ref = { kind: 'comp', id: k.comp }; out.push({ key: 'hurt' + k.comp, kind: 'people', place: `${k.n} hurt, ${roomName(k.comp)}`, what: k.care ? `${k.text}.` : `${k.text}. Nobody is coming.`, left: k.left, ref, acts: k.care && k.inTime ? [] : pick(s, ref, ['treat']), weight: k.care && k.inTime ? 460 : 20 + Math.min(k.left, 400) }); }
  const lean = s.ship.list / DEG, side = lean > 0 ? 'starboard' : 'port', fill = lean > 0 ? 'port' : 'starboard', end = Math.min(f.capsize ?? Infinity, f.sink ?? Infinity);
  if (Math.abs(lean) > 3 || end < Infinity) out.push({ key: 'list', kind: 'flood', place: Math.abs(lean) > 0.5 ? `She lists ${Math.round(Math.abs(lean))} degrees to ${side}` : 'She is taking on too much water', what: end < Infinity ? (f.capsize !== null ? 'She capsizes if this goes on.' : 'She sinks if this goes on.') : s.damage.ballast.fill === fill ? `Filling the ${fill} tanks.` : 'Aircraft handling and landings suffer.', left: end < Infinity ? end : null, ref: { kind: 'ship', id: 0 }, acts: Math.abs(lean) > 0.5 && s.damage.ballast.fill !== fill && !q.counterFloodCheck(s, fill) ? [{ id: 'trim', label: `Fill the ${fill} tanks`, orders: [{ type: 'counterFlood', side: fill }] }] : [], weight: end < Infinity ? 10 + end * 0.6 : 300 - Math.abs(lean) * 10 });
  return out;
}

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
/** Hostile drones on their way in, one card for each direction, with the fighter that could meet the next one soonest. */
function raids(s: SimState): Crisis[] {
  const groups: { at: number; list: Inbound[] }[] = [], sent = (id: number): string[] => s.drones.filter((d) => d.mission && 'contact' in d.mission && d.mission.contact === id && d.place.kind !== 'gone').map((d) => d.tail);
  // A call of its own already shows that one, with its own clock.
  const called = new Set(s.taskings.filter((k) => k.status === 'active').map((k) => Number(k.data['contact'] ?? 0)));
  for (const x of q.inbound(s)) { if (x.c.domain !== 'air' || x.t > 260 || called.has(x.c.id)) continue; const b = q.bearingTo(s, x.c), g = groups.find((o) => Math.abs(((b - o.at + Math.PI * 3) % (Math.PI * 2)) - Math.PI) < 0.6); if (g) g.list.push(x); else groups.push({ at: b, list: [x] }); }
  const taken = new Set<number>();
  return groups.map((g): Crisis => {
    const n = g.list.length, first = g.list[0]!, open = g.list.filter((x) => !sent(x.c.id).length), on = [...new Set(g.list.flatMap((x) => sent(x.c.id)))], acts: Action[] = [];
    if (open.length) {
      const c = open[0]!.c, best = s.drones.filter((d) => d.type === 'interceptor' && q.shotsLeft(d) > 0 && d.battery > 0.25 && !d.job && !taken.has(d.id) && !(d.mission && 'contact' in d.mission) && (airborne(d) ? d.phase === 'transit' || d.phase === 'station' : d.place.kind === 'spot')).map((d) => ({ d, t: q.secondsToReach(s, d, c) ?? Infinity })).filter((o) => o.t < Infinity).sort((a, b) => a.t - b.t)[0];
      if (best) { taken.add(best.d.id); acts.push({ id: `send${best.d.id}`, label: `Send ${best.d.tail}`, note: `There in ${mmss(best.t)}`, orders: [{ type: 'mission', drone: best.d.id, mission: { kind: 'intercept', contact: c.id } }, ...(airborne(best.d) || (best.d.place.kind === 'spot' && spotDef(best.d.place.spot).kind === 'cat') ? [] : [{ type: 'launch' as const, drone: best.d.id }])] }); }
    }
    const where = POINTS[Math.round(g.at / (Math.PI / 4)) % 8]!, after = on.length ? `${on.join(', ')} ${on.length > 1 ? 'are' : 'is'} on it. ` : '';
    return { key: `raid${where}`, kind: 'threat', place: `${n === 1 ? 'Hostile drone' : `${n} hostile drones`} from the ${where}`, what: `${after}${!open.length ? '' : open.length === n ? 'Nobody is after them.' : `Nobody is after ${open.length === 1 ? 'one of them' : `${open.length} of them`}.`}${open.length && !acts.length ? ' No interceptor is free.' : ''}`.replace('after them', n === 1 ? 'after it' : 'after them'), left: first.t, ref: { kind: 'contact', id: (open[0] ?? first).c.id }, acts, weight: open.length ? first.t * 0.6 : 300 + first.t };
  });
}

export function findCrises(s: SimState): Crisis[] {
  const out: Crisis[] = aboard(s);
  for (const d of s.drones) {
    const ref: Ref = { kind: 'drone', id: d.id };
    if (d.cookoff !== null) out.push({ key: 'cook' + d.id, kind: 'fire', place: `${d.tail} is about to cook off`, what: 'Live weapons in the heat.', left: d.cookoff, ref, acts: pick(s, ref, ['drop', 'over']), weight: d.cookoff });
    if (airborne(d) && d.phase !== 'final' && d.phase !== 'rollout') { const m = q.marginSeconds(s, d); if (m < 45) out.push({ key: 'dry' + d.id, kind: 'air', place: m < 0 ? `${d.tail} will not make it home` : `${d.tail} is running dry`, what: m < 0 ? 'The battery ends short of the strip. A shorter way helps: turn the ship towards it.' : d.phase === 'marshal' || d.phase === 'return' ? 'It needs the strip next.' : 'It is still on its mission.', left: Math.max(0, m), ref, acts: pick(s, ref, d.phase === 'marshal' || d.phase === 'return' ? ['land'] : ['recall']), weight: Math.max(0, m) }); }
  }
  out.push(...raids(s));
  const inbound = s.contacts.filter((c) => c.domain === 'missile' && (c.playerId ?? c.guess) !== 'friendly');
  if (inbound.length) {
    let t = Infinity, id = inbound[0]!.id; for (const c of inbound) { const dx = s.ship.x - c.x, dy = s.ship.y - c.y, r = Math.hypot(dx, dy), v = (c.vx * dx + c.vy * dy) / Math.max(1, r); if (v > 5 && r / v < t) { t = r / v; id = c.id; } }
    if (t < 120) out.push({ key: 'inbound', kind: 'threat', place: inbound.length > 1 ? `${inbound.length} missiles inbound` : 'Missile inbound', what: q.airborneArmed(s) ? 'Send an interceptor at it, or get ready to fight a fire.' : 'Nobody up there can stop it. Get ready to fight a fire.', left: t, ref: { kind: 'contact', id }, acts: [], weight: t });
  }
  if (s.power.scram > 0) out.push({ key: 'scram', kind: 'power', place: 'Reactor tripped', what: `Only ${s.power.available} notches until it restarts.`, left: s.power.scram, ref: { kind: 'bus', id: 'propulsion' }, acts: [], weight: 150 });
  else if (s.power.heat > 0.85 && s.power.push) out.push({ key: 'heat', kind: 'power', place: 'Reactor overheating', what: 'It will trip and take half the power with it.', left: (1 - s.power.heat) * 120, ref: { kind: 'bus', id: 'propulsion' }, acts: [{ id: 'push', label: 'Stop pushing', orders: [{ type: 'push', on: false }] }], weight: (1 - s.power.heat) * 120 });
  return out.sort((a, b) => a.weight - b.weight);
}
