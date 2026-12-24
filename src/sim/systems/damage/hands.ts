/** The crew inside a forecast: who will hold a hose where and when, how fast they tire and get hurt, and who goes next. Changes nothing. */
import { clamp01 } from '../../core/math.ts';
import { compDef } from '../../core/state.ts';
import { AHEAD, SKILL, TIRED, WORKING } from '../../data/crew.ts';
import { FIRE, HEAT, WATER } from '../../data/damage.ts';
import { COMPS, DOORS } from '../../data/layout.ts';
import type { SimState, Team, TeamKind } from '../../types.ts';
import { arrived, closeTo, coolTo, harmRate, paceOf } from '../crew/api.ts';
import { deadly, needsCooling, pick } from '../crew/auto.ts';
import { fitIn } from '../crew/people.ts';
import { doorsOf, findWay, isRealDoor } from '../crew/route.ts';
import { roomIndex, ROOMS, SIZE, type Conditions, type Room } from './rooms.ts';

interface Hand { id: number; kind: TeamKind; at: number; from: number; fit: number; size: number; tired: number; power: number; told: boolean }
export interface Hands { list: Hand[]; auto: boolean; again: Float64Array; better: number; shut: Uint8Array; stale: number }

const handOf = (t: Team, at: number, from: number): Hand => ({ id: t.id, kind: t.kind, at, from, fit: fitIn(t), size: t.members.length, tired: t.fatigue, power: SKILL.firefight[t.kind] * t.lead.skill, told: t.taskSource.by === 'player' });
/** Seconds until this team stands in that room, or null when it cannot get there. */
export function wayTo(s: SimState, t: Team, comp: string): number | null { if (t.comp === comp && arrived(t)) return 0; return findWay(s, t.comp, t.pose, comp, { pace: paceOf(s, t, true) })?.inside ?? null; }

/** Everybody on a hose or on the way to one, plus those the player thinks of sending. `better`: they work this much better than expected. */
export function handsNow(s: SimState, send: { team: number; comp: string }[] = [], better = 1): Hands {
  const list: Hand[] = [];
  for (const t of s.teams) {
    if (!fitIn(t)) continue; const o = send.find((x) => x.team === t.id), comp = o ? o.comp : t.task.kind === 'firefight' ? t.task.comp : null; if (!comp) continue;
    const sec = wayTo(s, t, comp); if (sec === null) continue; const h = handOf(t, roomIndex[comp]!, sec + (t.pulling ? AHEAD.pull * 0.6 : 0)); if (o) h.told = true; list.push(h);
  }
  return { list, auto: s.crewAuto, again: new Float64Array(ROOMS), better, shut: new Uint8Array(ROOMS), stale: s.power.got.life < 2 ? TIRED.stale : 1 };
}

/** Puts the hoses of this moment into the conditions, and moves the people on by `dt`. */
export function workHands(s: SimState, H: Hands, r: Room[], c: Conditions, t: number, dt: number): void {
  c.hose.fill(0); c.cool.fill(0); c.spray.fill(0);
  for (const h of H.list) {
    if (h.at < 0) { h.tired = clamp01(h.tired + TIRED.standby * dt); continue; }
    const i = h.at, x = r[i]!, id = COMPS[i]!.id;
    if (x.fire === 0 && x.heat <= coolTo(id) && t >= h.from) { h.at = -1; h.told = false; continue; }
    if (!h.told && deadly(x) && t >= h.from) { h.at = -1; continue; }
    if (t < h.from) continue;
    if (H.auto && !H.shut[i]) { H.shut[i] = 1; for (const d of doorsOf(id)) { const k = DOORS.findIndex((y) => y.id === d.id); if (c.doors[k] === 0 && isRealDoor(d.id) && d.id !== 'HG1-HG2' && d.id !== 'HG2-HG3' && s.doors[k]!.cause?.by !== 'player') c.doors[k] = 1; } }
    // The best ones work, no more than fit into the room.
    let ahead = 0; for (const o of H.list) if (o !== h && o.at === i && t >= o.from && (o.power * o.fit / o.size > h.power * h.fit / h.size || (o.power * o.fit / o.size === h.power * h.fit / h.size && o.id < h.id))) ahead++;
    const hurt = harmRate(x, h.kind, 1).all * h.fit, fresh = 1 - (1 - TIRED.worst) * clamp01((h.tired - TIRED.from) / (1 - TIRED.from)), v = (h.fit / h.size) * fresh * h.power * H.better * Math.max(0.2, 1 - hurt * AHEAD.pull);
    if (ahead < (SIZE[i]! > 2 ? FIRE.roomBig : FIRE.room)) { c.hose[i]! += v * WORKING.hose; c.cool[i]! += v * HEAT.hose; if (x.fire > 0) c.spray[i]! += v * WATER.hose; }
    h.fit = Math.max(0.5, h.fit - hurt * dt / Math.max(1, H.better)); h.tired = clamp01(h.tired + TIRED.firefight * H.stale * dt);
  }
  if (!H.auto) return;
  // What the crew does by itself: one team to each fire nobody is on.
  for (let i = 0; i < ROOMS; i++) {
    const x = r[i]!; if (!(x.fire > 0 || needsCooling(COMPS[i]!.id, x.heat)) || t < H.again[i]! || H.list.some((h) => h.at === i)) continue; H.again[i] = t + AHEAD.again; if (deadly(x)) continue;
    const p = pick(s, COMPS[i]!.id, 'firefight', 0.6, H.list.filter((h) => h.at >= 0).map((h) => h.id)); if (!p) continue;
    const known = H.list.find((h) => h.id === p.t.id); if (known) { known.at = i; known.from = t + p.seconds + 2; } else H.list.push(handOf(p.t, i, t + p.seconds + 2));
  }
}
/** Is a point in this room near the seat of its fire? Shared by the forecasts of the wounded. */
export const reach = (s: SimState, comp: string, x: number, y: number): number => (compDef(comp).level === 2 ? 1 : closeTo(s, comp, x, y));
