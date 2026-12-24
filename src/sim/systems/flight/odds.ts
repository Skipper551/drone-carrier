import { reason } from '../../core/log.ts';
import { DEG, KN } from '../../core/math.ts';
import { findDrone, onBoard, spotDef } from '../../core/state.ts';
import { AIR, FLIGHT, ODDS, WORN } from '../../data/flight.ts';
import { AIRFRAMES } from '../../data/airframes.ts';
import { STRIP } from '../../data/layout.ts';
import { SHIP } from '../../data/ship.ts';
import type { Check } from '../../queries.ts';
import type { Drone, Odds, Reason, Ref, SimState } from '../../types.ts';
import { padTraffic, stripFoul } from '../deck/api.ts';
import { darkDeck, steadyWind } from '../ship/api.ts';
import { expectedMotion } from '../ship/motion.ts';
import { marginSeconds } from './energy.ts';
import { closure, toStrip } from './geometry.ts';

export type At = { heading: number; speed: number };
interface Air { head: number; cross: number; total: number; motion: number; turning: number; list: number }
type Risk = Omit<Odds, 'good'>;

/** Wind in knots, motion, list and turn rate in degrees: now, or as they would be on another course and speed. */
function conditions(s: SimState, where: 'cat' | 'strip', at?: At): Air {
  const S = s.ship, w = at ? steadyWind(s, at.heading, at.speed) : S.wod, full = SHIP.motionFull / DEG;
  return {
    head: w[where].head / KN, cross: Math.abs(w[where].cross) / KN, total: w.speed / KN,
    motion: (at ? expectedMotion(s.env, at.heading, at.speed) : S.deckMotion) * full,
    turning: at ? 0 : Math.abs(S.yawRate) / DEG, list: Math.abs(S.list) / DEG,
  };
}

/** Number for a sentence: whole, unless rounding would hide on which side of the limit it is. */
export function figure(v: number, limit?: number): string { const r = Math.round(v); return limit !== undefined && r === Math.round(limit) && Math.abs(v - limit) > 0.05 ? v.toFixed(1) : String(r); }

class Sum {
  risk: Risk = { bolter: 0, hard: 0, crash: 0 };
  private list: { r: Reason; size: number }[] = [];
  add(k: Risk, times: number, r: Reason | null): void {
    if (times <= 0) return; const b = k.bolter * times, h = k.hard * times, c = k.crash * times;
    this.risk.bolter += b; this.risk.hard += h; this.risk.crash += c; if (r && b + h + c > 0.004) this.list.push({ r, size: b + h + c * 2 });
  }
  /** Worth saying, but it changes no odds. */
  note(r: Reason): void { this.list.push({ r, size: 0 }); }
  done(blocked: Reason[]): Check {
    const k = this.risk, all = k.bolter + k.hard + k.crash, f = all > ODDS.most ? ODDS.most / all : 1, bolter = k.bolter * f, hard = k.hard * f, crash = k.crash * f;
    return { odds: { good: 1 - bolter - hard - crash, bolter, hard, crash }, factors: this.list.sort((a, b) => b.size - a.size).map((x) => x.r), blocked };
  }
}

const WIND: Ref = { kind: 'env', id: 'wind' }, SHIPREF: Ref = { kind: 'ship', id: 0 };
const crossReason = (v: number, limit: number): Reason => reason('crosswind', `Crosswind ${figure(v, limit)} knots, limit ${figure(limit)}`, [WIND], { actual: v, limit });
const headReason = (v: number, need: number): Reason => reason('headwind', v < 0 ? `Wind from astern, needs ${figure(need)} knots ahead` : `Headwind ${figure(v, need)} knots, needs ${figure(need)}`, [WIND], { actual: v, limit: need });
const motionReason = (v: number, limit: number): Reason => reason('motion', `Deck moving ${v.toFixed(1)} degrees, limit ${limit.toFixed(1)}`, [SHIPREF], { actual: v, limit });
const listReason = (v: number): Reason => reason('list', `Ship lists ${v.toFixed(1)} degrees`, [SHIPREF], { actual: v, limit: 1 });
const turnReason = (v: number): Reason => reason('turning', `Ship is still turning, ${v.toFixed(1)} degrees a second`, [SHIPREF], { actual: v, limit: 0.3 });
const wornReason = (name: string, health: number, ref: Ref): Reason => reason('worn', `${name} damaged, at ${Math.round(health * 100)} percent`, [ref], { actual: health * 100, limit: WORN * 100 });
const hullReason = (d: Drone): Reason => reason('hull', `${d.tail} is damaged, hull ${Math.round(d.hull * 100)} percent`, [{ kind: 'drone', id: d.id }], { actual: d.hull * 100, limit: 70 });

/** Chances for a landing now, or on another course. The simulation rolls against exactly these numbers. */
export function landCheck(s: SimState, drone: number, at?: At): Check {
  const d = findDrone(s, drone); if (!d) return { odds: { good: 0, bolter: 0, hard: 0, crash: 1 }, factors: [], blocked: [reason('noDrone', 'No such airframe')] };
  const f = FLIGHT[d.type], K = ODDS.land, up = AIRFRAMES[d.type].vertical, c = conditions(s, 'strip', at), sum = new Sum(), me: Ref = { kind: 'drone', id: d.id };
  const cross = up ? c.total : c.cross, crossMax = f.land.cross / KN, headMin = f.land.head / KN, motionMax = f.land.pitch / DEG;
  sum.add(K.base, 1, null);
  sum.add(K.cross, cross - crossMax, up ? reason('wind', `Wind over the pad ${figure(cross, crossMax)} knots, limit ${figure(crossMax)}`, [WIND], { actual: cross, limit: crossMax }) : crossReason(cross, crossMax));
  sum.add(K.head, headMin - c.head, headReason(c.head, headMin));
  sum.add(K.motion, c.motion - motionMax, motionReason(c.motion, motionMax));
  sum.add(K.list, c.list - 0.4, listReason(c.list));
  sum.add(K.hull, 0.7 - d.hull, hullReason(d));
  sum.add(K.dark, darkDeck(s), reason('dark', up ? 'The pad is dark' : 'The strip is dark', [SHIPREF]));
  if (d.battery < 0.03) sum.add(K.battery, 1, reason('battery', `Battery ${Math.ceil(d.battery * 100)} percent, no second try`, [me], { actual: d.battery * 100, limit: 3 }));
  const short = d.place.kind === 'air' && d.phase !== 'final' && d.phase !== 'launch' ? -marginSeconds(s, d) : 0;
  if (short > (up ? 0 : AIR.final.seconds)) sum.add(K.dry, 1, reason('dry', `The battery is flat ${Math.round(short)} seconds before the wires`, [me], { actual: -short, limit: 0 }));
  if (d.link === 'weak' && !up) sum.add(K.weakLink, 1, reason('link', 'Weak link, no help from the ship', [me]));
  const blocked: Reason[] = [];
  if (up) blocked.push(...padTrouble(s, d));
  else {
    const strip = s.deck.strip; if (strip.closed) blocked.push(strip.closed);
    if (strip.health <= 0.2) blocked.push(reason('stripBroken', 'The wires are out of action', [{ kind: 'strip', id: 'strip' }]));
    else sum.add(K.wires, WORN - strip.health, wornReason('Wires', strip.health, { kind: 'strip', id: 'strip' }));
    const core = stripFoul(s, STRIP.width - 2, d.id); if (core.length) blocked.push(foulReason(s, core));
    const span = AIRFRAMES[d.type].span;
    for (const r of stripFoul(s, span, d.id)) if (!core.some((x) => x.id === r.id)) sum.add(K.wing, 1, reason('wing', `${tailOf(s, r)} is inside the span of ${d.tail}`, [r]));
    // On final the ship's turn and the drone's own line count too. For anyone further out they will have passed.
    if (d.phase === 'final' && !at) {
      sum.add(K.turning, c.turning - 0.3, turnReason(c.turning));
      const p = toStrip(s, d.pose.x, d.pose.y), left = Math.max(0, p.a) / closure(s, d), off = Math.max(0, Math.abs(p.l) - left * 4);
      sum.add(K.lineup, off - 1.8, reason('lineup', `${figure(Math.abs(p.l))} metres ${p.l < 0 ? 'left' : 'right'} of the line`, [me], { actual: Math.abs(p.l), limit: 1.8 }));
    }
  }
  if (up) { sum.risk.hard += sum.risk.bolter; sum.risk.bolter = 0; }
  return sum.done(blocked);
}

const tailOf = (s: SimState, r: Ref): string => findDrone(s, Number(r.id))?.tail ?? 'Something';
export function foulReason(s: SimState, refs: Ref[]): Reason { return reason('stripFoul', refs.length === 1 ? `${tailOf(s, refs[0]!)} is on the strip` : `${refs.map((r) => tailOf(s, r)).join(', ')} are on the strip`, refs); }

/** Things that keep a lifter from using the pad. */
export function padTrouble(s: SimState, d: Drone): Reason[] {
  const out: Reason[] = [], P = AIR.pad;
  for (const o of s.drones) {
    if (o.id === d.id || !onBoard(o) || o.level !== 0) continue; const dx = o.pose.x - P.x, dy = o.pose.y - P.y, a = AIRFRAMES[o.type], reach = a.big ? 8.4 : 5.5;
    if (Math.sqrt(dx * dx + dy * dy) < AIRFRAMES[d.type].span / 2 + reach) out.push(reason('padTaken', `${o.tail} is on the pad`, [{ kind: 'drone', id: o.id }]));
  }
  // On deck the tow has already found a way round it. From the air the pad must be free of traffic.
  if (!onBoard(d)) for (const r of padTraffic(s, AIRFRAMES[d.type].span / 2, d.id)) if (!out.some((x) => x.refs[0]!.id === r.id)) out.push(reason('padTraffic', `${tailOf(s, r)} is being towed past the pad`, [r]));
  const c2 = s.deck.cats.find((c) => c.id === 'C2'); if (c2 && (c2.phase === 'tension' || c2.phase === 'firing')) out.push(reason('catBusy', 'Catapult 2 is launching across the pad', [{ kind: 'cat', id: 'C2' }]));
  return out;
}
/** Small airframes the downwash would shove about. */
export function inDownwash(s: SimState): Drone[] {
  const P = AIR.pad; return s.drones.filter((o) => o.place.kind === 'spot' && o.level === 0 && !o.lashed && !AIRFRAMES[o.type].big && o.phase === 'none' && Math.sqrt((o.pose.x - P.x) * (o.pose.x - P.x) + (o.pose.y - P.y) * (o.pose.y - P.y)) < P.r);
}

/** Share of the capacitor bank this launch takes: more when the headwind is short. */
export function launchCost(s: SimState, d: Drone, at?: At): number {
  const f = FLIGHT[d.type]; if (f.capacitor === 0) return 0;
  const head = (at ? steadyWind(s, at.heading, at.speed) : steadyWind(s, s.ship.heading, s.ship.speed)).cat.head;
  return f.capacitor + Math.max(0, (f.launch.head - head) / KN) * AIR.launch.chargePerKnot;
}

/** Chances for a launch. `lane` is what stands in the way, worked out by the caller. */
export function launchOdds(s: SimState, d: Drone, from: string, blocked: Reason[], at?: At): Check {
  const f = FLIGHT[d.type], K = ODDS.launch, up = AIRFRAMES[d.type].vertical, c = conditions(s, 'cat', at), sum = new Sum();
  const split = (k: number): Risk => ({ bolter: 0, hard: k * (1 - K.crash), crash: k * K.crash });
  const cross = up ? c.total : c.cross, crossMax = f.launch.cross / KN, headMin = f.launch.head / KN, motionMax = f.launch.pitch / DEG;
  sum.add(split(K.base), 1, null);
  sum.add(split(K.cross), cross - crossMax, up ? reason('wind', `Wind over the pad ${figure(cross, crossMax)} knots, limit ${figure(crossMax)}`, [WIND], { actual: cross, limit: crossMax }) : crossReason(cross, crossMax));
  if (!up) sum.add(split(K.head), headMin - c.head, headReason(c.head, headMin));
  sum.add(split(K.motion), c.motion - motionMax, motionReason(c.motion, motionMax));
  sum.add(split(K.list), c.list - 1, listReason(c.list));
  sum.add(split(K.turning), c.turning - 0.6, turnReason(c.turning));
  sum.add(split(K.hull), 0.7 - d.hull, hullReason(d));
  const cat = s.deck.cats.find((c) => c.id === from); if (cat && cat.health > 0.2) sum.add(split(K.worn), WORN - cat.health, wornReason(spotDef(from).name, cat.health, { kind: 'cat', id: from }));
  if (up) for (const o of inDownwash(s)) sum.note(reason('downwash', `${o.tail} on ${o.place.kind === 'spot' ? spotDef(o.place.spot).name : 'deck'} is not lashed, the downwash will shove it`, [{ kind: 'drone', id: o.id }], { fix: { type: 'lash', drone: o.id, on: true } }));
  return sum.done(blocked);
}
