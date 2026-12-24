import { DEG, KN, TAU, bearing, clamp, cos, hypot, sin } from '../sim/core/math.ts';
import { airborne, onBoard, spotDef } from '../sim/core/state.ts';
import { AIRFRAMES } from '../sim/data/airframes.ts';
import { FLIGHT } from '../sim/data/flight.ts';
import * as q from '../sim/queries.ts';
import { seaMotion } from '../sim/systems/ship/motion.ts';
import type { Drone, Mission, Order, SimState, Tasking } from '../sim/types.ts';

/** How a player plays. The habits are the same, the patience is not. */
export interface Style {
  /** Chance of a good launch or landing it waits for. 0: goes whatever the dial says. */
  launch: number; land: number; force: boolean;
  /** Seconds of battery left after landing at which it calls a drone home. */
  home: number;
  steer: 'plan' | 'rush' | 'none'; top: number;
  /** Meets raids with the interceptors: the nearest fit one to each hostile, somebody always next on the catapult. */
  defend: boolean;
  relay: boolean; repair: boolean; lash: boolean; watch: boolean; search: number; charge: boolean; extra: boolean;
  /** Knows that the pad and the wires want different courses, and that people come before airframes. */
  people: boolean;
  /** Sends one lifter to the trawler and keeps the other for the sick passenger, instead of both to the trawler. */
  passenger: boolean;
  /** Deck lights at night: only while somebody comes home, always everything, or as they were. */
  lights: 'landings' | 'flood' | 'none';
}
const CAREFUL: Style = { launch: 0.93, land: 0.9, force: false, home: 130, steer: 'plan', top: 18, defend: true, relay: true, repair: true, lash: true, watch: true, search: 2, charge: true, extra: true, people: false, passenger: false, lights: 'landings' };
export const STYLES = {
  /** Patient, tidy, and treats every airframe alike: a good player on the first try. */
  careful: CAREFUL,
  /** The same player after losing once with eight people in the stack. */
  practised: { ...CAREFUL, people: true },
  reckless: { launch: 0, land: 0, force: true, home: 20, steer: 'rush', top: 27, defend: true, relay: false, repair: false, lash: false, watch: false, search: 1, charge: false, extra: true, people: false, passenger: false, lights: 'flood' },
} satisfies Record<string, Style>;

/** Gives an order the way a hand does: true when it was accepted. One accepted order ends the turn. */
export type Give = (o: Order) => boolean;
export interface Memory { waits: Record<string, number>; helmAt: number }
export type Player = (v: SimState, give: Give, m: Memory) => boolean;

const CATS = ['C1', 'C2'] as const, HOMING = ['return', 'marshal', 'waveOff', 'bolter'];
const at = (d: Drone): string | null => (d.place.kind === 'spot' ? d.place.spot : null);
const ready = (d: Drone): boolean => at(d) === 'C1' || at(d) === 'C2' || at(d) === 'PAD';
const idle = (v: SimState, d: Drone): boolean => !v.deck.moves.some((m) => m.drone === d.id) && onBoard(d) && d.place.kind === 'spot' && d.phase === 'none' && !d.job && !d.plan.length;
const away = (d: Drone): boolean => airborne(d) && !HOMING.includes(d.phase) && d.phase !== 'final' && d.phase !== 'rollout';
/** The reserve it wants to bring home. An interceptor burns its battery in minutes, so a third of a scout's reserve is plenty. */
const reserve = (z: Style, d: Drone): number => Math.min(z.home, FLIGHT[d.type].endurance * z.home / 700);
const people = (d: Drone): number => d.stores['people'] ?? 0;
const taken = (d: Drone): boolean => d.mission !== null;

/** Where the work is: the place of a tasking as far as anybody knows. */
export function placeOf(v: SimState, k: Tasking): { x: number; y: number; r: number } | null {
  const c = q.contactById(v, Number(k.data['contact'] ?? 0)); if (c) return { x: c.x, y: c.y, r: 0 }; return k.area;
}
function doing(d: Drone, k: Tasking): boolean {
  const m = d.mission, c = Number(k.data['contact'] ?? 0); if (!m) return false;
  if ('contact' in m) return m.contact === c && c > 0 && (k.kind !== 'rescue' || m.kind === 'rescue');
  return !!k.area && (m.kind === 'scout' || m.kind === 'patrol') && hypot(m.x - k.area.x, m.y - k.area.y) < k.area.r + 500 && k.kind !== 'rescue';
}
const HELP: Record<string, string[]> = { search: ['scout'], identify: ['scout', 'interceptor'], intercept: ['interceptor'], rescue: ['lifter'], deliver: ['lifter'], escort: ['interceptor', 'scout'], strike: ['strike'], hunt: ['subhunter'], relay: ['relay'] };

export function player(z: Style): Player {
  return (v, give, m) => {
    const open = v.taskings.filter((k) => k.status === 'active'), mine = v.drones.filter((d) => d.place.kind !== 'gone' && d.place.kind !== 'wreck');
    return lamps(v, z, mine, give) || landings(v, z, mine, give) || launches(v, z, mine, give, m) || (z.defend && defence(v, z, mine, give, m)) || (z.watch && wishes(v, give)) || offers(v, z, mine, give) || sorties(v, z, mine, open, give) || recalls(v, z, mine, open, give)
      || relays(v, z, mine, open, give) || looks(v, z, mine, open, give) || deck(v, z, mine, open, give, m) || helm(v, z, mine, open, give, m);
  };
}

/** Lamps on for whoever comes home, dark for the rest of the night. */
function lamps(v: SimState, z: Style, all: Drone[], give: Give): boolean {
  if (z.lights === 'none' || q.nightNow(v) < 0.5) return false; const coming = all.some((d) => d.phase === 'final' || d.phase === 'rollout' || d.cleared || (d.phase === 'marshal' && hypot(d.pose.x - v.ship.x, d.pose.y - v.ship.y) < 2500));
  const to = z.lights === 'flood' ? 'flood' : coming ? 'landing' : 'dark'; return v.ship.lights !== to && give({ type: 'lights', to });
}

function landings(v: SimState, z: Style, all: Drone[], give: Give): boolean {
  const home = all.filter((d) => airborne(d) && (d.phase === 'marshal' || d.phase === 'return') && !d.cleared && d.link !== 'lost').sort((a, b) => q.marginSeconds(v, a) - q.marginSeconds(v, b));
  for (const d of home) {
    // One course suits the wires, another the pad. While people are up there, the pad decides.
    if (z.people && people(d) === 0 && q.marginSeconds(v, d) > 60 && all.some((x) => airborne(x) && people(x) > 0 && (HOMING.includes(x.phase) || x.phase === 'final') && q.secondsToTouch(v, x) < 120) && !AIRFRAMES[d.type].vertical) continue;
    const c = q.landCheck(v, d.id), left = q.marginSeconds(v, d); if (c.blocked.length && !z.force) continue;
    // A pilot with fuel can wait for a better deck. One without cannot.
    const ask = z.land === 0 ? 0 : left > 200 ? z.land : left > 110 ? z.land - 0.08 : left > 60 ? z.land - 0.25 : 0.2;
    if (c.odds.good >= ask && give({ type: 'land', drone: d.id, ...(z.force || left < 60 ? { force: true } : {}) })) return true;
  }
  return false;
}

function launches(v: SimState, z: Style, all: Drone[], give: Give, m: Memory): boolean {
  for (const d of all) {
    const spot = at(d); if (!ready(d) || d.phase !== 'none' || !taken(d) || v.deck.moves.some((x) => x.drone === d.id)) { delete m.waits[`go${d.id}`]; continue; }
    const since = (m.waits[`go${d.id}`] ??= v.time), c = q.launchCheck(v, d.id, spot as 'C1' | 'C2' | 'PAD'), wings = c.blocked.find((b) => b.fix);
    if (wings?.fix && give(wings.fix)) return true; if (c.blocked.length) continue;
    const ask = z.launch - (v.time - since > 75 ? 0.12 : 0) - (v.time - since > 150 ? 0.15 : 0);
    if (c.odds.good >= ask && give({ type: 'launch', drone: d.id, ...(z.force ? { force: true } : {}) })) return true;
  }
  return false;
}

function recalls(v: SimState, z: Style, all: Drone[], open: Tasking[], give: Give): boolean {
  for (const d of all) {
    if (!away(d) || d.phase === 'launch' || d.pendingMission === 'recall') continue; const left = q.marginSeconds(v, d);
    // Somebody hoisting people up is left alone as long as the battery allows.
    const hoist = d.phase === 'hover' || people(d) > 0, rest = hoist ? reserve(z, d) * 0.4 : reserve(z, d); if (left < rest && give({ type: 'recall', drone: d.id })) return true;
    if (hoist || d.type === 'relay') continue;
    if (guards(v, z, d)) continue;
    if (!d.mission || !(open.some((k) => doing(d, k)) || (z.watch && watching(v, d, open)))) { if (d.link !== 'lost' && give({ type: 'recall', drone: d.id })) return true; }
  }
  // The relay comes home when there is nothing left to talk to.
  const far = reach(v, all, open) > q.linkRange(v) * 0.8; if (!far) for (const d of all) if (d.type === 'relay' && away(d) && d.phase !== 'launch' && !all.some((x) => x !== d && airborne(x) && x.linkVia === d.id) && give({ type: 'recall', drone: d.id })) return true;
  return false;
}
/** Keeping an eye on people who wait for a lifter, or on a contact worth a look. */
function watching(v: SimState, d: Drone, open: Tasking[]): boolean {
  const m = d.mission; if (!m) return false; if ('contact' in m) { const c = q.contactById(v, m.contact); return !!c && q.sureOf(c) < 0.7; }
  return 'x' in m && open.some((k) => { const p = k.kind === 'rescue' ? placeOf(v, k) : null; return !!p && hypot(p.x - m.x, p.y - m.y) < 1500; });
}

const hunting = (v: SimState, d: Drone, id: number): boolean => !!d.mission && 'contact' in d.mission && d.mission.contact === id && d.place.kind !== 'gone';
/** A fighter with darts and battery stays out while something may still be coming. */
const guards = (v: SimState, z: Style, d: Drone): boolean => z.defend && ((d.type === 'interceptor' || d.type === 'swarm') && q.shotsLeft(d) > 0 || d.type === 'jammer') && raided(v);
/** Has anything hostile flown here lately, or has the fleet said that it will? */
function raided(v: SimState): boolean { return q.inbound(v).length > 0 || v.reports.some((r) => r.from === 'Fleet' && v.time - r.t < 200 && /wave|hostile/i.test(r.text)); }
/** Interceptors against a raid. One hunter for each hostile, two for the one that is nearly here. */
function defence(v: SimState, z: Style, all: Drone[], give: Give, m: Memory): boolean {
  const raid = q.inbound(v), mine = all.filter((d) => d.type === 'interceptor' && q.shotsLeft(d) > 0), free = (d: Drone): boolean => d.link !== 'lost' && (away(d) ? d.phase !== 'launch' && q.marginSeconds(v, d) > reserve(z, d) : HOMING.includes(d.phase) ? !d.cleared && q.marginSeconds(v, d) > reserve(z, d) * 1.6 : (idle(v, d) || (ready(d) && d.phase === 'none' && !d.job)) && d.battery > (z.charge ? 0.5 : 0.25)), busy = (d: Drone): boolean => !!d.mission && 'contact' in d.mission && raid.some((x) => hunting(v, d, x.c.id));
  for (const x of raid) {
    if (x.t > 200) continue; const on = mine.filter((d) => hunting(v, d, x.c.id)).length; if (on >= (z.watch && x.t < 25 ? 2 : 1)) continue;
    const best = mine.filter((d) => free(d) && !busy(d)).map((d) => ({ d, t: q.secondsToReach(v, d, x.c) ?? Infinity })).filter((o) => o.t < x.t + 30).sort((a, b) => a.t - b.t)[0];
    if (best && give({ type: 'mission', drone: best.d.id, mission: { kind: 'intercept', contact: x.c.id } })) return true;
  }
  if (more(v, z, all, raid, give)) return true;
  // Whoever watches the ship brings the others. One fighter drives him off, as long as nothing worse is about.
  const eye = z.watch && !raid.some((x) => x.t < 200) ? v.contacts.find((c) => c.looks === 'recon' && v.time - c.seenAt < 15 && hypot(c.x - v.ship.x, c.y - v.ship.y) < 12000) : undefined;
  if (eye && !mine.some((d) => hunting(v, d, eye.id))) { const d = mine.filter((x) => free(x) && !busy(x)).map((x) => ({ x, t: q.secondsToReach(v, x, eye) ?? Infinity })).filter((o) => o.t < 150).sort((a, b) => a.t - b.t)[0]; if (d && give({ type: 'mission', drone: d.x.id, mission: { kind: 'intercept', contact: eye.id } })) return true; }
  if (!raided(v)) return false;
  // Nothing in sight yet, but it is coming: one more on the catapult, and those already up wait where they can turn either way.
  const next = mine.filter((d) => idle(v, d) && !ready(d) && d.battery > (z.charge ? 0.8 : 0.3)).sort((a, b) => b.battery - a.battery)[0], cat = CATS.find((c) => (v.deck.cats.find((k) => k.id === c)?.health ?? 0) > 0.3 && !all.some((d) => at(d) === c || d.plan.length || v.deck.moves.some((k) => k.to === c)));
  if (next && cat && (m.waits['next'] ?? 0) < v.time) { m.waits['next'] = v.time + 15; if (give({ type: 'move', drone: next.id, to: cat })) return true; }
  return false;
}

/** Against three or more at once: the swarm waits out towards them, and with nobody left to send a jammer hides the ship. */
function more(v: SimState, z: Style, all: Drone[], raid: ReturnType<typeof q.inbound>, give: Give): boolean {
  const near = raid.filter((x) => x.t > 45 && x.t < 260); if (near.length < 3) return false; const c = near[0]!.c, S = v.ship, far = hypot(c.x - S.x, c.y - S.y) || 1;
  for (const [type, out] of [['swarm', 4200], ['jammer', 1500]] as const) {
    const d = all.find((x) => x.type === type && x.place.kind === 'spot' && !x.mission && idle(v, x) && x.battery > (z.charge ? 0.7 : 0.4) && (type === 'jammer' || q.shotsLeft(x) > 0)); if (!d || (type === 'jammer' && near.length < 4)) continue;
    const x = S.x + (c.x - S.x) / far * out, y = S.y + (c.y - S.y) / far * out; if (give({ type: 'mission', drone: d.id, mission: type === 'swarm' ? { kind: 'patrol', x, y, r: 1200 } : { kind: 'jam', x, y } })) return true;
  }
  return false;
}
/** The fleet has something to give: whoever is short of hands takes the crew, broken gear the repair party, everybody else an airframe. */
function wishes(v: SimState, give: Give): boolean {
  const o = v.scenario.offer; if (!o) return false; const worn = v.teams.reduce((n, t) => n + t.fatigue, 0) / v.teams.length, broken = [...v.deck.cats, ...v.deck.lifts].some((x) => x.health < 0.5) || v.comps.filter((c) => c.health < 0.6).length > 2;
  const pick = o.options.find((x) => x.id === (broken ? 'repair' : worn > 0.55 ? 'rest' : '')) ?? o.options[0]!; return give({ type: 'choose', option: pick.id });
}
function offers(v: SimState, z: Style, all: Drone[], give: Give): boolean {
  for (const k of v.taskings) if (k.status === 'offered') {
    const kinds = HELP[k.kind] ?? [], free = all.filter((d) => kinds.includes(d.type) && !taken(d) && d.battery > 0.5 && (z.repair ? d.hull > 0.6 : true)), busy = v.taskings.some((x) => x.status === 'active' && x.kind === k.kind && x.progress < x.need);
    if ((z.extra && (!z.watch || (free.length > 0 && (z.passenger || !busy)))) && give({ type: 'tasking', tasking: k.id, accept: true })) return true;
    if (z.watch && v.time - k.issuedAt > 60 && give({ type: 'tasking', tasking: k.id, accept: false })) return true;
  }
  return false;
}

function sorties(v: SimState, z: Style, all: Drone[], open: Tasking[], give: Give): boolean {
  for (const k of [...open].sort((a, b) => b.penalty - a.penalty)) {
    const p = placeOf(v, k), kinds = HELP[k.kind] ?? [], on = all.filter((d) => doing(d, k) || (k.kind === 'rescue' && people(d) > 0 && airborne(d))).length;
    const want = k.kind === 'search' ? z.search : k.kind === 'rescue' ? (k.need === 1 || z.passenger ? 1 : 2) : 1; if (on >= want || !p) continue;
    const free = all.filter((d) => kinds.includes(d.type) && !doing(d, k) && !(airborne(d) && people(d) > 0) && ((d.phase === 'none' && onBoard(d) && d.place.kind === 'spot' && !d.job) || (airborne(d) && !d.cleared && d.phase !== 'launch' && d.phase !== 'final' && d.phase !== 'bolter' && d.phase !== 'waveOff' && d.phase !== 'hover' && d.link !== 'lost')) && (!d.mission || !(open.some((x) => doing(d, x)) || watching(v, d, open))));
    const cost = (d: Drone): number => kinds.indexOf(d.type) * 60 + (airborne(d) ? 0 : ready(d) ? 20 : d.level === 0 ? 60 : 110) + (1 - d.battery) * 200 + (1 - d.hull) * 300;
    // The pad belongs to whoever is on the way home.
    if (z.watch && k.kind === 'rescue' && all.some((d) => d.type === 'lifter' && airborne(d) && (HOMING.includes(d.phase) || d.phase === 'final' || (d.phase === 'hover' && d.leg === 1)))) continue;
    for (const d of free.sort((a, b) => cost(a) - cost(b))) {
      if (airborne(d) ? q.marginSeconds(v, d) < reserve(z, d) * 1.4 : d.battery < (z.charge ? 0.55 : 0.3)) continue; if (z.repair && d.hull < 0.65) continue;
      if (z.watch && k.kind === 'search' && on === 1 && k.area && k.area.r > 2500) { // The second one takes the far half, so they do not follow each other around.
        const far = hypot(k.area.x - v.ship.x, k.area.y - v.ship.y) || 1, half: Mission = { kind: 'scout', x: k.area.x + (k.area.x - v.ship.x) / far * k.area.r * 0.45, y: k.area.y + (k.area.y - v.ship.y) / far * k.area.r * 0.45, r: k.area.r * 0.6 };
        if (give({ type: 'mission', drone: d.id, mission: half })) return true; continue;
      }
      if (give({ type: 'sortie', drone: d.id, tasking: k.id })) return true;
    }
  }
  // A mission without a way to the catapult is only a wish.
  for (const d of all) if (taken(d) && idle(v, d) && !ready(d) && give({ type: 'launch', drone: d.id })) return true;
  return false;
}

/** The furthest place anybody has to talk to, metres from the ship. */
function reach(v: SimState, all: Drone[], open: Tasking[]): number {
  let far = 0; for (const k of open) { const p = placeOf(v, k); if (p) far = Math.max(far, hypot(p.x - v.ship.x, p.y - v.ship.y) + p.r * 0.5); }
  for (const d of all) if (airborne(d) && d.type !== 'relay') far = Math.max(far, hypot(d.pose.x - v.ship.x, d.pose.y - v.ship.y)); return far;
}
function relays(v: SimState, z: Style, all: Drone[], open: Tasking[], give: Give): boolean {
  if (!z.relay || reach(v, all, open) < q.linkRange(v) * 0.85) return false;
  const up = all.filter((d) => d.type === 'relay' && (away(d) || (onBoard(d) && taken(d)))), fresh = up.filter((d) => !airborne(d) || q.marginSeconds(v, d) > z.home + 130); if (fresh.length) return false;
  let p: { x: number; y: number } | null = null, w = 0; for (const k of open) { const x = placeOf(v, k); if (x && k.penalty > w) { p = x; w = k.penalty; } } if (!p) return false;
  const d = all.filter((x) => x.type === 'relay' && idle(v, x) && !taken(x) && x.battery > 0.4).sort((a, b) => b.battery - a.battery)[0]; if (!d) return false;
  return give({ type: 'mission', drone: d.id, mission: { kind: 'relay', x: v.ship.x + (p.x - v.ship.x) * 0.6, y: v.ship.y + (p.y - v.ship.y) * 0.6 } });
}

/** Scouts that are out look at whatever nobody can name, and one stays with the people in trouble. */
function looks(v: SimState, z: Style, all: Drone[], open: Tasking[], give: Give): boolean {
  if (!z.watch) return false; const out = all.filter((d) => d.type === 'scout' && away(d) && d.phase !== 'launch' && d.link !== 'lost' && q.marginSeconds(v, d) > z.home + 40);
  for (const k of open) {
    const p = placeOf(v, k); if (!p) continue;
    if (k.kind === 'search') for (const c of v.contacts) {
      if (c.domain !== 'surface' || q.sureOf(c) >= 0.7 || v.time - c.seenAt > 60 || hypot(c.x - p.x, c.y - p.y) > p.r * 1.15 || all.some((d) => d.mission && 'contact' in d.mission && d.mission.contact === c.id)) continue;
      const d = out.filter((x) => !(x.mission && 'contact' in x.mission)).sort((a, b) => hypot(a.pose.x - c.x, a.pose.y - c.y) - hypot(b.pose.x - c.x, b.pose.y - c.y))[0];
      if (d && give({ type: 'mission', drone: d.id, mission: { kind: 'intercept', contact: c.id } })) return true;
    }
    if (k.kind === 'rescue' && k.need > 1 && !out.some((d) => watching(v, d, [k]))) { const d = out[0]; if (d && give({ type: 'mission', drone: d.id, mission: { kind: 'patrol', x: p.x, y: p.y, r: 700 } })) return true; }
  }
  return false;
}

function deck(v: SimState, z: Style, all: Drone[], open: Tasking[], give: Give, m: Memory): boolean {
  const once = (key: string, every: number): boolean => { if (v.time < (m.waits[key] ?? 0)) return false; m.waits[key] = v.time + every; return true; };
  if (z.repair) for (const d of all) if (d.hull < 0.7 && idle(v, d) && !taken(d) && once(`fix${d.id}`, 20)) { const at0 = at(d), bay = at0 && spotDef(at0).workshop; if (bay ? give({ type: 'repair', drone: d.id }) : d.hull < 0.6 && give({ type: 'plan', drone: d.id, plan: [{ do: 'repair' }] })) return true; }
  // Something is waiting to be fetched, sooner or later. The lifter should stand on the pad by then.
  const lifter = all.filter((d) => d.type === 'lifter' && idle(v, d) && !ready(d) && d.battery > 0.7 && d.hull > 0.65 && !taken(d))[0], pad = all.some((d) => at(d) === 'PAD' || (d.type === 'lifter' && (!!d.plan.length || HOMING.includes(d.phase) || d.phase === 'final')));
  if (z.watch && lifter && !pad && open.some((k) => k.kind === 'search' || k.kind === 'rescue') && once('pad', 15) && give({ type: 'launch', drone: lifter.id })) return true;
  // One pad for everybody: whoever stands on it without a job makes room for the one that needs it.
  const block = all.find((d) => at(d) === 'PAD' && idle(v, d) && !taken(d)), next = block && all.find((d) => d !== block && d.type === 'lifter' && (airborne(d) || taken(d)));
  if (z.repair && block && next && once('clear', 8)) { const to = q.nearestFree(v, block, (id) => id !== 'PAD' && spotDef(id).kind !== 'cat'); if (to && give({ type: 'move', drone: block.id, to })) return true; }
  // An armed interceptor on a free catapult is worth more than one in the hangar.
  if (z.watch) { const free = CATS.filter((c) => !all.some((d) => at(d) === c || d.plan.length)), n = all.filter((d) => d.type === 'interceptor' && idle(v, d) && !ready(d) && d.battery > 0.8)[0], calm = v.env.seaStateTarget < 2; if (calm && free.length && n && !all.some((d) => d.type === 'interceptor' && (ready(d) || airborne(d))) && once('alert', 20) && give({ type: 'launch', drone: n.id, cat: free[free.length - 1]! })) return true; }
  if (z.lash) {
    const soon = Math.max(v.env.seaState, v.env.seaStateTarget, ...q.outlook(v).filter((o) => o.t - v.time < 90).map((o) => o.seaState ?? 0));
    if (soon > 3.4 || q.deckStrain(v) > 0.7) for (const d of q.looseOnDeck(v)) if (idle(v, d) && !taken(d) && once(`lash${d.id}`, 12) && give({ type: 'lash', drone: d.id, on: true })) return true;
  }
  if (z.charge) {
    const low = all.filter((d) => idle(v, d) && !taken(d) && !ready(d) && d.battery < 0.85);
    for (const d of low) { const s0 = at(d); if (s0 && !spotDef(s0).charger && !d.lashed && once(`plug${d.id}`, 20)) { const to = q.nearestFree(v, d, (id) => spotDef(id).charger); if (to && give({ type: 'move', drone: d.id, to })) return true; } }
    const plugged = low.filter((d) => { const s0 = at(d); return !!s0 && spotDef(s0).charger; }).sort((a, b) => a.battery - b.battery);
    if (plugged.length && v.power.want.charging < 3 && once('juice', 30) && give({ type: 'power', bus: 'charging', notches: v.power.want.charging + 1 })) return true;
    for (const d of plugged) if (d.charge < 2 && d.battery < 0.75 && once(`fast${d.id}`, 30) && give({ type: 'charge', drone: d.id, rate: 2 })) return true;
  }
  return false;
}

/** Course and speed. A planner tries the dial for whoever needs the deck next, and closes the distance the rest of the time. */
function helm(v: SimState, z: Style, all: Drone[], open: Tasking[], give: Give, m: Memory): boolean {
  if (z.steer === 'none' || v.time < m.helmAt) return false; m.helmAt = v.time + 6; const S = v.ship;
  // Full speed at whatever is worth most, and never mind what the wind does on deck.
  if (z.steer === 'rush') { const k = open.filter((x) => placeOf(v, x)).sort((a, b) => b.penalty - a.penalty)[0], p = k && placeOf(v, k); if (!p) return false; const h = bearing(S.x, S.y, p.x, p.y), off = Math.abs(((S.orderedHeading - h + TAU * 1.5) % TAU) - TAU / 2); return off > 25 * DEG && give({ type: 'helm', heading: h, speed: z.top * KN }); }
  type Want = { d: Drone; urgent: number; land: boolean }; const wants: Want[] = [];
  for (const d of all) {
    if (airborne(d) && (HOMING.includes(d.phase) || d.phase === 'final' || (d.phase === 'hover' && d.leg === 1))) { const left = q.marginSeconds(v, d), t = q.secondsToTouch(v, d); if (d.phase === 'final' || d.phase === 'hover' || t < 110) wants.push({ d, land: true, urgent: (d.phase === 'final' || d.phase === 'hover' ? 4 : left < 150 ? 3 : 2) + (z.people && people(d) > 0 ? 2.5 : 0) }); }
    else if (ready(d) && taken(d)) wants.push({ d, land: false, urgent: 2.5 }); else if (taken(d) && d.plan.length && onBoard(d)) wants.push({ d, land: false, urgent: 0.8 });
  }
  wants.sort((a, b) => b.urgent - a.urgent); let goal: { x: number; y: number } | null = null, w = 0; for (const k of open) { const p = k.kind === 'intercept' || k.kind === 'identify' ? null : placeOf(v, k); if (p && k.penalty > w) { goal = p; w = k.penalty; } }
  const loose = q.looseOnDeck(v).length, gd = goal ? hypot(goal.x - S.x, goal.y - S.y) : 0;
  const value = (heading: number, speed: number): number => {
    let sum = 0; for (let i = 0; i < Math.min(3, wants.length); i++) { const x = wants[i]!; const c = x.land ? q.landCheck(v, x.d.id, { heading, speed }) : q.launchCheck(v, x.d.id, x.d.type === 'lifter' ? 'PAD' : at(x.d) === 'C2' ? 'C2' : 'C1', { heading, speed }); // Odds count from the top: the step from 87 to 99 percent matters more than anything else on the dial.
      sum -= x.urgent * (i === 0 ? 8 : 2.5) * (1 - c.odds.good); }
    const pitch = seaMotion(v.env, heading, speed).pitch / DEG; sum -= Math.max(0, pitch - 1.9) * 1.2 + Math.max(0, q.deckStrain(v, { heading, speed }) - 0.75) * (0.3 + loose * 0.7);
    if (goal && gd > 3500) sum += (wants.length ? 0.35 : 0.9) * ((goal.x - S.x) * sin(heading) + (goal.y - S.y) * cos(heading)) / gd * (speed / (15 * KN));
    const turn = Math.abs(((heading - S.heading + TAU * 1.5) % TAU) - TAU / 2); return sum - turn * 0.12;
  };
  let best = value(S.orderedHeading, S.orderedSpeed) + 0.22, h = NaN, k = 0;
  for (let a = 0; a < 360; a += 10) for (const kn of [6, 11, z.top]) { const x = value(a * DEG, kn * KN); if (x > best) { best = x; h = a * DEG; k = kn * KN; } }
  if (Number.isNaN(h)) return false; const need = q.notchesForSpeed(v, k);
  if (v.power.want.propulsion < need && give({ type: 'power', bus: 'propulsion', notches: clamp(need, 0, 8) })) { m.helmAt = v.time; return true; }
  return give({ type: 'helm', heading: h, speed: k });
}

/**
 * `idle`, `careful`, `practised`, `reckless`, or one of them without a habit: `careful-relay` never sends a relay,
 * `careful-steer` never touches the helm. What that costs shows what the habit is worth.
 */
export function playerNamed(name: string): Player | null {
  if (name === 'idle') return () => false; const [base, ...without] = name.split('-'); if (!base || !(base in STYLES)) return null;
  const z: Style = { ...STYLES[base as keyof typeof STYLES] };
  for (const w of without) if (w === 'steer') z.steer = 'none'; else if (w === 'defend' || w === 'relay' || w === 'repair' || w === 'lash' || w === 'watch' || w === 'charge' || w === 'extra') z[w] = false; else if (w === 'wait') { z.launch = 0; z.land = 0; z.force = true; } else if (w === 'second') z.search = 1; else if (w === 'fourteen') z.passenger = true; else return null;
  return player(z);
}
