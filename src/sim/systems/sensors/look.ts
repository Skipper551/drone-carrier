import { airborne } from '../../core/state.ts';
import { clamp, clamp01, hypot, lerp } from '../../core/math.ts';
import { roll } from '../../core/rng.ts';
import { DRONE_SENSORS, JAM, SENSORS, SOURCES, TELL, type SourceId } from '../../data/sensors.ts';
import type { Ref, SimState } from '../../types.ts';
import { crewSensors } from '../crew/api.ts';
import { jamStrength, radarRange, sightRange } from './api.ts';
import { daylight } from '../ship/api.ts';

/** Something that might be seen. */
export interface Target { id: number; x: number; y: number; z: number; domain: 'air' | 'surface' | 'sub' | 'missile'; radar: number; visual: number; lit: boolean; noise: number }

/** What the best look at a target gives. */
export interface Look { rate: number; cap: number; err: number; by: Ref; src: SourceId }

interface Eye { x: number; y: number; z: number; radar: number; camera: number; weak: boolean; ref: Ref }
/** Everything that is the same for all targets this step. Rebuilt every step, never stored. */
export interface Scan {
  radar: number; eyes: number; eyesLit: number; ops: number;
  own: number; jammers: { x: number; y: number; d: number; j: number }[]; jamTotal: number;
  drones: Eye[]; hull: number;
}

export function makeScan(s: SimState): Scan {
  const S = s.ship, jammers: Scan['jammers'] = [];
  let own = s.sensors.jam ? JAM.own : 0, chaff = 0, total = 0;
  for (const c of s.clouds) {
    const d = hypot(c.x - S.x, c.y - S.y);
    if (c.side === 'own' && c.kind !== 'smoke') chaff = Math.min(JAM.decoyMax, chaff + JAM.decoy);
    else if (c.side === 'hostile' && c.kind === 'jam' && d < c.r + 4000) jammers.push({ x: c.x - S.x, y: c.y - S.y, d, j: 0.5 });
  }
  own += chaff;
  for (const a of s.actors) if (a.kind === 'jamDrone' && a.side === 'hostile' && !a.dead) {
    const x = a.pose.x - S.x, y = a.pose.y - S.y, d = hypot(x, y), j = jamStrength(d); if (j > 0) jammers.push({ x, y, d, j });
  }
  for (const j of jammers) total += j.j;
  const drones: Eye[] = [], night = daylight(s.env.hour);
  const cam = lerp(1, SENSORS.camRain, s.env.rain) * lerp(1, SENSORS.camFog, s.env.fog) * lerp(SENSORS.camNight, 1, night), rain = 1 - SENSORS.rainRadar * s.env.rain;
  for (const d of s.drones) {
    // Out of link it may see everything and tell us nothing.
    if (!airborne(d) || d.link === 'lost') continue;
    const row = DRONE_SENSORS[d.type], fit = row.loadouts?.[d.loadout] ?? row;
    drones.push({ x: d.pose.x, y: d.pose.y, z: d.pose.z, radar: fit.radar * rain, camera: fit.camera * cam, weak: d.link === 'weak', ref: { kind: 'drone', id: d.id } });
  }
  return { radar: radarRange(s), eyes: sightRange(s), eyesLit: sightRange(s, true), ops: crewSensors(s), own, jammers, jamTotal: Math.min(1, own + total), drones, hull: SENSORS.hull * clamp01((SENSORS.hullFast - S.speed) / 5) };
}

/** Jamming on the line from the ship to a place: worst looking towards the jammer. */
export function jamTowards(k: Scan, dx: number, dy: number, d: number): number {
  let j = k.own;
  for (const m of k.jammers) {
    const dot = (dx * m.x + dy * m.y) / Math.max(1, d * m.d), w = clamp01((dot - JAM.sector) / (1 - JAM.sector));
    j += m.j * (JAM.allRound + (1 - JAM.allRound) * w);
  }
  return Math.min(1, j);
}

const SHIP: Ref = { kind: 'ship', id: 0 };

/**
 * The best look anybody on our side has at a target now, or null. `held` = already tracked, which
 * reaches a little further than finding it. The error comes from the most exact source, the
 * confidence and the credit from the most telling one: radar says where, cameras say what.
 */
export function lookAt(s: SimState, k: Scan, t: Target, held: boolean): Look | null {
  const S = s.ship, dx = t.x - S.x, dy = t.y - S.y, flat = hypot(dx, dy), d = hypot(flat, t.z);
  const luck = (held ? SENSORS.hold : 1) * (1 + SENSORS.fuzz * (2 * roll(s.seed, 'combat', t.id, 900 + Math.floor(s.time / 20)) - 1));
  let rate = 0, cap = 0, err = 1e9, by: Ref = SHIP, src: SourceId = 'radar', seen = false;
  const take = (id: SourceId, r: number, reach: number, who: Ref, errMul: number, rateMul: number): void => {
    const x = r / reach, q = 0.2 + 0.8 * clamp01(1 - x), S0 = SOURCES[id], optical = id === 'eyes' || id === 'camera';
    const top = optical ? TELL.dot + (S0.cap - TELL.dot) * clamp01((TELL.from - x) / (TELL.from - TELL.full)) : S0.cap;
    seen = true; rate = Math.max(rate, S0.rate * q * rateMul); err = Math.min(err, (S0.err + S0.errPer * r) * errMul);
    if (top > cap) { cap = top; by = who; src = id; }
  };

  if (t.radar > 0 && t.domain !== 'sub') {
    // Small things drown in the waves, and so do low ones.
    let size = t.radar;
    if (t.domain === 'surface' || t.z < SENSORS.low) size *= Math.max(SENSORS.clutterFloor, 1 - SENSORS.clutter * s.env.seaState * (1 - Math.min(1, t.radar)) * (t.domain === 'surface' ? 1 : 0.5));
    if (t.domain !== 'surface' && t.z < SENSORS.low) size *= SENSORS.lowRadar;
    if (k.radar > 0 && d < k.radar * size * luck) {
      const jam = k.own > 0 || k.jammers.length ? jamTowards(k, dx, dy, flat) : 0;
      const reach = k.radar * size * luck * (1 - JAM.range * jam);
      if (d < reach && !(jam > 0 && roll(s.seed, 'combat', t.id, 100000 + s.tick) < JAM.miss * jam)) take('radar', d, reach, SHIP, 1 + JAM.err * jam, 1 - 0.6 * jam);
    }
    for (const e of k.drones) if (e.radar > 0) {
      const r = hypot(t.x - e.x, t.y - e.y, t.z - e.z), reach = e.radar * size * luck;
      if (r < reach) take('droneRadar', r, reach, e.ref, e.weak ? 2 : 1, e.weak ? SENSORS.weak : 1);
    }
  }
  if (t.visual > 0 && t.z > -20) {
    const reach = (t.lit ? k.eyesLit : k.eyes) * t.visual * luck;
    if (d < reach) take('eyes', d, reach, SHIP, 1, 1);
    for (const e of k.drones) {
      const r = hypot(t.x - e.x, t.y - e.y, t.z - e.z), reach2 = e.camera * Math.min(1.2, t.visual + 0.25) * luck;
      if (r < reach2) take('camera', r, reach2, e.ref, e.weak ? 2 : 1, e.weak ? SENSORS.weak : 1);
    }
  }
  if (t.noise > 0) {
    const reach = t.domain === 'missile' ? SENSORS.torpedoHeard : k.hull * t.noise;
    if (flat < reach * luck) take('sonar', flat, reach * luck, SHIP, 1, 1);
    for (const b of s.buoys) {
      const r = hypot(t.x - b.x, t.y - b.y), reach2 = SENSORS.buoy * t.noise * luck;
      if (r < reach2) take('sonar', r, reach2, { kind: 'drone', id: b.drone }, 0.7, 1.4);
    }
  }
  return seen ? { rate: rate * k.ops, cap, err: clamp(err, 10, 6000), by, src } : null;
}
