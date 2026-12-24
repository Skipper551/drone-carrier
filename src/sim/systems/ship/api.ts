import type { DeckWind, HelmPreview, HelmSample } from '../../queries.ts';
import { DT, systemHealth } from '../../core/state.ts';
import { atan2, clamp, cos, hypot, sin, wrapTau } from '../../core/math.ts';
import { STRIP } from '../../data/layout.ts';
import { SHIP } from '../../data/ship.ts';
import { POWER } from '../../data/power.ts';
import type { SimState } from '../../types.ts';
import { maxSpeedFor, notchesForSpeed } from '../power/api.ts';
import { advance, type Hull } from './motion.ts';

const L = hypot(STRIP.to.x - STRIP.from.x, STRIP.to.y - STRIP.from.y);
/** Strip direction in the ship frame, towards the angled end. */
export const STRIP_X = (STRIP.to.x - STRIP.from.x) / L, STRIP_Y = (STRIP.to.y - STRIP.from.y) / L;
export const STRIP_ANGLE = atan2(STRIP_Y, STRIP_X);
export const STRIP_LENGTH = L;

export interface DeckWinds { speed: number; from: number; cat: DeckWind; strip: DeckWind }

/** True wind plus the wind of the ship's own motion, seen from the catapults and from the angled strip. */
export function windOver(from: number, wind: number, heading: number, speed: number): DeckWinds {
  const head = speed + wind * cos(from - heading), cross = wind * sin(from - heading);
  return {
    speed: hypot(head, cross), from: wrapTau(atan2(cross, head)),
    cat: { head, cross },
    strip: { head: head * STRIP_X + cross * STRIP_Y, cross: cross * STRIP_X - head * STRIP_Y },
  };
}

/** Wind over the deck for the present true wind, without gusts, on a given course and speed. */
export function steadyWind(s: SimState, heading: number, speed: number): DeckWinds { return windOver(s.env.windFrom, s.env.windSpeed, heading, speed); }

/** Share of propulsion power she really has, for acceleration. */
export function driveNow(s: SimState): number { return clamp(s.power.got.propulsion / POWER.max.propulsion, 0, 1) * systemHealth(s, 'engines'); }

/** Sail a copy of the ship 90 seconds ahead on this order. Changes nothing. */
export function previewHelm(s: SimState, heading: number, speed: number): HelmPreview {
  const S = s.ship, m: Hull = { x: S.x, y: S.y, heading: S.heading, speed: S.speed, yawRate: S.yawRate, rudder: S.rudder, roll: S.roll, rollRate: S.rollRate };
  const order = { heading, speed: clamp(speed, 0, SHIP.topSpeed) }, vmax = maxSpeedFor(s, s.power.got.propulsion), drive = driveNow(s), steering = systemHealth(s, 'steering');
  const samples: HelmSample[] = [], every = Math.round(SHIP.preview.every / DT), n = Math.round(SHIP.preview.seconds / DT);
  for (let i = 0; i <= n; i++) {
    if (i % every === 0) {
      const w = steadyWind(s, m.heading, m.speed);
      samples.push({ t: i * DT, x: m.x, y: m.y, heading: m.heading, speed: m.speed, heel: m.roll, cat: w.cat, strip: w.strip });
    }
    advance(m, order, vmax, drive, steering, S.list, 0, DT);
  }
  const settled = Math.min(order.speed, vmax), w = steadyWind(s, heading, settled);
  return { samples, steady: { speed: settled, cat: w.cat, strip: w.strip }, notches: notchesForSpeed(s, order.speed) };
}
export interface WeatherChange { windFrom?: number; windSpeed?: number; seaState?: number; rain?: number; fog?: number }
/** Let the weather drift to new values (degrees, knots, metres) over some seconds. */
export function setWeather(_s: SimState, _change: WeatherChange, _over: number): void {}
