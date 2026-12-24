import { emit, reason, report } from '../../core/log.ts';
import { no, OK, type Handlers } from '../../core/orders.ts';
import { findDrone, frameOf, onBoard, spotDef } from '../../core/state.ts';
import { WORK } from '../../data/deck.ts';
import { LIFTS } from '../../data/layout.ts';
import type { Drone, Reason, Ref, SimState } from '../../types.ts';
import { lose } from '../flight/api.ts';
import { stripFoul } from './api.ts';
import { advanceBots, advanceLifts, advanceMoves, cancelMove, dropMove, grantMoves, keepPoses, liftObstructed, startMove } from './moves.ts';
import { heavyWeather } from './loose.ts';
import { hasCorridor } from './obstacles.ts';
import { copyPlan, planRefusal, runPlan } from './plans.ts';
import { busyText, liftJam, moveOf, moveRefusal, nearestFree, outsideKey } from './trip.ts';
import { beginJob, chargeAll, chargeRefusal, loaded, loadoutOf, onCatapult, parked, setCharge, sound, spreadRefusal, standsOn, tidy, took, wings, workOn } from './work.ts';

/** Called once per step, in the order given in step.ts. */
export function deckSystem(s: SimState): void {
  tidy(s);
  const key = outsideKey(s); if (key !== s.deck.seen) { s.deck.seen = key; s.deck.rev++; }
  // Whatever the scenario parked at a plug or on a catapult counts as having just arrived there.
  if (s.tick === 1) for (const d of s.drones) if (d.place.kind === 'spot' && !moveOf(s, d.id)) parked(s, d, d.place.spot);
  keepPoses(s);
  advanceLifts(s); advanceBots(s);
  for (const a of advanceMoves(s)) parked(s, a.d, a.spot);
  for (const d of s.drones) { if (d.plan.length) runPlan(s, d); if (d.job) workOn(s, d); }
  grantMoves(s);
  for (const d of s.drones) if (onBoard(d)) wings(s, d);
  chargeAll(s); heavyWeather(s);
  s.deck.strip.foul = stripFoul(s);
}

const me = (d: Drone): Ref => ({ kind: 'drone', id: d.id });
/** Nobody can work on it: not aboard, launching, or on the end of a tow robot. */
function outOfReach(s: SimState, d: Drone | null): Reason | null {
  if (!d) return reason('noDrone', 'No such airframe');
  switch (d.place.kind) {
    case 'gone': return reason('gone', `${d.tail} is gone`, [me(d)]);
    case 'air': return reason('flying', `${d.tail} is in the air`, [me(d)]);
    case 'wreck': return reason('wreck', `${d.tail} is a wreck`, [me(d)]);
    case 'strip': return reason('strip', `${d.tail} is still on the strip`, [me(d)]);
  }
  if (d.phase === 'launch') return busyText(s, d);
  const m = moveOf(s, d.id); return m && hasCorridor(m) || d.place.kind === 'tow' ? reason('towed', `${d.tail} is being towed`, [me(d)], { fix: { type: 'cancel', drone: d.id } }) : null;
}
/** Loadouts and repairs need a hangar bay. The way out is a plan that goes there first. */
function inBay(s: SimState, d: Drone, what: string, step: { do: 'repair' } | { do: 'load'; loadout: string }): Reason | null {
  const at = standsOn(d); if (at && spotDef(at).workshop) return null;
  const to = nearestFree(s, d, (id) => spotDef(id).workshop);
  return reason('noBay', `${what} only in a hangar bay with a workshop${to ? '' : ', and none is free'}`, [me(d)], to ? { fix: { type: 'plan', drone: d.id, plan: [{ do: 'goto', to, via: null }, step] } } : {});
}

export const deckOrders: Handlers = {
  move(s, o, src) {
    const d = findDrone(s, o.drone), r = moveRefusal(s, d, o.to, o.via ?? null); if (r || !d) return no(r!);
    took(d, src); d.plan = []; startMove(s, d, o.to, o.via ?? null, src); return OK;
  },
  cancel(s, o, src) {
    const d = findDrone(s, o.drone), m = d ? moveOf(s, d.id) : null;
    if (d && !m && d.plan.length && onBoard(d) && d.phase === 'none' && !(d.plan[0]!.do === 'launch' && onCatapult(d))) { took(d, src); d.plan = []; return OK; }
    if (!d || !m) return no(reason('noMove', `${d?.tail ?? 'It'} is not on the move`, d ? [me(d)] : []));
    if (!cancelMove(s, m, d, src)) return no(reason('noWayBack', `${d.tail} has nowhere else to go, the tow goes on`, [me(d)]));
    took(d, src); d.plan = []; return OK;
  },
  plan(s, o, src) {
    const d = findDrone(s, o.drone); if (!d) return no(reason('noDrone', 'No such airframe')); if (d.place.kind === 'gone' || d.place.kind === 'wreck') return no(outOfReach(s, d)!);
    if (d.phase === 'launch') return no(busyText(s, d)!);
    const r = planRefusal(s, d, o.plan); if (r) return no(r); took(d, src); d.plan = copyPlan(o.plan); return OK;
  },
  liftSend(s, o, src) {
    const l = s.deck.lifts.find((x) => x.id === o.lift); if (!l) return no(reason('noLift', 'There is no such lift'));
    const ref = { kind: 'lift' as const, id: l.id }, name = LIFTS[l.id].name, jam = liftJam(s, l); if (jam) return no(jam);
    if (l.target === o.level) return no(reason('already', l.pos === o.level ? `${name} is already there` : `${name} is on its way`, [ref]));
    if (l.claim !== null) { const m = s.deck.moves.find((x) => x.id === l.claim), d = m ? findDrone(s, m.drone) : null; return no(reason('liftBusy', `${name} is carrying ${d?.tail ?? 'a tow'}`, [ref, ...(d ? [me(d)] : [])])); }
    if ((l.pos === 0 || l.pos === 1) && liftObstructed(s, l)) return no(reason('liftBlocked', `Something is standing on the edge of ${name}`, [ref]));
    l.target = o.level; l.cause = src; s.deck.rev++; return OK;
  },
  charge(s, o, src) {
    const d = findDrone(s, o.drone), r = outOfReach(s, d); if (r || !d) return no(r!);
    if (o.rate !== 0 && o.rate !== 1 && o.rate !== 2) return no(reason('badRate', 'Charge slowly, fast or not at all', [me(d)]));
    if (o.rate === d.charge) return no(reason('already', o.rate ? `${d.tail} is already charging` : `${d.tail} is not charging`, [me(d)]));
    if (o.rate) {
      let bad = chargeRefusal(d); if (bad?.code === 'noPlug') { const to = nearestFree(s, d, (id) => spotDef(id).charger); if (to) bad = { ...bad, fix: { type: 'move', drone: d.id, to } }; }
      if (bad) return no(bad);
    } else if (d.plan[0]?.do === 'charge') d.plan.shift();
    took(d, src); setCharge(s, d, o.rate); return OK;
  },
  loadout(s, o, src) {
    const d = findDrone(s, o.drone), r = outOfReach(s, d); if (r || !d) return no(r!); const l = loadoutOf(d, o.loadout);
    if (!l) return no(reason('noLoadout', `${d.tail} cannot carry that`, [me(d)])); if (loaded(d, l)) return no(reason('already', `${d.tail} already has ${l.name.toLowerCase()}`, [me(d)]));
    const bad = busyText(s, d) ?? inBay(s, d, 'Loadouts change', { do: 'load', loadout: l.id }); if (bad) return no(bad);
    took(d, src); beginJob(s, d, 'loadout', l); return OK;
  },
  repair(s, o, src) {
    const d = findDrone(s, o.drone), r = outOfReach(s, d); if (r || !d) return no(r!); if (sound(d)) return no(reason('sound', `Nothing to repair on ${d.tail}`, [me(d)]));
    const bad = busyText(s, d) ?? inBay(s, d, 'Repairs are done', { do: 'repair' }); if (bad) return no(bad);
    took(d, src); beginJob(s, d, 'repair'); return OK;
  },
  cancelJob(s, o, src) {
    const d = findDrone(s, o.drone); if (!d?.job) return no(reason('noJob', `Nobody is working on ${d?.tail ?? 'it'}`, d ? [me(d)] : []));
    // A plan that asked for this work would only start it again.
    const step = d.plan[0]?.do; if ((step === 'load' && d.job.kind === 'loadout') || (step === 'repair' && d.job.kind === 'repair')) d.plan.shift();
    took(d, src); d.job = null; s.deck.rev++; return OK;
  },
  fold(s, o, src) {
    const d = findDrone(s, o.drone), r = outOfReach(s, d); if (r || !d) return no(r!); const want = o.folded ? 1 : 0;
    if (!frameOf(d).folds) return no(reason('noFold', `The wings of ${d.tail} do not fold`, [me(d)])); if (d.foldTarget === want) return no(reason('already', `${d.tail} is already ${want ? 'folded' : 'spread'}`, [me(d)]));
    const tight = want ? null : spreadRefusal(s, d); if (tight) return no(tight);
    // Folding on a catapult means standing down, or the wings would open again.
    if (want && d.plan[0]?.do === 'launch') d.plan = [];
    took(d, src); d.foldTarget = want; s.deck.rev++; return OK;
  },
  lash(s, o, src) {
    const d = findDrone(s, o.drone), r = outOfReach(s, d); if (r || !d) return no(r!); const at = standsOn(d), k = at ? spotDef(at).kind : null;
    if (o.on === d.lashed) return no(reason('already', `${d.tail} is ${o.on ? 'already' : 'not'} lashed down`, [me(d)]));
    if (!o.on) { took(d, src); d.lashed = false; s.deck.rev++; return OK; }
    if (k !== 'park' && k !== 'bay' && k !== 'heavy') return no(reason('noLash', `${d.tail} can only be lashed down on a parking spot`, [me(d)]));
    const busy = busyText(s, d); if (busy) return no(busy); took(d, src); beginJob(s, d, 'lash'); return OK;
  },
  pushOverboard(s, o, src) {
    const d = findDrone(s, o.drone); if (!d || d.place.kind === 'gone' || d.place.kind === 'air') return no(outOfReach(s, d)!);
    if (d.place.kind === 'wreck') return no(reason('wreck', `The wreck of ${d.tail} is being cleared, ${Math.ceil(WORK.wreck - d.place.clear)} seconds left`, [me(d)]));
    if (d.phase === 'launch') return no(busyText(s, d)!); if (d.level !== 0 || d.pose.z < -0.01) return no(reason('below', `${d.tail} is below, only the flight deck has an edge to push it over`, [me(d)]));
    const m = moveOf(s, d.id); if (m) dropMove(s, m); took(d, src); if (src.by === 'player') d.cause = src;
    lose(s, d, 'Pushed overboard', `${d.tail} pushed overboard.`, 'ditch', null); return OK;
  },
  dropStores(s, o, src) {
    const d = findDrone(s, o.drone); if (!d || d.place.kind === 'gone' || d.place.kind === 'wreck') return no(outOfReach(s, d)!);
    if (!d.armed) return no(reason('unarmed', `${d.tail} has no weapons on board`, [me(d)])); if (onBoard(d) && d.level === 1) return no(reason('below', `${d.tail} is below, there is no edge to drop them over`, [me(d)]));
    if (d.link === 'lost') return no(reason('noLink', `No contact with ${d.tail}`, [me(d)])); if (d.phase === 'launch') return no(busyText(s, d)!);
    took(d, src); if (d.job?.kind === 'loadout') d.job = null; if (loadoutOf(d, 'clean')) { d.loadout = 'clean'; d.stores = {}; } else for (const k of Object.keys(d.stores)) d.stores[k] = 0;
    d.armed = false; d.cookoff = null; s.deck.rev++; emit(s, 'uncouple', me(d), { ...d.pose, frame: d.frame }); report(s, 'warn', onBoard(d) ? 'Deck' : 'Air', `${d.tail} dropped its weapons.`, { cause: src, ref: me(d) }); return OK;
  },
  releaseManual(s, o) {
    const d = findDrone(s, o.drone); if (!d || d.place.kind === 'gone') return no(outOfReach(s, d)!);
    if (!d.manual) return no(reason('already', `The rules already have ${d.tail}`, [me(d)])); d.manual = false; d.manualUntil = 0; return OK;
  },
};
