/** Runs the rooms, says what happens in them, and decides when the ship is lost. */
import { emit, reason, report } from '../../core/log.ts';
import { clamp01, DEG, hypot } from '../../core/math.ts';
import { no, OK, type Handlers } from '../../core/orders.ts';
import { rnd, roll } from '../../core/rng.ts';
import { compDef, DT, onBoard } from '../../core/state.ts';
import { BATTERY, CHARGER_HEAT, COOKOFF, FIRE, HEAT, LIST, MAGAZINE } from '../../data/damage.ts';
import { BULKHEADS, COMPS, DOORS } from '../../data/layout.ts';
import type { CompState, Drone, SimState } from '../../types.ts';
import { arrived, clock, count, sealCheck } from '../crew/api.ts';
import { tell } from '../crew/auto.ts';
import { kill } from '../crew/people.ts';
import { isRealDoor } from '../crew/route.ts';
import { footprint, towThrough } from '../deck/api.ts';
import { finish } from '../director/index.ts';
import { batter, lowerName, strikeShip } from './api.ts';
import { secondTeam } from './call.ts';
import { conditions, forecast, inFire, magazineEmpty, magRoom, pumpPower, roomOfDrone, type Forecast } from './forecast.ts';
import { advanceRooms, leanFor, magazineHeats, roomIndex, ROOMS, waterMoment } from './rooms.ts';

const burning = new Uint8Array(ROOMS), alive = new Float64Array(ROOMS), from: number[] = new Array<number>(ROOMS).fill(-1);
const SECOND = Math.round(1 / DT);

export function damageSystem(s: SimState): void {
  const D = s.damage;
  if (D.doom && s.time >= D.doom.at) { finish(s, false, D.doom.title, D.doom.because); return; }
  for (let i = 0; i < ROOMS; i++) { burning[i] = s.comps[i]!.fire > 0 ? 1 : 0; alive[i] = s.comps[i]!.health; }
  notice(s);
  // A quiet ship costs nothing: no room has anything in it, no door is sealed, no charger is pushed.
  if (!quiet(s)) { advanceRooms(s.comps, conditions(s), DT, from); for (let i = 0; i < ROOMS; i++) changed(s, i); }
  airframes(s); magazines(s); water(s);
  if (s.tick % SECOND === 7) { settle(s); systems(s); }
  if (s.tick % (SECOND * MAGAZINE.look) === 8) look(s);
  if (s.tick % (SECOND * MAGAZINE.look) === 23) calls(s);
}

function quiet(s: SimState): boolean {
  for (const c of s.comps) if (c.fire > 0 || c.heat > 0 || c.smoke > 0 || c.water > 0 || c.breach > 0 || c.air < 1 || c.flooding) return false;
  for (const d of s.doors) if (d.state === 'sealed') return false;
  let fast = 0; for (const d of s.drones) if (d.charge === 2) fast++; return fast < CHARGER_HEAT.from;
}
/** Trouble that something else began, a scenario for one: give it a report to hang the rest on. */
function notice(s: SimState): void {
  for (const c of s.comps) {
    if (c.because !== null || (c.fire === 0 && c.breach === 0)) continue;
    const said = [...s.reports].reverse().find((r) => r.ref?.kind === 'comp' && r.ref.id === c.id && s.time - r.t < 3);
    c.because = said?.id ?? report(s, 'bad', 'Damage control', c.fire > 0 ? `Fire, ${lowerName(c.id)}.` : `Water is coming in, ${lowerName(c.id)}.`, { ref: { kind: 'comp', id: c.id } });
  }
}
/** Say what the room model just did, with the room it came from as the cause. */
function changed(s: SimState, i: number): void {
  const c = s.comps[i]!, id = c.id, ref = { kind: 'comp' as const, id }, d = COMPS[i]!, at = { x: (d.x0 + d.x1) / 2, y: (d.y0 + d.y1) / 2, z: -8 * d.level };
  if (c.fire > 0 && !burning[i]) {
    const f = from[i]!, src = f >= 0 && s.comps[f]!.heat > c.heat - 0.1 && s.comps[f]!.because !== null ? s.comps[f]! : null, again = c.because !== null && s.damage.told[`out:${id}`] !== undefined;
    c.seat = src ? edge(i, f) : at;
    const chargers = id === 'CHG' && !src;
    c.because = report(s, 'bad', 'Damage control', again && !src ? `${d.name} has caught fire again, it was still hot.` : src ? `The fire has spread from ${lowerName(src.id)} to ${lowerName(id)}.` : chargers ? 'The charger room has caught fire. Too many on fast charge for too long.' : `${d.name} has caught fire from the heat.`, { ref, because: src?.because ?? c.because });
    emit(s, 'fire', ref, { ...at, mag: c.fire });
  }
  if (c.fire === 0 && burning[i]) { emit(s, 'fireOut', ref, at); report(s, 'good', 'Damage control', c.heat > HEAT.safe ? `Fire out, ${lowerName(id)}. It is still hot.` : `Fire out, ${lowerName(id)}.`, { ref }); s.damage.told[`out:${id}`] = s.time; delete s.damage.told[`losing:${id}`]; }
  if (c.health <= 0 && alive[i]! > 0) c.because = report(s, 'bad', 'Damage control', `${d.name} ${d.level === 0 || d.system === 'hangar' ? 'is burnt out' : 'is lost'}.`, { ref, because: c.because });
}
/** A fire that comes through a bulkhead starts at that bulkhead. */
function edge(i: number, f: number): { x: number; y: number } {
  const a = COMPS[i]!, b = COMPS[f]!, mid = (p0: number, p1: number, q0: number, q1: number): number => { const lo = Math.max(p0, q0), hi = Math.min(p1, q1); return lo <= hi ? (lo + hi) / 2 : (p0 + p1) / 2 < q0 ? p1 - 1 : p0 + 1; };
  return { x: mid(a.x0, a.x1, b.x0, b.x1), y: mid(a.y0, a.y1, b.y0, b.y1) };
}

/** Fire eats airframes that stand in it, and live weapons do not wait for ever. */
function airframes(s: SimState): void {
  for (const d of s.drones) {
    if (d.hotUntil > 0) relight(s, d);
    if (!onBoard(d) || d.place.kind === 'wreck') { if (d.cookoff !== null) d.cookoff = null; continue; }
    if (d.frame !== 'ship') continue; const i = roomOfDrone(d), c = i >= 0 ? s.comps[i]! : null, hot = !!c && c.fire > 0 && inFire(s, d, i);
    if (hot && c!.fire > BATTERY.from && d.battery > BATTERY.least) d.hotUntil = s.time + BATTERY.hot;
    if (hot) batter(s, d, FIRE.airframe * c!.fire * DT, c!.because);
    if (d.cookoff === null) {
      if (!d.armed || !hot || c!.fire < COOKOFF.start) continue;
      d.cookoff = COOKOFF.seconds; report(s, 'bad', 'Deck', `Live weapons on ${d.tail} are in the fire. ${COOKOFF.seconds} seconds until they go.`, { ref: { kind: 'drone', id: d.id }, because: c!.because }); continue;
    }
    if (!d.armed || !hot || c!.fire < COOKOFF.stop) { d.cookoff = null; if (d.armed) report(s, 'good', 'Deck', `${d.tail} is out of the heat.`, { ref: { kind: 'drone', id: d.id } }); continue; }
    d.cookoff = Math.max(0, d.cookoff - DT); if (d.cookoff > 0) continue;
    d.cookoff = null; d.armed = false; for (const k of Object.keys(d.stores)) d.stores[k] = 0;
    strikeShip(s, { x: d.pose.x, y: d.pose.y, level: d.level, energy: COOKOFF.energy[d.type] ?? COOKOFF.light, kind: 'cookoff', because: c!.because, text: `The weapons on ${d.tail} have cooked off, ${lowerName(c!.id)}.` });
  }
}

/** A battery that was in the flames is not done when they are out. Hoses cool it, or it goes over the side. */
function relight(s: SimState, d: Drone): void {
  if (s.time >= d.hotUntil || !onBoard(d) || d.frame !== 'ship') { d.hotUntil = 0; return; }
  const i = roomOfDrone(d), c = i >= 0 ? s.comps[i]! : null; if (!c || c.fire > 0) return;
  if (s.teams.some((t) => t.task.kind === 'firefight' && t.task.comp === c.id && t.comp === c.id && arrived(t))) d.hotUntil -= BATTERY.cooled * DT;
  if (s.tick % 10 !== 0 || c.water > 0.3 || c.air < 0.35 || rnd(s, 'damage') >= BATTERY.relight) return;
  c.fire = BATTERY.spark; c.seat = { x: d.pose.x, y: d.pose.y }; c.because = report(s, 'bad', 'Damage control', `The battery of ${d.tail} has caught fire again, ${lowerName(c.id)}.`, { ref: { kind: 'drone', id: d.id }, because: c.because });
}

function magazines(s: SimState): void {
  if (s.damage.doom) return;
  for (const m of s.magazines) {
    const i = roomIndex[m.id === 'magFwd' ? 'MGF' : 'MGA']!, c = s.comps[i]!, name = COMPS[i]!.name, ref = { kind: 'magazine' as const, id: m.id };
    if (c.flooding && m.flooding < 1) {
      const by = Math.min(1 - m.flooding, DT / MAGAZINE.flood), left = 1 - m.flooding; m.flooding += by; for (const k of Object.keys(m.stores)) m.stores[k] = Math.max(0, m.stores[k]! * (1 - by / left));
      if (m.flooding > 0.9999) { m.flooding = 1; for (const k of Object.keys(m.stores)) m.stores[k] = 0; report(s, 'warn', 'Damage control', `${name} is flooded. The ammunition is gone, the danger too.`, { ref }); }
    }
    if (m.flooding >= 1) { if (c.flooding && c.water >= MAGAZINE.water * 0.95) c.flooding = false; m.danger = 0; continue; }
    if (m.danger === 0 && c.heat <= MAGAZINE.from && c.fire === 0) continue;
    m.danger = clamp01(m.danger + magazineHeats(c, DT) * (1 - m.flooding)); if (magazineEmpty(s, m.id)) { m.danger = Math.min(m.danger, 0.04); continue; }
    if (m.danger >= 1) { blow(s, i, m); return; }
  }
}
const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

/** Every few seconds while something burns: is a magazine really going to go? */
function look(s: SimState): void {
  const told = s.damage.told, fires = s.comps.filter((c) => c.fire > 0); if (s.damage.doom || (!fires.length && s.magazines.every((m) => m.danger === 0 && told[`warn:${m.id}`] === undefined))) return;
  const f = forecast(s);
  for (const m of s.magazines) {
    const key = `warn:${m.id}`, on = told[key] !== undefined, t = f[m.id], comp = magRoom(m.id), c = s.comps[roomIndex[comp]!]!, name = compDef(comp).name, ref = { kind: 'magazine' as const, id: m.id }; if (m.flooding > 0) { delete told[key]; continue; }
    if (on && t === null) { delete told[key]; report(s, 'good', 'Damage control', `${name} will hold as things stand.`, { ref }); continue; }
    if (t === null) continue; const from = s.comps[roomIndex[f.spreads.find((x) => x.comp === comp)?.from ?? comp]!]!, because = c.because ?? from.because ?? fires[0]?.because ?? null;
    if (!on) { if (t > MAGAZINE.within || (t > MAGAZINE.near && forecast(s, MAGAZINE.within + 90, { better: MAGAZINE.better })[m.id] === null)) continue; told[key] = s.time; for (const a of MAGAZINE.again) if (t <= a + 15) told[`${key}:${a}`] = s.time; report(s, 'bad', 'Damage control', `${name} goes up in about ${clock(t)} as things stand. Beat the fire or flood it.`, { ref, because }); continue; }
    for (const a of MAGAZINE.again) if (t <= a && tell(s, `${key}:${a}`, 150)) { report(s, 'bad', 'Damage control', `${clock(t)} until the ${name.toLowerCase()} goes.`.replace(/^./, (x) => x.toUpperCase()), { ref, because }); break; }
  }
}
/** One fire at a time, and not in the same step as the magazines: asking who could help means looking ahead several times. */
function calls(s: SimState): void {
  if (s.damage.doom) return; const told = s.damage.told; let f: Forecast | null = null;
  for (const c of s.comps) {
    const key = `second:${c.id}`, was = told[key]; if (c.fire <= 0 || (was !== undefined && s.time - was < CALL_AGAIN) || !s.teams.some((t) => t.task.kind === 'firefight' && t.task.comp === c.id)) continue;
    const x = secondTeam(s, c.id, (f ??= forecast(s)), was !== undefined); if (!x) continue; told[key] = s.time; report(s, 'warn', x.callsign, x.text, { ref: { kind: 'comp', id: c.id }, because: c.because }); return;
  }
}
const CALL_AGAIN = 60;

/** The end of the ship, and a few seconds to see it. */
function blow(s: SimState, i: number, m: SimState['magazines'][number]): void {
  if (s.damage.doom) return; const c = s.comps[i]!, d = COMPS[i]!, x = (d.x0 + d.x1) / 2, y = (d.y0 + d.y1) / 2, n = ++s.damage.hits;
  const why = c.because ?? (from[i]! >= 0 ? s.comps[from[i]!]!.because : null), id = report(s, 'bad', 'Damage control', `The ${d.name.toLowerCase()} has gone up.`, { ref: { kind: 'magazine', id: m.id }, because: why });
  emit(s, 'explosion', { kind: 'comp', id: d.id }, { x, y, z: -16, mag: 5 }); m.danger = 0; m.flooding = 0; for (const k of Object.keys(m.stores)) m.stores[k] = 0;
  s.ship.hull = Math.max(0, s.ship.hull - 0.85);
  for (const r of s.comps) { const q = compDef(r.id), far = hypot(Math.max(q.x0 - x, 0, x - q.x1), Math.max(q.y0 - y, 0, y - q.y1)); if (far > 24) continue; r.health = 0; r.worst = 0; r.fire = Math.max(r.fire, 0.8); r.smoke = 1; r.heat = 1; if (q.level === 2) r.breach = 0.04; r.because = id; for (const t of s.teams) if (t.comp === r.id) { const gone = t.members.filter((p, k) => p.state !== 'dead' && roll(s.seed, 'damage', n * 64 + k, t.id) < MAGAZINE.killed); for (const p of gone) kill(s, t, p, 'The explosion', id, true); if (gone.length) report(s, 'bad', t.callsign, `${gone.length} dead in ${lowerName(r.id)}: ${gone.map((p) => p.name).join(', ')}.`, { ref: { kind: 'team', id: t.id }, because: id }); } }
  doom(s, `The ${d.name.toLowerCase()} blew up`, id, MAGAZINE.end);
}
function doom(s: SimState, title: string, because: number | null, seconds: number): void { if (!s.damage.doom) s.damage.doom = { at: s.time + seconds, title, because }; }

/** Pumps, tanks, list and trim, and the point where she lets go. */
function water(s: SimState): void {
  const D = s.damage, b = D.ballast, S = s.ship, k = DT / LIST.ballastTime; D.pumps = pumpPower(s);
  for (const side of ['port', 'starboard'] as const) {
    // The tanks on this side keep her upright: filled while she leans the other way, eased off when she leans this way.
    const over = (S.list / DEG) * (side === 'starboard' ? 1 : -1);
    if (b.fill === side && over < -0.3) b[side] = Math.min(1, b[side] + k); else if (b[side] > 0 && (b.fill !== side || over > 0.3)) b[side] = Math.max(0, b[side] - k * 0.7 * D.pumps);
  }
  const q = waterMoment(s.comps, b), lean = leanFor(q.list) * DEG, ease = DT / LIST.settle; D.sunk = q.sunk;
  if (S.list === 0 && S.trim === 0 && q.list === 0 && q.trim === 0) return;
  const was = Math.abs(S.list) / DEG; S.list += (lean - S.list) * ease; S.trim += (q.trim * DEG - S.trim) * ease; if (q.list === 0 && Math.abs(S.list) < 1e-5) S.list = 0; if (q.trim === 0 && Math.abs(S.trim) < 1e-5) S.trim = 0;
  const now = Math.abs(S.list) / DEG, side = S.list > 0 ? 'starboard' : 'port', heavy = (): CompState | null => { let best: CompState | null = null, m = 0; for (const c of s.comps) { const d = compDef(c.id), v = c.water * (d.x1 - d.x0) * (d.y1 - d.y0) * ((d.y0 + d.y1) / 2) * (S.list > 0 ? 1 : -1); if (v > m) { m = v; best = c; } } return best; };
  for (const g of [3, 6, 10, 15]) if (was < g && now >= g && tell(s, `list:${g}`, 60)) report(s, g > 3 ? 'bad' : 'warn', 'Helm', `She lists ${g} degrees to ${side}. ${g === 3 ? 'Tows and landings feel it.' : g === 6 ? 'The lifts have stopped.' : g === 10 ? 'Fill the tanks on the other side.' : 'She will not come back from much more.'}`, { ref: { kind: 'ship', id: 0 }, because: heavy()?.because ?? null });
  if (!D.doom && now >= LIST.capsize) { const id = report(s, 'bad', 'Helm', `She is going over to ${side}.`, { ref: { kind: 'ship', id: 0 }, because: heavy()?.because ?? null }); doom(s, 'Capsized', id, 5); }
  if (!D.doom && q.sunk >= LIST.sink) { const id = report(s, 'bad', 'Damage control', 'Half the hull is under water. She is going down.', { ref: { kind: 'ship', id: 0 }, because: heavy()?.because ?? null }); doom(s, 'Sunk', id, 5); }
}

/** Once a second: close what is over, and call the sinking of a hull that is broken. */
function settle(s: SimState): void {
  for (const c of s.comps) {
    if (c.because !== null && c.fire === 0 && c.breach === 0 && c.heat < 0.25 && c.water < 0.02 && c.smoke < 0.05) { c.because = null; delete s.damage.told[`out:${c.id}`]; delete s.damage.told[`sent:${c.id}`]; delete s.damage.told[`second:${c.id}`]; }
    if (c.water < 0.1) delete s.damage.told[`wet:${c.id}`];
    if (c.water > 0.35 && c.breach > 0 && tell(s, `wet:${c.id}`)) report(s, 'bad', 'Damage control', `${compDef(c.id).name} is a third under water.`, { ref: { kind: 'comp', id: c.id }, because: c.because });
  }
  const chg = s.comps[roomIndex['CHG']!]!; if (chg.fire === 0 && chg.because === null && chg.heat > CHARGER_HEAT.warn && tell(s, 'chargers', 90)) report(s, 'warn', 'Engineering', 'The charger room is running hot. Fewer drones on fast charge, or it will burn.', { ref: { kind: 'comp', id: 'CHG' } });
  if (s.ship.hull <= 0 && !s.damage.doom) { const last = [...s.reports].reverse().find((r) => r.from === 'Damage control'); const id = report(s, 'bad', 'Damage control', 'Her back is broken.', { ref: { kind: 'ship', id: 0 }, because: last?.id ?? null }); doom(s, 'Broken up', id, 5); }
}
/** Machinery that stops or comes back, told once each way. */
const LOUD: Record<string, [string, string]> = {
  STG: ['The helm does not answer. She holds her course.', 'The helm answers again.'], CAT: ['The capacitor bank is dead. No more catapult shots after this charge.', 'The capacitor bank takes charge again.'], CHG: ['Charging has stopped, the charger room is out.', 'Charging works again.'],
  SEN: ['The sensor room is out. We see and reach much less.', 'Sensors are back.'], PMP: ['The pumps have stopped.', 'The pumps run again.'], LIF: ['Life support is out. Smoke will stay where it is.', 'Life support is back.'], OPS: ['The operations room is out. The bridge has lost its picture.', 'The bridge has its picture back.'], RCT: ['The reactor is dead.', 'The reactor runs again.'],
};
function systems(s: SimState): void {
  for (const id of Object.keys(LOUD)) { const c = s.comps[roomIndex[id]!]!, key = `down:${id}`, down = s.damage.told[key] !== undefined; if (!down && c.health < 0.12) { s.damage.told[key] = s.time; report(s, 'bad', id === 'STG' ? 'Helm' : 'Engineering', LOUD[id]![0], { ref: { kind: 'comp', id }, because: c.because }); } else if (down && c.health > 0.25) { delete s.damage.told[key]; report(s, 'good', id === 'STG' ? 'Helm' : 'Engineering', LOUD[id]![1], { ref: { kind: 'comp', id } }); } }
}

// ---------------------------------------------------------------- orders

/** Why this door cannot be moved now. */
export function doorRefusal(s: SimState, id: string, state: 'open' | 'shut' | 'sealed'): import('../../types.ts').Reason | null {
  const d = s.doors.find((x) => x.id === id), ref = { kind: 'door' as const, id }; if (!d) return reason('noDoor', 'There is no such door');
  if (!isRealDoor(id)) return reason('openDeck', 'That is open deck, there is no door to shut', [ref]);
  if (!['open', 'shut', 'sealed'].includes(state)) return reason('badDoor', 'A door is open, shut or sealed', [ref]);
  if (d.state === state) return reason('already', `The ${doorName(id)} is already ${state}`, [ref]);
  const b = BULKHEADS.find((x) => x.door === id); if (!b || state === 'open' || d.state !== 'open') return null;
  for (const a of s.drones) if (onBoard(a) && a.level === 1 && a.frame === 'ship' && Math.abs(a.pose.x - b.x) < 14) { const p = footprint(a); if (p.some((v) => v.x < b.x + 0.4) && p.some((v) => v.x > b.x - 0.4)) return reason('doorway', `${a.tail} stands in the doorway`, [{ kind: 'drone', id: a.id }, ref]); }
  const m = towThrough(s, id); if (m) { const a = s.drones.find((x) => x.id === m.drone); return reason('towing', `${a?.tail ?? 'An airframe'} is being towed through it`, [{ kind: 'drone', id: m.drone }, ref], { fix: { type: 'cancel', drone: m.drone } }); }
  return null;
}
export const doorName = (id: string): string => BULKHEADS.find((b) => b.door === id)?.name ?? `door between ${id.split('-').map(lowerName).join(' and ')}`;

export const damageOrders: Handlers = {
  door(s, o, src) {
    const r = doorRefusal(s, o.door, o.state); if (r) return no(r);
    const d = s.doors[DOORS.findIndex((x) => x.id === o.door)]!, def = DOORS.find((x) => x.id === o.door)!, cut = o.state === 'sealed' ? sealCheck(s, o.door) : null;
    d.state = o.state; d.cause = src; s.deck.rev++; emit(s, 'door', { kind: 'door', id: d.id }, { x: def.x, y: def.y, z: -8 * compDef(def.a).level, mag: o.state === 'sealed' ? 2 : 1 });
    if (o.state === 'sealed') report(s, cut ? 'bad' : 'warn', 'Damage control', `${cap(doorName(d.id))} sealed${cut ? `. ${count(cut.actual ?? 0)} ${cut.actual === 1 ? 'person is' : 'people are'} behind it` : ''}.`, { cause: src, ref: { kind: 'door', id: d.id } });
    return OK;
  },
  floodMag(s, o, src) {
    const m = s.magazines.find((x) => x.id === o.magazine); if (!m) return no(reason('noMagazine', 'There is no such magazine')); const id = m.id === 'magFwd' ? 'MGF' : 'MGA', c = s.comps[roomIndex[id]!]!, ref = [{ kind: 'magazine' as const, id: m.id }], name = compDef(id).name;
    if (m.flooding >= 1) return no(reason('flooded', `${name} is flooded already, that cannot be undone`, ref));
    if (o.on === c.flooding) return no(reason('already', o.on ? `${name} is being flooded, ${Math.ceil((1 - m.flooding) * MAGAZINE.flood)} seconds left` : `${name} is not being flooded`, ref));
    c.flooding = o.on; emit(s, 'flood', { kind: 'magazine', id: m.id }, { x: (compDef(id).x0 + compDef(id).x1) / 2, y: (compDef(id).y0 + compDef(id).y1) / 2, z: -16, mag: 2 });
    report(s, 'warn', 'Damage control', o.on ? `Flooding the ${name.toLowerCase()}. ${MAGAZINE.flood} seconds, then its ammunition is gone.` : `Valves shut on the ${name.toLowerCase()}. ${Math.round((1 - m.flooding) * 100)} percent of it is still dry.`, { cause: src, ref: ref[0]! }); return OK;
  },
  counterFlood(s, o, src) {
    const b = s.damage.ballast; if (o.side !== 'port' && o.side !== 'starboard' && o.side !== 'none') return no(reason('badSide', 'Port, starboard or none')); const p = o.side === 'none' ? null : counterFloodCheck(s, o.side); if (p) return no(p);
    if (b.fill === o.side) return no(reason('already', o.side === 'none' ? 'No tank is being filled' : `The ${o.side} tanks are filling already`)); b.fill = o.side;
    report(s, 'info', 'Damage control', o.side === 'none' ? 'Pumping the trim tanks out.' : `Filling the ${o.side} tanks until she is upright. They hold ${LIST.ballast} degrees.`, { cause: src, ref: { kind: 'ship', id: 0 } }); return OK;
  },
};
/** Why filling the tanks on this side makes no sense now, or null when it helps. */
export function counterFloodCheck(s: SimState, side: 'port' | 'starboard'): import('../../types.ts').Reason | null {
  const now = s.ship.list / DEG, sign = side === 'starboard' ? 1 : -1;
  if (s.damage.ballast[side] >= 1) return reason('full', `The ${side} tanks are full`, [{ kind: 'ship', id: 0 }]);
  if (Math.abs(now) < 0.5) return reason('upright', 'She is upright, there is nothing to correct', [{ kind: 'ship', id: 0 }], { actual: Math.round(Math.abs(now) * 10) / 10, limit: 0.5 });
  if (now * sign > 0.5) return reason('worse', `She already lists ${now * sign < 1.5 ? 'a little' : `${Math.round(now * sign)} degrees`} to ${side}. That would make it worse`, [{ kind: 'ship', id: 0 }], { actual: Math.round(now * sign * 10) / 10, limit: 0.5, fix: { type: 'counterFlood', side: side === 'port' ? 'starboard' : 'port' } });
  return null;
}
