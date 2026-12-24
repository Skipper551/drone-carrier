import { AIR, FLIGHT } from '../../data/flight.ts';
import { AIRFRAMES } from '../../data/airframes.ts';
import { clamp, hypot } from '../../core/math.ts';
import { DT } from '../../core/state.ts';
import { WORK } from '../../data/missions.ts';
import type { Drone, Mission, OrderSource, SimState, Vec2 } from '../../types.ts';
import { contactById } from '../sensors/api.ts';
import { shipPoint, shipVelocity } from './geometry.ts';
import { flyTo, orbit, turnRadius } from './guidance.ts';
import { call } from './radio.ts';
import { emptyHanded, layBuoys } from './special.ts';
import { fight, hoverWork, settleTask, targetId } from './tasks.ts';

/** What a mission asks for right now: a place, how to hold there, and how fast it moves. */
interface Goal { at: Vec2; r: number; how: 'circle' | 'search' | 'hover'; over: Vec2; z: number; speed: number }
const STILL: Vec2 = { x: 0, y: 0 };

export function goalOf(s: SimState, d: Drone): Goal {
  const f = FLIGHT[d.type], m = d.mission, z = f.altitude, wide = turnRadius(d, f.cruise) * 1.15;
  const circle = (at: Vec2, r: number, over = STILL, speed = f.cruise): Goal => ({ at, r: Math.max(r, wide), how: 'circle', over, z, speed });
  if (!m) { const o = AIR.overhead; return circle(shipPoint(s, o.x, o.y), o.r, shipVelocity(s), Math.min(f.cruise, 90)); }
  switch (m.kind) {
    case 'scout': case 'listen': return m.r > wide * 1.5 ? { at: m, r: m.r, how: 'search', over: STILL, z, speed: f.cruise } : circle(m, m.r);
    case 'patrol': return circle(m, m.r);
    case 'relay': case 'jam': return circle(m, 300);
    case 'escort': case 'intercept': case 'attack': case 'rescue': case 'deliver': {
      // Without a link it hears no more news of the target and goes to where it last was.
      const c = d.link === 'lost' && d.waypoint ? null : contactById(s, targetId(d)!); if (!c) return circle(d.waypoint ?? { x: d.pose.x, y: d.pose.y }, 500);
      const v = { x: c.vx, y: c.vy }, far = hypot(c.x - d.pose.x, c.y - d.pose.y), up = c.domain === 'air' || c.domain === 'missile';
      if (d.phase === 'transit') { const t = clamp(far / f.cruise, 0, 40); return { ...circle({ x: c.x + v.x * t, y: c.y + v.y * t }, 500, v), z: up ? Math.max(120, c.z + 60) : z }; }
      if (AIRFRAMES[d.type].vertical && m.kind !== 'escort') return { at: { x: c.x, y: c.y }, r: 0, how: 'hover', over: v, z: WORK.rescue.z, speed: f.cruise };
      return { ...circle({ x: c.x, y: c.y }, m.kind === 'escort' ? WORK.shadow : WORK.shadowSlow, v), z: up ? Math.max(120, c.z + 60) : z };
    }
  }
}

/** Parallel legs across the search circle, nearest edge first, then back again. */
export function searchPoint(m: { x: number; y: number; r: number }, leg: number): Vec2 {
  const step = clamp(m.r * AIR.search.share, AIR.search.least, AIR.search.most), rows = Math.max(2, Math.ceil((2 * m.r) / step)), n = rows * 2, k = leg % (2 * n), i = k < n ? k : 2 * n - 1 - k;
  const row = Math.floor(i / 2), y = -m.r + ((row + 0.5) * 2 * m.r) / rows, half = Math.sqrt(Math.max(0, m.r * m.r - y * y)) * 0.92, right = (row % 2 === 0) === (i % 2 === 1);
  return { x: m.x + (right ? half : -half), y: m.y + y };
}

export function begin(s: SimState, d: Drone, m: Mission | null, src: OrderSource | null): void {
  d.mission = m; d.phase = m ? 'transit' : 'station'; d.phaseT = 0; d.leg = 0; d.cleared = false; d.approach = null; d.waiting = null; d.waypoint = null; if (src) d.cause = src.by === 'player' ? null : src;
  const i = s.deck.stack.indexOf(d.id); if (i >= 0) s.deck.stack.splice(i, 1);
}

export function stepTransit(s: SimState, d: Drone): void {
  if (settleTask(s, d) || fight(s, d)) return;
  const g = goalOf(s, d), first = g.how === 'search' && d.mission && 'r' in d.mission ? searchPoint(d.mission, 0) : g.at; d.waypoint = { x: first.x, y: first.y };
  const left = flyTo(d, first, g.speed, g.z), near = g.how === 'search' ? Math.max(250, turnRadius(d, d.speed) * 0.6) : Math.max(g.r * 1.3, 250);
  if (left < near) { d.phase = 'station'; d.phaseT = 0; d.leg = g.how === 'search' ? 1 : 0; const c = contactById(s, targetId(d) ?? 0); call(s, d, 'info', c ? `${d.tail} is with ${c.label}.` : `${d.tail} on station.`); }
}

export function stepStation(s: SimState, d: Drone): void {
  layBuoys(s, d); if (emptyHanded(s, d) && d.link !== 'lost') { sendHome(s, d, null, `${d.tail} has nothing left to shoot, coming home.`); return; }
  if (settleTask(s, d) || fight(s, d)) return;
  const f = FLIGHT[d.type], g = goalOf(s, d), slow = d.mission?.kind === 'intercept' || d.mission?.kind === 'attack' ? g.speed : Math.min(g.speed, 95);
  if (g.how === 'search' && d.mission && 'r' in d.mission) {
    const p = searchPoint(d.mission, d.leg); d.waypoint = { x: p.x, y: p.y };
    if (flyTo(d, p, f.cruise, g.z) < Math.max(200, turnRadius(d, d.speed) * 0.7)) d.leg++;
    return;
  }
  d.waypoint = { x: g.at.x, y: g.at.y };
  if (g.how === 'hover') {
    // Brake so as to stop over the spot, then keep pace with it.
    const dx = g.at.x - d.pose.x, dy = g.at.y - d.pose.y, far = hypot(dx, dy), v = Math.min(f.cruise, Math.sqrt(2 * 4 * far)); d.speed = v;
    d.pose.x += (far > 0.5 ? (dx / far) * Math.min(v, far / DT) : 0) * DT + g.over.x * DT; d.pose.y += (far > 0.5 ? (dy / far) * Math.min(v, far / DT) : 0) * DT + g.over.y * DT;
    d.pose.z += clamp((g.z - d.pose.z) * 0.4, -f.climb, f.climb) * DT; hoverWork(s, d); return;
  }
  // A target that runs is chased, not circled.
  if (hypot(g.at.x - d.pose.x, g.at.y - d.pose.y) > g.r * 2.5) { flyTo(d, g.at, g.speed, g.z); return; }
  orbit(d, g.at, g.r, slow, g.z, g.over);
}

export function sendHome(s: SimState, d: Drone, src: OrderSource | null, why: string | null): void {
  d.phase = 'return'; d.phaseT = 0; d.leg = 0; d.mission = null; d.waypoint = null; if (src) d.cause = src.by === 'player' ? null : src;
  // Coming home by itself, or with its work done: what the player ordered is over.
  if (src ? src.by !== 'player' : why) { d.manual = false; d.manualUntil = 0; }
  if (why) call(s, d, 'info', why);
}

export function stepReturn(s: SimState, d: Drone): void {
  const f = FLIGHT[d.type], m = AIR.marshal, c = shipPoint(s, m.x, m.y); d.waypoint = c;
  const left = flyTo(d, c, f.cruise, m.z + 60);
  // Asked in time, a clearance brings it straight in without a lap in the stack.
  if (d.leg === 0) { const near = left < f.cruise * AIR.askToLand; if (d.phaseT > 12 && near && !d.cleared) call(s, d, 'info', `${d.tail} is ${Math.round(AIR.askToLand)} seconds out, asking to land.`); if (near) d.leg = 1; }
  if (left < Math.max(m.catch, turnRadius(d, f.cruise))) {
    d.phase = 'marshal'; d.phaseT = 0; d.leg = 0; d.waiting ??= s.time; if (!s.deck.stack.includes(d.id)) s.deck.stack.push(d.id);
    call(s, d, 'info', `${d.tail} in the stack, number ${s.deck.stack.indexOf(d.id) + 1}, battery ${Math.round(d.battery * 100)} percent.`);
  }
}
