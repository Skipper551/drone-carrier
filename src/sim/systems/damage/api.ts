/** What other systems call when something hits, crashes or blows up. */
import { emit, report } from '../../core/log.ts';
import { clamp, clamp01, hypot } from '../../core/math.ts';
import { roll } from '../../core/rng.ts';
import { compAt, compDef, onBoard } from '../../core/state.ts';
import { BATTERY, HIT, STRIKES, type StrikeKind } from '../../data/damage.ts';
import { COMPS, type CompDef } from '../../data/layout.ts';
import type { CompState, Drone, SimState } from '../../types.ts';
import { fitIn, kill, wound } from '../crew/people.ts';
import { setPlace } from '../deck/api.ts';
import { moveOf } from '../deck/trip.ts';
import { dropMove } from '../deck/moves.ts';
import { forget } from '../flight/losses.ts';
import { breakGear } from './gear.ts';
import { hurtRoom, roomIndex } from './rooms.ts';

export type { StrikeKind } from '../../data/damage.ts';

export interface StrikeSpec {
  /** Ship frame, metres. Use worldToShip from core/math.ts for a point in the world. */
  x: number; y: number;
  /** 0 flight deck, 1 hangar deck, 2 below the waterline. Only level 2 lets water in. */
  level: 0 | 1 | 2;
  /** 1 is one large flying munition. A swarm seeker is `kind: 'seeker'` with energy 1. */
  energy: number; kind: StrikeKind;
  /** The report that led to this, so a loss can be explained. */
  because: number | null;
  /** Said instead of the usual line. */
  text?: string;
}

/** Compartment at this point, or the nearest one on that level. Nothing hits thin air. */
export function roomAt(level: 0 | 1 | 2, x: number, y: number): CompDef {
  const at = compAt(level, x, y); if (at) return at; let best = COMPS[0]!, far = Infinity;
  for (const c of COMPS) { if (c.level !== level) continue; const d = hypot(Math.max(c.x0 - x, 0, x - c.x1), Math.max(c.y0 - y, 0, y - c.y1)); if (d < far) { far = d; best = c; } }
  return best;
}
export const roomOf = (s: SimState, id: string): CompState => s.comps[roomIndex[id]!]!;
export const lowerName = (id: string): string => { const n = compDef(id).name; return n.charAt(0).toLowerCase() + n.slice(1); };

/**
 * The one way in for damage. Opens holes, starts fires, hurts people, breaks machinery, deck gear
 * and airframes near by, and reports it. Returns the id of that report: pass it on as `because`.
 */
export function strikeShip(s: SimState, h: StrikeSpec): number {
  const k = STRIKES[h.kind], e = clamp(h.energy, 0.05, 6), n = ++s.damage.hits, room = roomAt(h.level, h.x, h.y), x = clamp(h.x, room.x0 + 0.5, room.x1 - 0.5), y = clamp(h.y, room.y0 + 0.5, room.y1 - 0.5);
  const c = roomOf(s, room.id), hole = h.level === 2 ? k.hole * e : 0, luck = 0.85 + 0.3 * roll(s.seed, 'damage', n, 0);
  s.ship.hull = clamp01(s.ship.hull - k.hull * e); if (h.kind !== 'crash' && h.kind !== 'cookoff') s.stats[`struck:${h.kind}`] = (s.stats[`struck:${h.kind}`] ?? 0) + 1;
  emit(s, h.kind === 'cookoff' ? 'explosion' : 'shipHit', { kind: 'comp', id: room.id }, { x, y, z: -8 * h.level, mag: e });
  const fire = k.fire * Math.min(1.6, Math.sqrt(e)) * luck;
  const what = [fire > 0.03 ? 'Fire' : '', hole > 0 ? (hole > 0.01 ? 'a big hole below the waterline' : 'a hole below the waterline') : ''].filter(Boolean).join(' and ');
  const id = report(s, 'bad', 'Damage control', h.text ?? `${k.name}, ${lowerName(room.id)}.${what ? ` ${what.charAt(0).toUpperCase()}${what.slice(1)}.` : ''}`, { ref: { kind: 'comp', id: room.id }, because: h.because });
  burst(s, h, c, room, x, y, e, fire, hole, 1, id, n);
  if (k.pierce > 0 && h.level < 2) { const down = (h.level + 1) as 1 | 2, r2 = roomAt(down, x, y); burst(s, { ...h, level: down }, roomOf(s, r2.id), r2, x, y, e * k.pierce, fire * k.pierce, 0, k.pierce, id, n + 5000); }
  if (h.level === 0) {
    s.deck.hazards.push({ id: s.nextId++, kind: 'debris', level: 0, x, y, r: HIT.debrisR * Math.sqrt(e), until: s.time + HIT.debris, ref: { kind: 'comp', id: room.id } }); s.deck.rev++;
  }
  return id;
}

function burst(s: SimState, h: StrikeSpec, c: CompState, room: CompDef, x: number, y: number, e: number, fire: number, hole: number, share: number, id: number, n: number): void {
  const k = STRIKES[h.kind], radius = k.radius * Math.sqrt(e);
  if (c.fire < fire) { c.seat = { x, y }; if (c.fire === 0) emit(s, 'fire', { kind: 'comp', id: room.id }, { x, y, z: -8 * room.level, mag: fire }); }
  // A second hit feeds the same fire instead of starting over.
  c.fire = Math.min(1, Math.max(c.fire, fire) + Math.min(c.fire, fire) * 0.5); c.smoke = clamp01(c.smoke + k.smoke * Math.min(1.5, e) * share); c.heat = Math.max(c.heat, fire * 0.6);
  if (hole > 0) { c.breach = Math.min(0.06, c.breach + hole); emit(s, 'flood', { kind: 'comp', id: room.id }, { x, y, z: -8 * room.level, mag: hole * 100 }); }
  hurtRoom(c, k.health * e * share); if (c.because === null || c.fire <= fire) c.because = id;
  const hurt: string[] = [];
  s.teams.forEach((t) => {
    if (t.comp !== room.id || !fitIn(t)) return; const d = hypot(t.pose.x - x, t.pose.y - y), p = clamp01(k.wound * Math.min(1.6, e) * share * (1.15 - d / (radius * 1.8)));
    t.members.forEach((m, i) => { if (m.state !== 'fit' || roll(s.seed, 'damage', n * 64 + i, t.id) >= p) return; if (roll(s.seed, 'damage', n * 64 + i, t.id + 50) < HIT.killed) kill(s, t, m, 'The blast', id); else { wound(s, t, m, 'The blast', id, true); hurt.push(m.name); } });
  });
  if (hurt.length) report(s, 'warn', 'Damage control', hurt.length === 1 ? `${hurt[0]} is hurt, ${lowerName(room.id)}.` : `${hurt.length} hurt, ${lowerName(room.id)}: ${hurt.join(', ')}.`, { ref: { kind: 'comp', id: room.id }, because: id });
  if (room.level === 2) return;
  const lost = breakGear(s, room.level, x, y, radius, HIT.gear * Math.min(1.5, e) * share);
  for (const g of lost) report(s, 'bad', 'Deck', `${g.name} ${g.name === 'The wires' ? 'are' : 'is'} out of action.`, { ref: g.ref, because: id });
  for (const d of s.drones) if (onBoard(d) && d.frame === 'ship' && d.level === room.level && d.place.kind !== 'wreck') { const far = hypot(d.pose.x - x, d.pose.y - y); if (far < radius + 4) batter(s, d, HIT.airframe * Math.min(1.5, e) * share * (1 - far / (radius + 4)), id); }
}

/** Hurt an airframe aboard. One that is broken for good becomes a wreck where it stands. */
export function batter(s: SimState, d: Drone, by: number, because: number | null): void {
  if (!onBoard(d) || d.place.kind === 'wreck') return;
  // On a lift, on the hook or running down the strip a wreck would jam the machinery: it hangs together until it is parked.
  const parked = d.phase === 'none' && (d.place.kind === 'loose' || d.place.kind === 'strip' || (d.place.kind === 'spot' && d.place.spot !== 'L1' && d.place.spot !== 'L2')), left = d.hull - by;
  if (left > 0.02 || !parked) { d.hull = Math.max(0.05, left); return; }
  wreck(s, d, `${d.tail} is wrecked, ${lowerName(roomAt(d.level, d.pose.x, d.pose.y).id)}.`, because);
}
export function wreck(s: SimState, d: Drone, text: string, because: number | null): void {
  const m = moveOf(s, d.id); if (m) dropMove(s, m);
  forget(s, d); d.job = null; if (d.battery > BATTERY.least) d.hotUntil = s.time + BATTERY.hot; d.charge = 0; d.chargeRate = 0; d.cookoff = null; d.armed = false; setPlace(s, d, { kind: 'wreck', clear: 0 }); d.hull = 0; d.battery = 0;
  d.history.push({ t: s.time, text }); if (d.history.length > 40) d.history.shift();
  emit(s, 'crash', { kind: 'drone', id: d.id }, { x: d.pose.x, y: d.pose.y, z: d.pose.z }); report(s, 'bad', 'Deck', text, { ref: { kind: 'drone', id: d.id }, because });
}
