/** What happens next if nobody changes anything. Runs the real room model ahead, so the warning is the truth. Pure. */
import { reason } from '../../core/log.ts';
import { clamp01, hypot } from '../../core/math.ts';
import { compDef, onBoard, systemHealth } from '../../core/state.ts';
import { CHARGER_HEAT, FIRE, HEAT, LIST, MACHINES, WATER } from '../../data/damage.ts';
import { COMPS } from '../../data/layout.ts';
import type { Drone, Reason, SimState } from '../../types.ts';
import { arrived, clock, peopleIn, pumpHands, vigour } from '../crew/api.ts';
import { WORKING } from '../../data/crew.ts';
import { advanceRooms, doorCode, leanFor, magazineHeats, roomIndex, ROOMS, SIZE, waterMoment, type Conditions, type Room } from './rooms.ts';

export const seatReach = (fire: number): number => FIRE.reach + FIRE.spread * fire;
/** Is this airframe close enough to the seat of the fire in its room to suffer? */
export function inFire(s: SimState, d: Drone, i: number): boolean { const c = s.comps[i]!; return c.fire > 0 && hypot(d.pose.x - c.seat.x, d.pose.y - c.seat.y) < seatReach(c.fire); }
export function roomOfDrone(d: Drone): number { for (let i = 0; i < ROOMS; i++) { const c = COMPS[i]!; if (c.level === d.level && d.pose.x >= c.x0 && d.pose.x < c.x1 && d.pose.y >= c.y0 && d.pose.y < c.y1) return i; } return -1; }
/** Share of full pumping power: life support notches, the pump room itself, and people. */
export function pumpPower(s: SimState): number { return Math.min(1.3, s.power.got.life / WATER.pumpNotches) * systemHealth(s, 'pumps') * (WATER.unmanned + (1 - WATER.unmanned) * pumpHands(s)); }
export const ventShare = (s: SimState): number => { const n = s.power.got.life; return clamp01(n >= 2 ? 1 : n * 0.25) * systemHealth(s, 'life'); };

const zero = (): number[] => new Array<number>(ROOMS).fill(0);
const buf: Conditions = { doors: [], hose: zero(), cool: zero(), spray: zero(), fuel: zero(), warm: zero(), people: zero(), pump: 0, vent: 1, list: 0 };
/** Everything the rooms need to know about the rest of the ship. The arrays are reused by the next call. */
export function conditions(s: SimState): Conditions {
  const c = buf; for (const a of [c.hose, c.cool, c.spray, c.fuel, c.warm, c.people]) a.fill(0);
  c.doors = doorCode(s); c.pump = WATER.pump * pumpPower(s); c.vent = ventShare(s); c.list = s.ship.list * 57.29577951308232;
  // Hoses: the best teams first, no more than fit into the room.
  for (let i = 0; i < ROOMS; i++) {
    const id = COMPS[i]!.id, r = s.comps[i]!; if (r.fire === 0 && r.heat < 0.2) continue;
    const at: number[] = []; for (const t of s.teams) if (t.task.kind === 'firefight' && t.task.comp === id && t.comp === id && arrived(t)) { const v = vigour(t, 'firefight'); if (v > 0) at.push(v); }
    if (!at.length) continue; at.sort((a, b) => b - a); const n = Math.min(at.length, SIZE[i]! > 2 ? FIRE.roomBig : FIRE.room);
    for (let j = 0; j < n; j++) { const v = at[j]!; c.hose[i]! += v * WORKING.hose; c.cool[i]! += v * HEAT.hose; if (r.fire > 0) c.spray[i]! += v * WATER.hose; }
  }
  let fast = 0;
  for (const d of s.drones) {
    if (d.charge === 2 && d.chargeRate > 0) fast++;
    if (!onBoard(d) || (!d.armed && d.charge === 0 && d.hotUntil <= s.time)) continue; const i = roomOfDrone(d); if (i < 0 || !inFire(s, d, i)) continue;
    c.fuel[i]! += (d.armed ? FIRE.live : 0) + (d.charge > 0 || d.hotUntil > s.time ? FIRE.battery : 0);
  }
  if (fast >= CHARGER_HEAT.from) { const i = roomIndex['CHG']!; if (s.comps[i]!.health > 0.05) c.warm[i]! += (fast - CHARGER_HEAT.from + 1) * CHARGER_HEAT.rate; }
  if (s.doors.some((d) => d.state === 'sealed')) for (let i = 0; i < ROOMS; i++) {
    const id = COMPS[i]!.id, near = s.doors.filter((d) => d.id.split('-').includes(id)); if (!near.length || near.some((d) => d.state !== 'sealed')) continue;
    c.people[i] = peopleIn(s, id); if (MACHINES.rooms.includes(id) && s.comps[i]!.heat < MACHINES.top && s.comps[i]!.health > 0.05) c.warm[i]! += MACHINES.rate;
  }
  return c;
}

export interface Forecast {
  /** New fires: where, from which compartment, in how many seconds. */
  spreads: { comp: string; from: string | null; t: number }[];
  /** Fires that go out by themselves or under the hoses, machinery lost for good, rooms that fill up. */
  out: { comp: string; t: number }[]; lost: { comp: string; t: number }[]; full: { comp: string; t: number }[];
  /** Seconds until a magazine goes up, null when it does not within the time looked at. */
  magFwd: number | null; magAft: number | null;
  capsize: number | null; sink: number | null;
  /** List and trim in degrees at the end of it. */
  list: number;
}
export interface WhatIf {
  doors?: Record<string, 'open' | 'shut' | 'sealed'>;
  /** Hoses in this room as if this many full teams were at work. */
  teams?: Record<string, number>;
}

const was = new Uint8Array(ROOMS), h = new Uint8Array(ROOMS), w = new Uint8Array(ROOMS);
/** Runs the same room model ahead, two seconds at a time. Costs a few milliseconds in a bad fire: ask once a second, not every frame. */
export function forecast(s: SimState, seconds = 480, what: WhatIf = {}): Forecast {
  const r: Room[] = s.comps.map((c) => ({ fire: c.fire, smoke: c.smoke, water: c.water, heat: c.heat, breach: c.breach, health: c.health, worst: c.worst, air: c.air, flooding: c.flooding })), k = conditions(s);
  if (what.doors) s.doors.forEach((d, i) => { const w = what.doors![d.id]; if (w) k.doors[i] = w === 'open' ? 0 : w === 'shut' ? 1 : 2; });
  if (what.teams) for (const id of Object.keys(what.teams)) { const i = roomIndex[id]!, n = Math.min(what.teams[id]!, SIZE[i]! > 2 ? FIRE.roomBig : FIRE.room); k.hose[i] = n * WORKING.hose; k.cool[i] = n * HEAT.hose; }
  const f: Forecast = { spreads: [], out: [], lost: [], full: [], magFwd: null, magAft: null, capsize: null, sink: null, list: 0 }, from: number[] = zero(), dt = 2, m = { magFwd: s.magazines[0]!.danger, magAft: s.magazines[1]!.danger };
  const quiet = !r.some((x) => x.fire || x.water || x.breach || x.heat > 0.2); if (quiet) return f;
  for (let t = dt; t <= seconds; t += dt) {
    for (let i = 0; i < ROOMS; i++) { const x = r[i]!; was[i] = x.fire > 0 ? 1 : 0; h[i] = x.health > 0 ? 1 : 0; w[i] = x.water > 0.9 ? 1 : 0; } advanceRooms(r, k, dt, from);
    let busy = false;
    r.forEach((x, i) => {
      const id = COMPS[i]!.id; if (x.fire > 0 || x.breach > 0 || x.heat > 0.3 || x.water > 0) busy = true;
      if (x.fire > 0 && !was[i]) f.spreads.push({ comp: id, from: from[i]! >= 0 ? COMPS[from[i]!]!.id : null, t }); if (!x.fire && was[i]) f.out.push({ comp: id, t }); if (h[i] && x.health <= 0) f.lost.push({ comp: id, t }); if (!w[i] && x.water > 0.9) f.full.push({ comp: id, t });
    });
    s.magazines.forEach((g) => { if (g.flooding > 0 || f[g.id] !== null || magazineEmpty(s, g.id)) return; const i = roomIndex[g.id === 'magFwd' ? 'MGF' : 'MGA']!; m[g.id] = Math.max(0, m[g.id] + magazineHeats(r[i]!, dt)); if (m[g.id] >= 1) f[g.id] = t; });
    const q = waterMoment(r, s.damage.ballast); f.list = leanFor(q.list); if (f.capsize === null && Math.abs(f.list) >= LIST.capsize) f.capsize = t; if (f.sink === null && q.sunk >= LIST.sink) f.sink = t; k.list = f.list;
    if (f.magAft !== null || f.magFwd !== null || f.capsize !== null || f.sink !== null || !busy) break;
  }
  return f;
}
/** Nothing left in it that could go off. An empty list means it has not been counted, not that it is empty. */
export function magazineEmpty(s: SimState, id: 'magFwd' | 'magAft'): boolean { const st = s.magazines.find((m) => m.id === id)!.stores, keys = Object.keys(st); if (!keys.length) return false; let n = 0; for (const k of keys) n += st[k]!; return n <= 0; }

// ---------------------------------------------------------------- for the interface

export interface Trouble {
  comp: string; kind: 'fire' | 'flood' | 'hot' | 'smoke';
  fire: number; smoke: number; water: number; heat: number; air: number; health: number;
  /** Teams at work there, and on their way. */
  working: number[]; coming: number[];
  /** Fire: where it goes next as things stand. */
  next: { comp: string; t: number } | null;
  /** Seconds until this fire is out, the machinery is lost, or the room is full, as things stand. */
  outIn: number | null; lostIn: number | null; fullIn: number | null;
  /** One line that says what matters. */
  text: string;
}
/** Everything that is burning, hot, smoky or wet, worst first. One forecast for all of it. */
export function troubles(s: SimState, f: Forecast = forecast(s)): Trouble[] {
  const out: Trouble[] = [];
  for (const c of s.comps) {
    const kind = c.fire > 0 ? 'fire' : c.breach > 0 || c.water > 0.05 ? 'flood' : c.heat > HEAT.safe ? 'hot' : c.smoke > 0.15 ? 'smoke' : null; if (!kind) continue;
    const at = s.teams.filter((t) => 'comp' in t.task && t.task.comp === c.id && ['firefight', 'patch', 'fix'].includes(t.task.kind)), sp = f.spreads.find((x) => x.from === c.id && x.comp !== c.id), outIn = f.out.find((x) => x.comp === c.id)?.t ?? null, lostIn = f.lost.find((x) => x.comp === c.id)?.t ?? null, fullIn = f.full.find((x) => x.comp === c.id)?.t ?? null, next = sp ? { comp: sp.comp, t: sp.t } : null;
    const name = (id: string): string => { const n = compDef(id).name; return n.charAt(0).toLowerCase() + n.slice(1); };
    const catches = f.spreads.find((x) => x.comp === c.id), first = Math.min(outIn ?? Infinity, next?.t ?? Infinity, c.health > 0 ? lostIn ?? Infinity : Infinity), burnt = s.damage.told[`out:${c.id}`] !== undefined;
    const text = kind === 'fire' ? (first === Infinity ? 'Held where it is' : first === outIn ? `Out in about ${clock(outIn)}` : first === next?.t ? `Spreads to ${name(next.comp)} in about ${clock(next.t)}` : `The machinery is lost in about ${clock(lostIn!)}`)
      : kind === 'flood' ? (fullIn !== null ? `Full in about ${clock(fullIn)}` : c.breach > 0 ? (c.water > 0.6 ? 'Filling to the waterline, the hole is open' : 'The pumps hold it, the hole is open') : 'The pumps are clearing it')
        : kind === 'hot' ? (catches ? `${burnt ? 'Out, but it catches again' : 'Heating up, it catches fire'} in about ${clock(catches.t)}` : burnt ? 'Out, and cooling down' : 'Hot from next door, but holding') : 'Smoke';
    out.push({ comp: c.id, kind, fire: c.fire, smoke: c.smoke, water: c.water, heat: c.heat, air: c.air, health: c.health, working: at.filter((t) => t.comp === c.id && arrived(t)).map((t) => t.id), coming: at.filter((t) => t.comp !== c.id || !arrived(t)).map((t) => t.id), next, outIn, lostIn, fullIn, text });
  }
  const rank = (t: Trouble): number => (t.kind === 'fire' ? 3 + t.fire : t.kind === 'flood' ? 2 + t.water : t.kind === 'hot' ? 1 + t.heat : t.smoke);
  return out.sort((a, b) => rank(b) - rank(a));
}
/** How long until this magazine goes up as things stand. Null while it is safe. */
export function magazineWarning(s: SimState, id: 'magFwd' | 'magAft', f: Forecast = forecast(s)): { seconds: number | null; danger: number; reason: Reason } | null {
  const m = s.magazines.find((x) => x.id === id)!, comp = id === 'magFwd' ? 'MGF' : 'MGA', t = f[id]; if (m.flooding >= 1 || (m.danger < 0.01 && t === null)) return null;
  const name = compDef(comp).name.toLowerCase();
  return { seconds: t, danger: m.danger, reason: reason('magazine', t !== null ? `The ${name} goes up in about ${clock(t)} as things stand` : `The ${name} is warm but holding`, [{ kind: 'magazine', id }, { kind: 'comp', id: comp }], { actual: Math.round(m.danger * 100), limit: 100, fix: { type: 'floodMag', magazine: id, on: true } }) };
}
/** What the ship loses with this compartment, in a sentence. */
export const LOSS: Record<string, string> = {
  FD1: 'The strip and the wires', FD2: 'The way between the strip and the catapults', FD3: 'Both catapults', HG1: 'The heavy bays and half the plugs below', HG2: 'Lift 2 and the workshop bays', HG3: 'Lift 1 and the forward bays',
  WKS: 'Airframe repairs run at 40 percent', SEN: 'Radar and most of the data link range', CAT: 'The catapults and the railgun stop charging', STG: 'The ship cannot turn', ENP: 'Half the engines, a quarter of the speed', ENS: 'Half the engines, a quarter of the speed', RCT: 'All power',
  PMP: 'The pumps', CHG: 'All charging', MGA: 'Ammunition for both swarm racks and the port gun', LIF: 'Fresh air: smoke stays, people tire faster', SCK: 'Nobody can be healed', OPS: 'The picture on the bridge and the standing rules', QTR: 'Teams cannot rest', MGF: 'Ammunition for the interceptors, the starboard gun, the railgun and the decoys', STR: 'Spare parts: repairs take much longer',
};
