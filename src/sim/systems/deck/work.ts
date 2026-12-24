/** Work on airframes that stand still: charging, loadouts, repairs, lashing, wings, wrecks. */
import { SWARM } from '../../data/missions.ts';
import { podsHot, refit } from '../flight/special.ts';
import { convexOverlap, placePoly, pointInPoly } from '../../core/geom.ts';
import { emit, reason, report } from '../../core/log.ts';
import { approach, clamp } from '../../core/math.ts';
import { DT, frameOf, onBoard, spotDef, systemHealth } from '../../core/state.ts';
import type { Loadout } from '../../data/airframes.ts';
import { CHARGE, FAST_WEAR, FOLDED_CHARGE, NO_LIVE_CHARGE, QUEUE, TOW, WORK } from '../../data/deck.ts';
import { BULKHEADS, LIFTS } from '../../data/layout.ts';
import type { Drone, DroneJob, LiftId, OrderSource, Reason, Ref, SimState, SpotId } from '../../types.ts';
import { crewWork } from '../crew/api.ts';
import { corridorMeets, setPlace } from './api.ts';
import { DECK_POLY, HANGAR_POLY, ISLAND_POLY, liftPoly, nearestEdge } from './grid.ts';
import { hasCorridor, hull } from './obstacles.ts';
import { list, moveOf } from './trip.ts';

const me = (d: Drone): Ref => ({ kind: 'drone', id: d.id });
const note = (s: SimState, d: Drone, text: string): void => { d.history.push({ t: s.time, text }); if (d.history.length > 40) d.history.shift(); };
/** The spot it stands on, null while it is anywhere else or on the move. */
export const standsOn = (d: Drone): SpotId | null => (d.place.kind === 'spot' ? d.place.spot : null);
/** An order from the player takes the drone away from the rules. Any other source is remembered as the cause. */
export function took(d: Drone, src: OrderSource): void { if (src.by === 'player') { d.manual = true; d.manualUntil = 0; d.cause = null; } else d.cause = src; }

/** How fast the teams work, 1 is normal. Fewer or tired people are slower, a team sent to this drone helps. */
export function workRate(s: SimState, kind: DroneJob['kind'] | 'wreck', drone = 0): number { return crewWork(s, kind, drone); }

// ---------------------------------------------------------------- charging

/** Why it cannot charge where it stands. */
export function chargeRefusal(d: Drone): Reason | null {
  const at = standsOn(d);
  if (!at || !spotDef(at).charger) return reason('noPlug', at ? `There is no plug at ${spotDef(at).name}` : `${d.tail} is not at a plug`, [me(d)]);
  if (NO_LIVE_CHARGE.includes(d.type) && d.armed) return reason('armed', `${d.tail} is armed. No charging with live weapons on board`, [me(d)]);
  if (d.battery >= WORK.soundHull) return reason('full', `${d.tail} is full`, [me(d)], { actual: d.battery * 100, limit: 100 });
  return null;
}
export function setCharge(s: SimState, d: Drone, rate: 0 | 1 | 2): void {
  if (rate && !d.charge) { d.chargeAt = s.time; emit(s, 'chargeStart', me(d), d.pose); }
  d.charge = rate; if (!rate) d.chargeRate = 0;
}
/** Plug in on arrival, slowly, without being asked. */
export function plugIn(s: SimState, d: Drone): void {
  if (d.charge || chargeRefusal(d)) return;
  setCharge(s, d, 1); note(s, d, `Plugged in at ${spotDef(standsOn(d)!).name} on arrival`);
}
/** Battery per second for this many notches. Folded wings hold the heat in and halve it. */
export function chargeSpeed(d: Drone, notches: number): number {
  const c = CHARGE[d.type], slow = 1 / c.slowSeconds, fast = 1 / c.fastSeconds;
  const r = notches <= c.slow ? slow * notches / c.slow : slow + (fast - slow) * Math.min(1, (notches - c.slow) / (c.fast - c.slow));
  return frameOf(d).folds && d.fold > 0.5 ? r * FOLDED_CHARGE : r;
}
/** Notches each one gets, in order of asking: a slow charge for everybody first, then the fast ones share the rest. */
export function shareCharge(on: readonly Pick<Drone, 'type' | 'charge'>[], notches: number): number[] {
  let left = notches; const got = on.map((d) => { const n = Math.min(left, CHARGE[d.type].slow); left -= n; return n; });
  on.forEach((d, i) => { if (d.charge === 2 && got[i]! >= CHARGE[d.type].slow) { const n = Math.min(left, CHARGE[d.type].fast - CHARGE[d.type].slow); left -= n; got[i]! += n; } });
  return got;
}
/** Share out the charging bus and let it flow. */
export function chargeAll(s: SimState): void {
  const on = s.drones.filter((d) => d.charge > 0).sort((a, b) => a.chargeAt - b.chargeAt || a.id - b.id); if (!on.length) return;
  const got = shareCharge(on, s.power.got.charging), works = systemHealth(s, 'chargers');
  on.forEach((d, i) => {
    const no = chargeRefusal(d); if (no && no.code !== 'full') { setCharge(s, d, 0); if (no.code === 'armed') report(s, 'warn', 'Deck', `${d.tail} is armed, charging stopped.`, { ref: me(d) }); return; }
    d.chargeRate = podsHot(s, d) > 0 ? 0 : chargeSpeed(d, got[i]!) * works; const add = Math.min(1 - d.battery, d.chargeRate * DT); d.battery += add;
    if (got[i]! > CHARGE[d.type].slow) d.wear = Math.min(1, d.wear + add * FAST_WEAR);
    if (d.battery < 1 - 1e-9) return;
    d.battery = 1; setCharge(s, d, 0); emit(s, 'chargeDone', me(d), d.pose); report(s, 'info', 'Deck', `${d.tail} charged.`, { ref: me(d) });
  });
}

// ---------------------------------------------------------------- jobs

export const loadoutOf = (d: Drone, id: string): Loadout | null => frameOf(d).loadouts.find((l) => l.id === id) ?? null;
/** Has this loadout with nothing used up. */
export const loaded = (d: Drone, l: Loadout): boolean => d.loadout === l.id && d.armed === l.armed && (d.type !== 'swarm' || d.units === SWARM.units) && Object.keys(l.stores).every((k) => d.stores[k] === l.stores[k]);
export const sound = (d: Drone): boolean => d.hull >= WORK.soundHull && d.wear < WORK.soundWear;
export const repairSeconds = (d: Drone): number => Math.max(WORK.repairMin, WORK.repairFull * (1 - d.hull));

export function beginJob(s: SimState, d: Drone, kind: DroneJob['kind'], loadout: Loadout | null = null): void {
  d.job = { kind, progress: 0, need: kind === 'repair' ? repairSeconds(d) : kind === 'lash' ? WORK.lash : loadout?.seconds ?? 60, loadout: loadout?.id ?? null }; s.deck.rev++;
}
export function workOn(s: SimState, d: Drone): void {
  const j = d.job; if (!j) return;
  const left = j.need - j.progress, by = Math.min(left, DT * workRate(s, j.kind, d.id)); j.progress += by;
  // Repairs count as they go, so stopping half way keeps what was done.
  if (j.kind === 'repair' && left > 0) d.hull = Math.min(1, d.hull + (1 - d.hull) * by / left);
  if (j.progress < j.need - 1e-6) return;
  d.job = null; s.deck.rev++; let text = '';
  if (j.kind === 'repair') { d.hull = 1; d.wear *= 1 - WORK.wearFixed; text = `${d.tail} repaired.`; }
  else if (j.kind === 'lash') { d.lashed = true; text = `${d.tail} lashed down.`; }
  else { const l = loadoutOf(d, j.loadout ?? ''); if (l) { d.loadout = l.id; d.stores = { ...l.stores }; d.armed = l.armed; refit(d); text = `${d.tail} loaded: ${l.name.toLowerCase()}.`; } }
  emit(s, 'jobDone', me(d), d.pose); if (text) { note(s, d, text); report(s, 'info', 'Deck', text, { cause: d.cause, ref: me(d) }); }
}

// ---------------------------------------------------------------- wings

/** What keeps it from spreading its wings where it stands. */
export function spreadRefusal(s: SimState, d: Drone): Reason | null {
  const p = placePoly(frameOf(d).spread, d.pose.x, d.pose.y, d.pose.h), name = `spread ${d.tail} here`;
  // Never tip to tip: the neighbour would clip the wing on the first bit of a turn.
  const near = s.drones.filter((o) => o.id !== d.id && onBoard(o) && o.level === d.level && o.place.kind !== 'tow' && convexOverlap(hull(o), p, TOW.clearance));
  if (near.length) return reason('noRoom', `No room to ${name}, ${list(near.map((o) => o.tail))} ${near.length > 1 ? 'are' : 'is'} too close`, near.map(me));
  for (const l of ['L1', 'L2'] as LiftId[]) if (standsOn(d) !== l && convexOverlap(liftPoly(l), p)) return reason('noRoom', `No room to ${name}, a wing would jam ${LIFTS[l].name}`, [{ kind: 'lift', id: l }]);
  const edge = d.level === 0 ? DECK_POLY : HANGAR_POLY;
  if (p.some((v) => !pointInPoly(v.x, v.y, edge) && nearestEdge(v.x, v.y, edge) > 0.3) || (d.level === 0 ? convexOverlap(p, ISLAND_POLY) : BULKHEADS.some((b) => p.some((v) => v.x < b.x) && p.some((v) => v.x > b.x)))) return reason('noRoom', `No room to ${name}`, [me(d)]);
  for (const m of s.deck.moves) if (m.drone !== d.id && hasCorridor(m) && m.legs[m.leg]?.level === d.level && corridorMeets(m, p, TOW.clearance)) { const o = s.drones.find((x) => x.id === m.drone); return reason('noRoom', `${o?.tail ?? 'A tow'} is being towed past ${d.tail}`, [{ kind: 'drone', id: m.drone }]); }
  return null;
}
export const onCatapult = (d: Drone): boolean => { const at = standsOn(d); return at === 'C1' || at === 'C2'; };
const sayReady = (s: SimState, d: Drone): void => { report(s, 'info', 'Deck', `${d.tail} ready on ${spotDef(standsOn(d)!).name.toLowerCase()}.`, { cause: d.cause, ref: me(d) }); };

/** Wings move at their own pace. On a catapult they open by themselves as soon as there is room. */
export function wings(s: SimState, d: Drone): void {
  const a = frameOf(d); if (!a.folds) return;
  if (d.foldTarget === 1 && d.phase === 'none' && d.plan[0]?.do === 'launch' && onCatapult(d) && (s.tick + d.id) % 5 === 0 && !(moveOf(s, d.id)) && !spreadRefusal(s, d)) { d.foldTarget = 0; s.deck.rev++; }
  if (d.fold === d.foldTarget) return;
  const was = d.fold; if (was === 0 || was === 1) emit(s, 'fold', me(d), d.pose);
  d.fold = approach(was, d.foldTarget, DT / a.foldSeconds); if (Math.abs(d.fold - d.foldTarget) < 1e-9) d.fold = d.foldTarget;
  if (was < 0.5 !== d.fold < 0.5 || d.fold === d.foldTarget) s.deck.rev++;
  if (d.fold === 0 && d.phase === 'none' && d.plan[0]?.do === 'launch' && onCatapult(d)) sayReady(s, d);
}

/** It has just been parked. */
export function parked(s: SimState, d: Drone, spot: SpotId): void {
  const k = spotDef(spot).kind;
  if (k === 'cat' || (k === 'pad' && frameOf(d).vertical)) { if (!d.plan.length) d.plan = [{ do: 'launch' }]; if (!frameOf(d).folds && d.plan[0]!.do === 'launch') sayReady(s, d); }
  plugIn(s, d);
}

// ---------------------------------------------------------------- the rest of the deck

export function tidy(s: SimState): void {
  if (s.deck.hazards.some((h) => h.until <= s.time)) { s.deck.hazards = s.deck.hazards.filter((h) => h.until > s.time); s.deck.rev++; }
  for (const d of s.drones) {
    if (d.place.kind === 'wreck') {
      d.job = null; if (d.charge) setCharge(s, d, 0); if (d.phase !== 'none') continue;
      d.place.clear = clamp(d.place.clear + DT * workRate(s, 'wreck', d.id), 0, WORK.wreck);
      if (d.place.clear >= WORK.wreck - 1e-6) { setPlace(s, d, { kind: 'gone', how: 'Wreck cleared away', at: s.time }); report(s, 'info', 'Deck', `The wreck of ${d.tail} is cleared away.`, { ref: me(d) }); }
      continue;
    }
    // The player's word stands until the order is done and a little longer, then the rules may have it back.
    if (!d.manual || !onBoard(d)) continue;
    if (d.phase !== 'none' || d.job || d.plan.length || d.place.kind === 'strip' || moveOf(s, d.id)) d.manualUntil = 0;
    else if (d.manualUntil === 0) d.manualUntil = s.time + QUEUE.manualHold;
    else if (s.time > d.manualUntil) { d.manual = false; d.manualUntil = 0; }
  }
}
