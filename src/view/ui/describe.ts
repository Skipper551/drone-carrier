import type { CrewTask, Drone, Order, Reason, Ref, SimState, Team } from '../../sim/index.ts';
import { compDef, findDrone, frameOf, mountDef, q, spotDef } from '../../sim/index.ts';
import { BUS_NAME, POWER } from '../../sim/data/power.ts';
import { CHARGE } from '../../sim/data/deck.ts';
import { systemHealth } from '../../sim/core/state.ts';
import { chargeSpeed, shareCharge } from '../../sim/systems/deck/work.ts';
import { CATS, LIFTS } from '../../sim/data/layout.ts';
import { nameOf } from '../table/actions.ts';
import { deg3, kn, mmss, stripStatus } from '../table/ctx.ts';
import { roomLines } from '../table/draw/comps.ts';
import { roomName, watch } from '../table/damage.ts';
import { missionText } from '../table/interact.ts';
import { sentence } from '../table/rulewords.ts';
import { after, contactState, taskingOf } from '../table/contacts.ts';

/** Seconds to full on a slow and on a fast charge, with the power there is now. */
export function chargeTimes(s: SimState, d: Drone): { slow: number | null; fast: number | null } {
  const others = s.drones.filter((x) => x.id !== d.id && x.charge > 0), at = d.charge > 0 ? d.chargeAt : Infinity;
  const t = (rate: 1 | 2): number | null => {
    const on = [...others, { ...d, charge: rate, chargeAt: at }].sort((a, b) => a.chargeAt - b.chargeAt || a.id - b.id), n = shareCharge(on, s.power.got.charging)[on.findIndex((x) => x.id === d.id)]!, r = n > 0 ? chargeSpeed(d, n) * systemHealth(s, 'chargers') : 0;
    return r > 0 && (rate === 1 || n > CHARGE[d.type].slow) ? (1 - d.battery) / r : null;
  };
  return { slow: t(1), fast: t(2) };
}
export const pct = (v: number): string => Math.round(v * 100) + '%';
export const lower = (t: string): string => t.charAt(0).toLowerCase() + t.slice(1);
/** Plain words for an odds check: the chance and the one thing that spoils it most. */
export function oddsLine(good: number, r: Reason | undefined): string { return good >= 0.95 || !r ? '' : lower(r.text); }

const ROUND_NAME: Record<string, [string, string]> = { dart: ['air dart', 'air darts'], asm: ['anti-ship missile', 'anti-ship missiles'], torpedo: ['torpedo', 'torpedoes'], buoy: ['buoy', 'buoys'], charge: ['unit', 'units'] };
/** What it carries right now: used up rounds are missing, people picked up are counted. */
export function loadText(d: Drone): string {
  const l = frameOf(d).loadouts.find((x) => x.id === d.loadout); if (d.stores.people) return `${d.stores.people} ${d.stores.people === 1 ? 'person' : 'people'} aboard`; if (!l) return d.loadout;
  const used = Object.keys(l.stores).some((k) => ROUND_NAME[k] && (d.stores[k] ?? 0) < l.stores[k]!); if (!used) return l.name;
  return Object.keys(l.stores).filter((k) => ROUND_NAME[k]).map((k) => { const n = d.stores[k] ?? 0; return `${n || 'no'} ${ROUND_NAME[k]![n === 1 ? 0 : 1]} left`; }).join(', ').replace(/^no/, 'No');
}
export function droneState(s: SimState, d: Drone): string {
  const m = s.deck.moves.find((x) => x.drone === d.id), to = m ? spotDef(m.to).name : '';
  switch (d.place.kind) {
    case 'gone': return d.place.how;
    case 'wreck': return 'Wrecked, needs a deck team';
    case 'loose': return m ? `Waiting for a tow to ${to}` : 'Adrift on deck';
    case 'strip': return d.phase === 'rollout' ? 'Stopping' : m ? `On the strip. ${m.why ? m.why.text : `Waiting for a tow to ${to}`}` : 'On the strip, with nowhere to go yet';
    case 'tow': return m?.phase === 'liftRide' || m?.phase === 'liftWait' ? `On ${LIFTS[m.via ?? 'L1'].name.toLowerCase()}, going to ${to}` : `Under tow to ${to}`;
    case 'spot': {
      const at = spotDef(d.place.spot), where = at.kind === 'cat' || at.kind === 'pad' || at.kind === 'lift' ? `On ${at.name.toLowerCase()}` : at.level ? `In ${at.kind === 'heavy' ? at.name.toLowerCase() : 'bay ' + at.name}` : `Parked on ${at.name}`;
      if (m) return m.why ? `${where}. ${m.why.text}` : `${where}, waiting to go to ${to}`;
      if (d.job) return `${where}, ${d.job.kind === 'loadout' ? 'loading' : d.job.kind === 'repair' ? 'under repair' : 'reloading'} ${pct(d.job.progress / Math.max(0.01, d.job.need))}`;
      if (d.charge) return `${where}, ${d.chargeRate > 0 ? `charging, full in ${mmss((1 - d.battery) / d.chargeRate)}${systemHealth(s, 'chargers') < 0.985 ? `, charger room at ${pct(systemHealth(s, 'chargers'))}` : ''}` : 'plugged in, no power'}`; return where;
    }
    case 'air': {
      const phase: Partial<Record<Drone['phase'], string>> = { launch: 'Climbing away', return: 'Coming home',  final: 'On final', bolter: 'Missed the wires, going round', waveOff: 'Waved off, going round', rollout: 'Stopping', hover: 'Hovering over the pad' };
      if (d.phase === 'marshal') { const far = Math.hypot(d.pose.x - s.ship.x, d.pose.y - s.ship.y); return d.cleared ? 'Cleared to land' : far > 1600 ? `Coming to the stack, ${(far / 1000).toFixed(1)} km out` : 'Holding in the stack'; }
      return phase[d.phase] ?? (d.mission ? missionText(s, d.mission) + (d.phase === 'transit' ? ', on the way' : '') : 'Holding');
    }
  }
}
export function taskText(s: SimState, t: CrewTask): string {
  switch (t.kind) {
    case 'standby': return 'Standing by'; case 'rest': return 'Resting'; case 'handle': return t.level ? 'Hangar crew' : 'Flight deck crew';
    case 'service': return `Working on ${findDrone(s, t.drone)?.tail ?? 'an airframe'}`; case 'clear': return `Clearing ${findDrone(s, t.drone)?.tail ?? 'wreckage'}`; case 'reload': return `Reloading ${mountDef(t.mount).name.toLowerCase()}`;
    case 'firefight': return `Fire in ${compDef(t.comp).name.toLowerCase()}`; case 'patch': return `Patching ${compDef(t.comp).name.toLowerCase()}`; case 'fix': return `Repairing ${compDef(t.comp).name.toLowerCase()}`; case 'treat': return `Treating in ${compDef(t.comp).name.toLowerCase()}`; case 'man': return `Manning ${compDef(t.comp).name.toLowerCase()}`; case 'abandon': return 'Getting out';
  }
}
/** What a team is at, with the time that matters. */
export function teamDoing(s: SimState, t: Team): string {
  const now = q.teamNow(s, t), shut = watch(s).trapped.find((x) => x.team === t.id); if (now.doing === 'down') return 'Nobody left on their feet'; if (shut) return `Shut in ${roomName(t.comp)}, air for ${mmss(shut.air)}`;
  const at = taskText(s, t.task); return now.doing === 'going' ? `${at}, there in ${mmss(now.seconds)}` : at;
}
export function teamShape(t: Team): string {
  const n = (k: 'hurt' | 'dead'): number => t.members.filter((m) => m.state === k).length, worst = Math.min(...t.members.filter((m) => m.state === 'hurt' && m.left !== null && m.care === 'team').map((m) => m.left!));
  return [`${fit(t)} of ${t.members.length} fit`, n('hurt') ? `${n('hurt')} hurt${worst < Infinity ? `, ${mmss(worst)} to live without help` : ''}` : '', n('dead') ? `${n('dead')} dead` : '', t.fatigue > 0.7 ? 'worn out' : t.fatigue > 0.4 ? 'tiring' : ''].filter(Boolean).join(', ');
}
export const fit = (t: Team): number => t.members.filter((m) => m.state === 'fit').length;

/** Button text for an order that would solve a refusal. */
export function fixLabel(s: SimState, o: Order): string {
  const who = 'drone' in o ? findDrone(s, o.drone)?.tail ?? '' : '';
  switch (o.type) {
    case 'move': return `Move ${who} to ${spotDef(o.to).name}`; case 'cancel': return `Cancel ${who}`; case 'fold': return `${o.folded ? 'Fold' : 'Spread'} ${who}`; case 'launch': return `Launch ${who}${o.force ? ' anyway' : ''}`; case 'land': return `Land ${who}${o.force ? ' anyway' : ''}`; case 'charge': return `Charge ${who}`;
    case 'power': return `Give ${BUS_NAME[o.bus]} ${o.notches}`; case 'helm': return `Steer ${o.heading === undefined ? '' : deg3(o.heading)}${o.speed === undefined ? '' : ` at ${Math.round(kn(o.speed))} kn`}`; case 'door': return `${o.state === 'open' ? 'Open' : 'Shut'} the door`; case 'liftSend': return `Send ${LIFTS[o.lift].name.toLowerCase()}`; case 'recall': return `Recall ${who}`; case 'waveOff': return `Wave off ${who}`; case 'lash': return `${o.on ? 'Lash' : 'Unlash'} ${who}`;
    case 'salvo': return 'Fire anyway'; default: return 'Fix it';
  }
}

/** Up to three short lines about anything: name, state, and the figure that matters. */
export function tipLines(s: SimState, r: Ref): string[] {
  switch (r.kind) {
    case 'drone': { const d = findDrone(s, Number(r.id)); if (!d) return []; const air = d.place.kind === 'air'; return [`${d.tail}  ${frameOf(d).name}`, droneState(s, d), `Battery ${pct(d.battery)}${air ? `, ${marginText(q.marginSeconds(s, d))}` : ''}${d.hull < 0.98 ? `, hull ${pct(d.hull)}` : ''}`]; }
    case 'spot': { const sp = spotDef(String(r.id)), closed = s.deck.closedSpots[sp.id]; return [nameOf(s, r), closed ? closed.text : [sp.charger ? 'Has a charger' : 'No charger', sp.workshop ? 'loadouts and repairs' : ''].filter(Boolean).join(', '), sp.note ?? '']; }
    case 'cat': { const c = s.deck.cats.find((x) => x.id === r.id), w = s.ship.wod.cat; return [nameOf(s, r), c && c.health <= 0 ? 'Out of action, a repair team can mend it' : c && c.health < 0.985 ? `Damaged, at ${pct(c.health)}` : q.occupantOf(s, String(r.id)) ? 'Loaded' : 'Empty. Drag an airframe here', `Head ${Math.round(kn(w.head))} kn, cross ${Math.round(kn(Math.abs(w.cross)))} kn`]; }
    case 'strip': { const st = stripStatus(s), w = s.ship.wod.strip; return ['Landing strip', st.status === 'clear' ? 'Clear' : st.status === 'use' ? 'In use' : st.status === 'foul' ? `Fouled by ${st.culprits.map((c) => nameOf(s, c)).join(', ')}` : s.deck.strip.closed?.text ?? 'Closed', `Head ${Math.round(kn(w.head))} kn, cross ${Math.round(kn(Math.abs(w.cross)))} kn`]; }
    case 'lift': { const l = s.deck.lifts.find((x) => x.id === r.id)!; return [nameOf(s, r), l.pos !== l.target ? (l.target ? 'Going down' : 'Coming up') : l.pos < 0.5 ? 'Up, level with the flight deck' : 'Down in the hangar', l.health <= 0 ? 'Out of action, a repair team can mend it' : l.health < 0.985 ? `Damaged, at ${pct(l.health)}` : LIFTS[l.id].big ? 'Carries every type' : 'Too small for a heavy lifter']; }
    case 'contact': { const c = s.contacts.find((x) => x.id === r.id); if (!c) return []; const g = c.playerId ?? c.guess; const k = taskingOf(s, c), on = after(s, c), here = q.secondsToShip(s, c), side = g === 'unknown' ? 'side unknown' : g; return [`${c.label} ${q.contactName(c).toLowerCase()}`, `${side.charAt(0).toUpperCase() + side.slice(1)}, ${contactState(s, c)}`, `${q.rangeText(q.rangeTo(s, c))}, ${Math.round(kn(Math.hypot(c.vx, c.vy)))} kn${here < 600 && g !== 'friendly' ? `, here in ${mmss(here)}` : ''}`, [k ? `For "${k.title}"` : '', on.length ? `${on.map((d) => d.tail).join(', ')} on it` : ''].filter(Boolean).join('. ')].filter(Boolean); }
    case 'comp': {
      const id = String(r.id), c = s.comps.find((x) => x.id === id)!, w = watch(s), x = w.by.get(id), mag = w.mags[id], n = q.peopleIn(s, id), bits = roomLines(w, c).filter((l) => l.bold || /WORKS|DESTROYED|SMOKE/.test(l.t)).map((l) => l.t.charAt(0) + l.t.slice(1).toLowerCase()), next = w.catches.get(id);
      const people = n ? `${n} ${n === 1 ? 'person' : 'people'} in there` : 'Nobody in there', air = c.air < 0.6 ? `, air ${pct(c.air)}` : '';
      if (!bits.length) return [nameOf(s, r), next ? `Catches fire in about ${mmss(next.t)}` : `Nothing wrong. ${people}${air}`, `Without it: ${lower(q.lossOf[id] ?? 'nothing')}`];
      return [nameOf(s, r), bits.join(', '), `${x && !mag ? x.text + '. ' : ''}${people}${air}`];
    }
    case 'door': { const d = s.doors.find((x) => x.id === r.id)!, cut = d.state === 'sealed' ? null : q.sealCheck(s, d.id); return [nameOf(s, r), d.state === 'open' ? 'Open' : d.state === 'shut' ? 'Shut. People can pass' : 'Sealed. Nobody passes', cut ? cut.text : '']; }
    case 'team': { const t = s.teams.find((x) => x.id === r.id)!, now = q.teamNow(s, t); return [`${t.callsign}  ${t.lead.name}`, `${teamDoing(s, t)}. ${now.why}`, teamShape(t)]; }
    case 'mount': { const m = s.mounts.find((x) => x.id === r.id)!; return [nameOf(s, r), m.why?.text ?? (m.ready > 0 ? `${Math.round(m.ready)} ready` : 'Empty')]; }
    case 'tasking': { const t = s.taskings.find((x) => x.id === r.id); return t ? [t.title, t.brief] : []; }
    case 'rule': { const n = q.rulesNow(s).find((x) => x.id === r.id), x = n && s.rules[n.place]; return n && x ? [`${n.place + 1}. ${x.name}`, sentence(x), n.line, n.fired ? `Acted ${n.fired} ${n.fired === 1 ? 'time' : 'times'}, last ${mmss(s.time - n.lastFired!)} ago` : 'Has not acted yet'] : []; }
    default: return [nameOf(s, r)];
  }
}
export const marginText = (sec: number): string => sec < 0 ? `short by ${mmss(-sec)}` : sec > 3600 ? 'plenty to spare' : `${mmss(sec)} to spare`;
export { BUS_NAME, POWER, CATS };
