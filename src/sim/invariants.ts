/**
 * Impossible states. Returns a sentence per problem, empty when the world makes sense.
 * Tests and bots call this every step. Add a check by adding a function to CHECKS.
 */
import { hypot } from './core/math.ts';
import { ACTORS } from './data/actors.ts';
import { ROUNDS } from './data/projectiles.ts';
import { convexOverlap, pointInPoly } from './core/geom.ts';
import { findDrone, hasSpot, onBoard, spotDef } from './core/state.ts';
import { TEAMS } from './data/crew.ts';
import { BULKHEADS, COMPS, HANGAR_DROP, LIFTS } from './data/layout.ts';
import { footprint, nearestFree } from './systems/deck/api.ts';
import { DECK_POLY, HANGAR_POLY, ISLAND_POLY, liftPoly, nearestEdge } from './systems/deck/grid.ts';
import { granted } from './systems/deck/obstacles.ts';
import type { BusId, Drone, LiftId, SimState } from './types.ts';

type Check = (s: SimState, bad: (text: string) => void) => void;
const EPS = 0.05;

/** Hangar and deck never touch, a moving platform belongs to both. */
const height = (d: Drone): number => d.pose.z;

const overlaps: Check = (s, bad) => {
  const xs = s.drones.filter((d) => onBoard(d) && d.frame === 'ship' && d.phase !== 'launch').map((d) => ({ d, p: footprint(d) }));
  for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) {
    const a = xs[i]!, b = xs[j]!, dx = a.d.pose.x - b.d.pose.x, dy = a.d.pose.y - b.d.pose.y;
    if (dx * dx + dy * dy > 330 || Math.abs(height(a.d) - height(b.d)) > 4) continue;
    if (convexOverlap(a.p, b.p, -EPS)) bad(`${a.d.tail} (${where(a.d)}) overlaps ${b.d.tail} (${where(b.d)})`);
  }
};
const where = (d: Drone): string => `${d.place.kind === 'spot' ? d.place.spot : d.place.kind} at ${d.pose.x.toFixed(1)}, ${d.pose.y.toFixed(1)}, ${d.pose.z.toFixed(1)}`;

const places: Check = (s, bad) => {
  const taken: Record<string, string> = {}, ids: Record<number, boolean> = {}, moves: Record<number, number> = {};
  for (const m of s.deck.moves) { if (moves[m.drone] !== undefined) bad(`Two moves for drone ${m.drone}`); moves[m.drone] = m.id; if (!findDrone(s, m.drone)) bad(`Move ${m.id} has no drone`); if (!hasSpot(m.to)) bad(`Move ${m.id} goes to nowhere, ${m.to}`); }
  for (const d of s.drones) {
    if (ids[d.id]) bad(`Two drones with id ${d.id}`); ids[d.id] = true;
    if (d.place.kind === 'spot') {
      const at = d.place.spot; if (!hasSpot(at)) { bad(`${d.tail} is on ${at}, which does not exist`); continue; }
      if (taken[at]) bad(`${d.tail} and ${taken[at]} are both on ${at}`); taken[at] = d.tail;
      const sp = spotDef(at), dx = d.pose.x - sp.x, dy = d.pose.y - sp.y;
      if (d.phase !== 'launch' && dx * dx + dy * dy > 1) bad(`${d.tail} should be on ${at} but stands ${Math.sqrt(dx * dx + dy * dy).toFixed(1)} m off`);
      if (sp.kind !== 'lift' && sp.level !== d.level) bad(`${d.tail} is on ${at} but on level ${d.level}`);
    }
    if (d.place.kind === 'tow') {
      const id = d.place.move, m = s.deck.moves.find((x) => x.id === id);
      if (!m || m.drone !== d.id) bad(`${d.tail} is under tow by move ${id}, which is not its own`); else if (m.phase === 'waiting') bad(`${d.tail} is under tow by a move that is still waiting`);
    }
    const m = s.deck.moves.find((x) => x.drone === d.id);
    if (m && !onBoard(d)) bad(`${d.tail} is ${d.place.kind} and still has a tow order`);
    if (m && m.phase === 'towing' && d.place.kind !== 'tow') bad(`${d.tail} is being towed but its place is ${d.place.kind}`);
    if (d.frame === 'world' && onBoard(d)) bad(`${d.tail} is aboard in the world frame`);
    if (d.place.kind === 'air' && d.frame === 'ship') bad(`${d.tail} is flying in the ship frame`);
    if (onBoard(d) && d.frame === 'ship' && d.place.kind !== 'tow' && !(d.place.kind === 'spot' && spotDef(d.place.spot).kind === 'lift') && Math.abs(d.pose.z - (d.level === 1 ? -HANGAR_DROP : 0)) > 0.01 && d.phase === 'none') bad(`${d.tail} floats at ${d.pose.z.toFixed(1)} m on level ${d.level}`);
  }
};

const bounds: Check = (s, bad) => {
  for (const d of s.drones) {
    if (!onBoard(d) || d.frame !== 'ship' || d.phase === 'launch') continue;
    const edge = d.level === 0 ? DECK_POLY : HANGAR_POLY, p = footprint(d);
    for (const v of p) if (!pointInPoly(v.x, v.y, edge) && nearestEdge(v.x, v.y, edge) > 0.3) { bad(`${d.tail} (${where(d)}) hangs outside the ${d.level === 0 ? 'deck' : 'hangar'}`); break; }
    if (d.level === 0 && convexOverlap(p, ISLAND_POLY, -EPS)) bad(`${d.tail} (${where(d)}) stands in the island`);
    // A platform that is away is a hole.
    for (const l of s.deck.lifts) {
      if (Math.abs(d.pose.z + HANGAR_DROP * l.pos) < 0.05) continue;
      if (convexOverlap(p, liftPoly(l.id), -EPS)) bad(`${d.tail} (${where(d)}) hangs over the open shaft of ${LIFTS[l.id].name}`);
    }
  }
  for (const b of s.deck.bots) for (const l of s.deck.lifts) if (l.pos !== b.level && Math.abs(b.pose.x - LIFTS[l.id].x) < LIFTS[l.id].l / 2 - 0.3 && Math.abs(b.pose.y - LIFTS[l.id].y) < LIFTS[l.id].w / 2 - 0.3) bad(`Tow robot ${b.id} is in the open shaft of ${LIFTS[l.id].name}`);
};

const bulkheads: Check = (s, bad) => {
  for (const b of BULKHEADS) {
    if (s.doors.find((d) => d.id === b.door)?.state === 'open') continue;
    for (const d of s.drones) if (onBoard(d) && d.level === 1 && d.frame === 'ship' && Math.abs(d.pose.x - b.x) < 12) { const p = footprint(d); if (p.some((v) => v.x < b.x - 0.1) && p.some((v) => v.x > b.x + 0.1)) bad(`${d.tail} (${where(d)}) stands in the shut ${b.name}`); }
  }
};

const claims: Check = (s, bad) => {
  const live = (id: number): boolean => s.deck.moves.some((m) => m.id === id && granted(m)), bots: Record<number, number> = {}, goals: Record<string, string> = {};
  for (const l of s.deck.lifts) { if (l.claim !== null && !live(l.claim)) bad(`${LIFTS[l.id].name} is claimed by a move that is not running`); if (l.pos < 0 || l.pos > 1) bad(`${LIFTS[l.id].name} is at ${l.pos}`); }
  const c = s.deck.strip.claim; if (c?.by === 'tow' && !live(c.id)) bad('The strip is claimed by a tow that is not running');
  for (const b of s.deck.bots) if (b.moveId !== null && s.deck.moves.find((m) => m.id === b.moveId)?.bot !== b.id) bad(`Tow robot ${b.id} works for move ${b.moveId}, which does not know it`);
  for (const m of s.deck.moves) {
    const d = findDrone(s, m.drone), t = d?.tail ?? '?';
    if (m.phase === 'waiting') { if (m.bot !== null || s.deck.lifts.some((l) => l.claim === m.id)) bad(`${t} is waiting and still holds things`); if (m.waited > 1.5 && !m.why) bad(`${t} waits without a reason`); continue; }
    if (goals[m.to]) bad(`${t} and ${goals[m.to]} are both on their way to ${m.to}`); goals[m.to] = t;
    if (m.bot !== null) { if (bots[m.bot]) bad(`Tow robot ${m.bot} has two jobs`); bots[m.bot] = m.id; }
    const lift = m.phase === 'liftWait' || m.phase === 'liftRide' ? (m.legs[0]!.to as LiftId) : null;
    if (lift && s.deck.lifts.find((l) => l.id === lift)?.claim !== m.id) bad(`${t} is on ${lift} without holding it`);
  }
};

/** Everybody in a ring waits for the next one. The deck breaks these by itself, so one that lasts is a bug. */
const rings: Check = (s, bad) => {
  for (const m of s.deck.moves) {
    if (m.phase !== 'waiting' || m.waited < 60) continue;
    let at = m, n = 0;
    while (n++ < 40) {
      const o = s.drones.find((d) => d.place.kind === 'spot' && d.place.spot === at.to), next = o ? s.deck.moves.find((x) => x.drone === o.id) : undefined;
      if (!next || next.phase !== 'waiting' || next.waited < 60) break; at = next;
      if (at === m) { const d = findDrone(s, m.drone); if (d && s.drones.some((x) => x.place.kind === 'spot' && x.id === d.id) && nearestFree(s, d)) bad(`${d.tail} waits in a ring that nobody breaks`); break; }
    }
  }
};

const power: Check = (s, bad) => {
  let sum = 0; for (const b of Object.keys(s.power.got) as BusId[]) { const v = s.power.got[b]; if (v < -1e-9) bad(`The ${b} bus gets ${v} notches`); sum += v; }
  if (sum > Math.max(0, s.power.available) + 1e-6) bad(`Buses get ${sum} of ${s.power.available} notches`);
  if (s.power.capacitor < 0 || s.power.capacitor > 1 + 1e-9) bad(`The capacitor is at ${s.power.capacitor}`);
};

const ranges: Check = (s, bad) => {
  for (const d of s.drones) for (const k of ['battery', 'hull', 'wear', 'fold'] as const) if (d[k] < -1e-9 || d[k] > 1 + 1e-9) bad(`${d.tail} has ${k} ${d[k]}`);
};

/** Other vessels, shots and the picture of them. */
const sky: Check = (s, bad) => {
  const ids: Record<number, string> = {}, labels: Record<string, boolean> = {}, once = (id: number, what: string): void => { if (ids[id]) bad(`${what} and ${ids[id]} share id ${id}`); ids[id] = what; };
  for (const d of s.drones) once(d.id, d.tail);
  for (const a of s.actors) {
    once(a.id, a.name); if (a.hull < 0 || a.hull > 1) bad(`${a.name} has hull ${a.hull}`); if (a.speed < 0 || a.speed > Math.max(ACTORS[a.kind].top, 85) + 0.01) bad(`${a.name} does ${a.speed.toFixed(1)} m/s`);
    if (!a.dead && hypot(a.pose.x - a.pose.px, a.pose.y - a.pose.py) > 26) bad(`${a.name} jumps`); if (!a.dead && ACTORS[a.kind].domain === 'air' && a.pose.z < 0) bad(`${a.name} flies under water`);
    for (const k of ['missile', 'salvo', 'torpedo', 'bursts', 'people']) if ((a.stores[k] ?? 0) < 0) bad(`${a.name} has ${a.stores[k]} ${k}`);
  }
  for (const p of s.projectiles) {
    const R = ROUNDS[p.round]; once(p.id, `a ${p.round}`); if (!R) { bad(`There is no round ${p.round}`); continue; }
    if (hypot(p.vx, p.vy, p.vz) > Math.max(R.start, R.speed) * 1.001 || p.age > p.life + 0.2) bad(`A ${R.name} breaks its limits`); if (p.targetKind === 'ship' && p.side === 'own') bad('We shoot at ourselves');
  }
  for (const c of s.contacts) {
    if (labels[c.label]) bad(`Two contacts are called ${c.label}`); labels[c.label] = true; if (!s.contactTruth[c.id]) bad(`${c.label} has nothing behind it, not even an echo`);
    if (c.confidence < 0 || c.confidence > 1 || !(c.err > 0)) bad(`${c.label} has confidence ${c.confidence}, error ${c.err}`); if (c.guess !== 'unknown' && !c.looks && !(c.guess === 'hostile' && c.domain === 'air')) bad(`${c.label} is ${c.guess} for no reason`); if (c.seenAt > s.time) bad(`${c.label} was seen in the future`);
  }
  if (Object.keys(s.contactTruth).length !== s.contacts.length) bad('Truth is kept for contacts that are gone');
  for (const d of s.drones) for (const k of Object.keys(d.stores)) if (d.stores[k]! < 0) bad(`${d.tail} has ${d.stores[k]} ${k}`);
};

/** Fire, water and people. Nobody appears or vanishes: the living, the wounded and the dead always add up. */
const crew: Check = (s, bad) => {
  for (const c of s.comps) for (const k of ['fire', 'smoke', 'water', 'heat', 'health', 'air', 'worst'] as const) if (!(c[k] >= 0 && c[k] <= 1)) bad(`${c.id} has ${k} ${c[k]}`);
  for (const c of s.comps) if (c.breach < 0) bad(`${c.id} has a hole of ${c.breach}`);
  for (const m of s.magazines) if (!(m.danger >= 0 && m.danger <= 1 && m.flooding >= 0 && m.flooding <= 1)) bad(`${m.id} is at ${m.danger}, flooded ${m.flooding}`);
  if (s.teams.length && s.teams.length !== TEAMS.length) bad(`There are ${s.teams.length} teams`);
  for (const t of s.teams) {
    const size = TEAMS.find((x) => x.id === t.id)?.size; if (t.members.length !== size) bad(`${t.callsign} has ${t.members.length} people, not ${size}`);
    const c = COMPS.find((x) => x.id === t.comp); if (!c) { bad(`${t.callsign} is nowhere, in ${t.comp}`); continue; }
    if (t.pose.x < c.x0 - 1 || t.pose.x > c.x1 + 1 || t.pose.y < c.y0 - 1 || t.pose.y > c.y1 + 1) bad(`${t.callsign} is in ${t.comp} but stands at ${t.pose.x.toFixed(1)}, ${t.pose.y.toFixed(1)}`);
    for (const m of t.members) { if ((m.state === 'hurt') !== (m.left !== null)) bad(`${m.name} is ${m.state} with ${m.left} seconds left`); if (m.state !== 'hurt' && m.care !== 'team') bad(`${m.name} is ${m.state} and still in care`); if (m.at && (m.state !== 'hurt' || m.care !== 'team')) bad(`${m.name} is ${m.state}, in care ${m.care}, and still lies in ${m.at}`); }
  }
};

/** NaN and Infinity do not survive a save. `undefined` vanishes. */
const finite: Check = (s, bad) => {
  let found = 0;
  const walk = (v: unknown, path: string): void => {
    if (found > 5) return;
    if (typeof v === 'number') { if (!Number.isFinite(v)) { found++; bad(`${path} is ${v}`); } return; }
    if (v === undefined) { found++; bad(`${path} is undefined`); return; }
    if (typeof v !== 'object' || v === null) { if (typeof v === 'function') { found++; bad(`${path} is a function`); } return; }
    if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) walk(v[i], `${path}[${i}]`); return; }
    for (const k of Object.keys(v)) walk((v as Record<string, unknown>)[k], `${path}.${k}`);
  };
  walk(s, 'state');
};

export const CHECKS: Record<string, Check> = { overlaps, places, bounds, bulkheads, claims, rings, power, ranges, sky, crew, finite };

export function checkInvariants(s: SimState, skip: string[] = []): string[] {
  const out: string[] = []; for (const k of Object.keys(CHECKS)) if (!skip.includes(k)) CHECKS[k]!(s, (t) => { if (out.length < 40) out.push(`${k}: ${t}`); }); return out;
}
