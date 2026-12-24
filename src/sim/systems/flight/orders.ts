import { reason, report } from '../../core/log.ts';
import { clamp, hypot } from '../../core/math.ts';
import { isNumber, no, OK, type Handlers } from '../../core/orders.ts';
import { airborne, findDrone, hasSpot, onBoard, spotDef } from '../../core/state.ts';
import { AIR, FLIGHT, ODDS } from '../../data/flight.ts';
import { AIRFRAMES } from '../../data/airframes.ts';
import { STRIP } from '../../data/layout.ts';
import type { Drone, Mission, Order, OrderResult, OrderSource, Reason, SimState } from '../../types.ts';
import type { Check } from '../../queries.ts';
import { occupantOf, stripFoul } from '../deck/api.ts';
import { secondsHomeFrom, secondsToTouch } from './eta.ts';
import { drainRate } from './energy.ts';
import { catOf, checkLaunch, launchBlocks, startLaunch, stopLaunch, type From } from './launch.ts';
import { begin, sendHome } from './missions.ts';
import { foulReason, landCheck, padTrouble } from './odds.ts';
import { call, percent, refOf, takenBy } from './radio.ts';
import { waveOff } from './recovery.ts';
import { loadoutFor, sortie } from './sortie.ts';
import { abandon } from './special.ts';
import { goRoundPad } from './vertical.ts';

const PLAY = 25000;
const none = (): OrderResult => no(reason('noDrone', 'No such airframe'));
const notFlying = (d: Drone): OrderResult => no(reason('notFlying', `${d.tail} is not flying`, [refOf(d)]));

/** Refusal for a gamble the player has not said yes to. Giving the same order with `force` goes ahead. */
function tooRisky(d: Drone, what: string, c: Check, again: Order): OrderResult {
  const w = c.factors[0]; return no(reason('risky', `${w ? `${w.text}. ` : ''}${percent(c.odds.crash)} chance of losing ${d.tail} on ${what}. Order it again to force it.`, [refOf(d), ...(w?.refs ?? [])], { actual: c.odds.crash * 100, limit: ODDS.refuse * 100, fix: again }));
}

/** Best place to launch from: free and healthy first, then the one whose track is clear, then the nearer one. */
export function pickCatapult(s: SimState, d: Drone): From | null {
  if (AIRFRAMES[d.type].vertical) return 'PAD';
  let best: From | null = null, score = Infinity;
  for (const id of ['C1', 'C2'] as const) {
    const cat = catOf(s, id)!; if (cat.health <= 0.2) continue; const sp = spotDef(id), o = occupantOf(s, id), lane = launchBlocks(s, d, id).filter((r) => r.code === 'lane').length;
    const v = (o && o.id !== d.id ? 1000 : 0) + s.drones.filter((x) => x.id !== d.id && x.plan.some((p) => p.do === 'goto' && p.to === id)).length * 500 + lane * 100 + hypot(sp.x - d.pose.x, sp.y - d.pose.y) * 0.1;
    if (v < score) { score = v; best = id; }
  }
  return best;
}

function checkMission(s: SimState, d: Drone, m: Mission): Reason | null {
  const f = FLIGHT[d.type], a = AIRFRAMES[d.type]; if (!f.can.includes(m.kind)) return reason('cannot', `${d.tail} is a ${a.name.toLowerCase()}, it cannot do that`, [refOf(d)]);
  if ('x' in m) {
    if (!isNumber(m.x) || !isNumber(m.y) || ('r' in m && !(isNumber(m.r) && m.r >= 0))) return reason('badPlace', 'That is not a place', [refOf(d)]);
    const far = hypot(m.x - s.ship.x, m.y - s.ship.y); if (far > PLAY) return reason('tooFar', `${Math.round(far / 1000)} km is beyond the area, limit ${PLAY / 1000}`, [refOf(d)], { actual: far / 1000, limit: PLAY / 1000 });
  } else {
    const id = 'target' in m ? m.target : m.contact; if (!s.contacts.some((c) => c.id === id)) return reason('noContact', 'That contact is gone', [refOf(d)]);
  }
  const need = loadoutFor(d, m); if (need && m.kind !== 'intercept') return reason(m.kind === 'attack' ? 'unarmed' : 'loadout', m.kind === 'attack' ? `${d.tail} carries no weapons` : `${d.tail} has no ${m.kind === 'rescue' ? 'winch' : 'cargo'} aboard`, [refOf(d)], onBoard(d) ? { fix: { type: 'loadout', drone: d.id, loadout: need } } : {});
  if (m.kind === 'attack') { const c = s.contacts.find((x) => x.id === m.contact)!, side = c.playerId ?? c.guess; if (side === 'friendly' || side === 'neutral') return reason('notHostile', `${c.label} is thought ${side}. Mark it hostile first`, [{ kind: 'contact', id: c.id }], { fix: { type: 'identify', contact: c.id, as: 'hostile' } }); }
  return null;
}
/** Seconds this mission leaves on station. */
function timeThere(s: SimState, d: Drone, m: Mission): number {
  const at = 'x' in m ? m : s.contacts.find((c) => c.id === ('target' in m ? m.target : m.contact)); if (!at) return 0;
  const from = airborne(d) ? d.pose : s.ship; return d.battery / drainRate(d, AIR.drain.cruise) - hypot(at.x - from.x, at.y - from.y) / FLIGHT[d.type].cruise - secondsHomeFrom(s, d, at);
}
export function giveMission(s: SimState, d: Drone, m: Mission | null, src: OrderSource): void {
  begin(s, d, m, src); if (!m) { call(s, d, 'info', `${d.tail} holding off the bow.`); return; }
  const t = timeThere(s, d, m); if (t < 60) call(s, d, 'warn', t < 0 ? `${d.tail} cannot get there and back on ${percent(d.battery)}. It will turn for home early.` : `${d.tail} on its way. Only ${Math.round(t)} seconds there.`);
}
/** Pass on what was ordered while it was out of contact. */
export function deliverOrders(s: SimState, d: Drone): void {
  const m = d.pendingMission; if (!m) return; d.pendingMission = null;
  if (m === 'recall') sendHome(s, d, d.cause, `${d.tail} has the recall, coming home.`); else { begin(s, d, m, d.cause); call(s, d, 'info', `${d.tail} has the new orders.`); }
}

const busy = (d: Drone): boolean => d.phase === 'final' || d.phase === 'rollout' || d.phase === 'launch' || (d.phase === 'bolter' && d.leg === 0) || (d.phase === 'hover');

export const flightOrders: Handlers = {
  launch(s, o, src) {
    const d = findDrone(s, o.drone); if (!d) return none();
    const here = d.place.kind === 'spot' ? d.place.spot : null, me = [refOf(d)];
    if (airborne(d)) return no(reason('flying', `${d.tail} is already flying`, me)); if (!onBoard(d) || d.place.kind === 'wreck') return no(reason('lost', `${d.tail} will not fly again`, me));
    if (d.phase === 'launch') return no(reason('launching', `${d.tail} is already launching`, me));
    if (o.cat && (AIRFRAMES[d.type].vertical !== (o.cat === 'PAD'))) return no(reason('wrongSpot', AIRFRAMES[d.type].vertical ? `${d.tail} takes off from the pad` : `${d.tail} needs a catapult`, me));
    if ((here === 'C1' || here === 'C2' || here === 'PAD') && (!o.cat || o.cat === here)) {
      const c = checkLaunch(s, d, here); if (c.blocked.length) return no(c.blocked[0]!);
      if (!o.force && c.odds.crash > ODDS.refuse) return tooRisky(d, 'launch', c, { ...o, force: true });
      takenBy(d, src); startLaunch(s, d, here); return OK;
    }
    const to = o.cat ?? pickCatapult(s, d); if (!to) return no(reason('noCatapult', 'Both catapults are broken', [{ kind: 'cat', id: 'C1' }, { kind: 'cat', id: 'C2' }]));
    const cat = catOf(s, to); if (cat && cat.health <= 0.2) return no(reason('catBroken', `${spotDef(to).name} is broken`, [{ kind: 'cat', id: to }]));
    // The deck system makes the trip and stops there. Launching stays a separate decision.
    takenBy(d, src); d.plan = [{ do: 'goto', to, via: null }, { do: 'launch' }]; return OK;
  },
  abortLaunch(s, o, src) {
    const d = findDrone(s, o.drone); if (!d) return none();
    if (d.phase !== 'launch') return no(reason('notLaunching', `${d.tail} is not launching`, [refOf(d)]));
    if (d.leg > 0 || d.place.kind !== 'spot') return no(reason('tooLate', `Too late, ${d.tail} is already moving`, [refOf(d)]));
    takenBy(d, src); stopLaunch(s, d); report(s, 'info', 'Deck', `${d.tail} launch stopped.`, { cause: src, ref: refOf(d) }); return OK;
  },
  mission(s, o, src) {
    const d = findDrone(s, o.drone); if (!d) return none();
    if (!onBoard(d) && !airborne(d)) return no(reason('lost', `${d.tail} is gone`, [refOf(d)])); if (d.place.kind === 'wreck') return no(reason('lost', `${d.tail} will not fly again`, [refOf(d)]));
    if (o.mission) { const bad = checkMission(s, d, o.mission); if (bad) return no(bad); }
    if (onBoard(d) || (d.phase === 'launch')) { d.mission = o.mission; takenBy(d, src); return OK; }
    if (d.battery <= 0) return no(reason('battery', `${d.tail} has no battery left`, [refOf(d)]));
    if (d.link === 'lost') { d.pendingMission = o.mission ?? 'recall'; takenBy(d, src); report(s, 'info', 'Air', `No contact with ${d.tail}. It gets the order when it answers.`, { cause: src, ref: refOf(d) }); return OK; }
    if (busy(d) && !(d.phase === 'hover' && d.leg === 0)) return no(reason('onFinal', `${d.tail} is on final, wave it off first`, [refOf(d)], { fix: { type: 'waveOff', drone: d.id } }));
    takenBy(d, src); if (d.phase === 'hover') { d.mission = o.mission; return OK; }
    giveMission(s, d, o.mission, src); return OK;
  },
  sortie(s, o, src) { return sortie(s, o, src, (m) => flightOrders.mission!(s, m, src), () => flightOrders.launch!(s, { type: 'launch', drone: o.drone }, src)); },
  recall(s, o, src) {
    const d = findDrone(s, o.drone); if (!d) return none(); if (!airborne(d)) return notFlying(d);
    if (d.link === 'lost') { d.pendingMission = 'recall'; takenBy(d, src); report(s, 'info', 'Air', `No contact with ${d.tail}. It gets the recall when it answers.`, { cause: src, ref: refOf(d) }); return OK; }
    if (['return', 'marshal', 'final', 'rollout', 'waveOff', 'bolter'].includes(d.phase) || (d.phase === 'hover' && d.leg === 1)) return no(reason('returning', `${d.tail} is already coming home`, [refOf(d)]));
    takenBy(d, src); if (d.phase === 'launch' || d.phase === 'hover') { d.mission = null; return OK; }
    sendHome(s, d, src, `${d.tail} coming home, battery ${percent(d.battery)}.`); return OK;
  },
  land(s, o, src) {
    const d = findDrone(s, o.drone); if (!d) return none(); if (!airborne(d)) return notFlying(d); const me = refOf(d);
    if (d.link === 'lost') return no(reason('noLink', `No contact with ${d.tail}`, [me]));
    if (d.phase === 'launch' || d.phase === 'hover') return no(reason('busy', d.phase === 'launch' ? `${d.tail} has only just left` : `${d.tail} is over the pad already`, [me]));
    if (d.phase === 'final' || (d.phase === 'bolter' && d.leg === 0)) return no(reason('onFinal', `${d.tail} is already on final`, [me]));
    if (d.cleared) return no(reason('cleared', `${d.tail} is already cleared to land`, [me]));
    const c = landCheck(s, d.id), strip = s.deck.strip, up = AIRFRAMES[d.type].vertical;
    if (up) { const p = padTrouble(s, d).find((r) => r.code === 'padTaken'); if (p) return no(p); }
    else {
      if (strip.closed && !o.force) return no(strip.closed); if (strip.health <= 0.2) return no(c.blocked.find((b) => b.code === 'stripBroken')!);
      // Something being towed clear will be gone in time. Something parked will not.
      const parked = stripFoul(s, STRIP.width - 2, d.id).filter((r) => { const x = r.kind === 'drone' ? findDrone(s, Number(r.id)) : null; return !!x && (x.place.kind === 'spot' || x.place.kind === 'loose' || x.place.kind === 'wreck'); });
      if (parked.length) return no(foulReason(s, parked));
    }
    // With the battery running out on the way, trying is still the best thing it can do.
    if (!o.force && c.odds.crash > ODDS.refuse && c.factors[0]?.code !== 'dry') return tooRisky(d, 'landing', c, { ...o, force: true });
    takenBy(d, src); d.cleared = true; if (d.phase === 'transit' || d.phase === 'station') sendHome(s, d, src, null);
    call(s, d, 'info', `${d.tail} cleared to land.`, 'Deck'); return OK;
  },
  abandon,
  waveOff(s, o, src) {
    const d = findDrone(s, o.drone); if (!d) return none(); if (!airborne(d) && d.phase !== 'rollout') return notFlying(d);
    if (AIRFRAMES[d.type].vertical && (d.phase === 'final' || (d.phase === 'hover' && d.leg === 1))) { if (d.phase === 'hover' && AIR.pad.hover - d.phaseT < 3) return no(reason('tooLate', `Too late, ${d.tail} is nearly down`, [refOf(d)])); takenBy(d, src); goRoundPad(s, d, 'Going round'); return OK; }
    if (d.phase === 'final' || (d.phase === 'marshal' && d.leg === 3)) {
      const t = secondsToTouch(s, d); if (t < AIR.final.waveOffUntil) return no(reason('tooLate', `Too late, ${d.tail} is ${Math.max(1, Math.round(t))} seconds out`, [refOf(d)], { actual: t, limit: AIR.final.waveOffUntil }));
      takenBy(d, src); waveOff(s, d, null, src); return OK;
    }
    if (d.phase === 'rollout' || (d.phase === 'bolter')) return no(reason('tooLate', d.phase === 'bolter' ? `${d.tail} is going round already` : `Too late, ${d.tail} is down`, [refOf(d)]));
    // Not on the way in yet: take the clearance back and hold.
    if (!d.cleared) return no(reason('notCleared', `${d.tail} is not cleared to land`, [refOf(d)]));
    takenBy(d, src); d.cleared = false; d.approach = null; if (d.phase === 'marshal' && d.leg > 0) { d.phase = 'return'; d.leg = 0; d.phaseT = 0; }
    // Told to hold, it holds until it hears otherwise from the player.
    if (src.by === 'player') d.manualUntil = -1; call(s, d, 'info', `${d.tail} holding, clearance withdrawn.`, 'Deck'); return OK;
  },
  recoverTo(s, o, src) {
    const d = findDrone(s, o.drone); if (!d) return none(); const me = refOf(d);
    if (!airborne(d) && d.phase !== 'rollout' && d.place.kind !== 'strip') return notFlying(d); if (o.to === null) { d.recoverTo = null; takenBy(d, src); return OK; }
    if (!hasSpot(o.to)) return no(reason('noSpot', 'There is no such spot', [me])); const sp = spotDef(o.to), a = AIRFRAMES[d.type], ref = { kind: 'spot' as const, id: o.to };
    if (a.vertical ? o.to !== 'PAD' : sp.kind === 'pad' || sp.kind === 'heavy') return no(reason('wrongSpot', a.vertical ? `${d.tail} lands on the pad` : `${sp.name} is for heavy lifters`, [me, ref]));
    if (s.deck.closedSpots[o.to]) return no(s.deck.closedSpots[o.to]!);
    const here = occupantOf(s, o.to); if (here && here.id !== d.id) return no(reason('occupied', `${here.tail} is on ${sp.name}`, [refOf(here), ref]));
    const other = s.drones.find((x) => x.id !== d.id && x.recoverTo === o.to); if (other) return no(reason('promised', `${sp.name} is kept for ${other.tail}`, [refOf(other), ref]));
    d.recoverTo = o.to; takenBy(d, src); return OK;
  },
  stack(s, o) {
    const d = findDrone(s, o.drone); if (!d) return none(); const k = s.deck.stack, i = k.indexOf(d.id);
    if (i < 0 || !isNumber(o.index)) return no(reason('notInStack', `${d.tail} is not in the stack`, [refOf(d)]));
    k.splice(i, 1); k.splice(clamp(Math.round(o.index), 0, k.length), 0, d.id); return OK;
  },
};
