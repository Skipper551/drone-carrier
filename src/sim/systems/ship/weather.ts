import { SHIP } from '../../data/ship.ts';
import { DEG, KN, PI, approach, approachAngle, clamp01, sin, wrapPi, wrapTau } from '../../core/math.ts';
import { report } from '../../core/log.ts';
import { gauss } from '../../core/rng.ts';
import { DT } from '../../core/state.ts';
import type { ScenarioDef } from '../../data/scenario.ts';
import type { SimState } from '../../types.ts';

/** Angles in degrees and speeds in knots, as scenario files write them. */
export type WeatherChange = { windFrom?: number; windSpeed?: number; seaState?: number; rain?: number; fog?: number };

const compass = (rad: number): string => String(Math.round(wrapTau(rad) / DEG) % 360).padStart(3, '0');

/** Start a change in the weather that takes `over` seconds. Values left out stay as they are. */
export function setWeather(s: SimState, change: WeatherChange, over: number): void {
  const e = s.env, r = e.rate, t = Math.max(over, DT), wasFrom = e.windFrom, wasSpeed = e.windSpeed;
  if (change.windFrom !== undefined) { e.windFromTarget = wrapTau(change.windFrom * DEG); r.windFrom = Math.abs(wrapPi(e.windFromTarget - e.windFrom)) / t; }
  if (change.windSpeed !== undefined) { e.windSpeedTarget = change.windSpeed * KN; r.windSpeed = Math.abs(e.windSpeedTarget - e.windSpeed) / t; }
  if (change.seaState !== undefined) { e.seaStateTarget = change.seaState; r.seaState = Math.abs(e.seaStateTarget - e.seaState) / t; }
  if (change.rain !== undefined) { e.rainTarget = clamp01(change.rain); r.rain = Math.abs(e.rainTarget - e.rain) / t; }
  if (change.fog !== undefined) { e.fogTarget = clamp01(change.fog); r.fog = Math.abs(e.fogTarget - e.fog) / t; }
  const swing = wrapPi(e.windFromTarget - wasFrom), more = (e.windSpeedTarget - wasSpeed) / KN;
  if (Math.abs(swing) < 15 * DEG && Math.abs(more) < 4) return;
  const how = Math.abs(swing) >= 15 * DEG ? (swing > 0 ? 'Wind veering' : 'Wind backing') : more > 0 ? 'Wind rising' : 'Wind easing';
  report(s, 'warn', 'Bridge', `${how}. It will be ${Math.round(e.windSpeedTarget / KN)} knots from ${compass(e.windFromTarget)}.`, { cause: { by: 'scenario' }, ref: { kind: 'env', id: 'wind' } });
}

/** For the director: start every change on a scenario's weather timeline that falls due in this step. */
export function runWeather(s: SimState, timeline: ScenarioDef['weather']): void {
  for (const w of timeline ?? []) if (s.time >= w.t && s.time - DT < w.t) setWeather(s, w, w.over);
}

/** Drift towards the targets, gusts, and waves slowly coming round to the wind. */
export function stepWeather(s: SimState): void {
  const e = s.env, r = e.rate, g = SHIP.gust;
  e.windFrom = approachAngle(e.windFrom, e.windFromTarget, r.windFrom * DT);
  e.windSpeed = approach(e.windSpeed, e.windSpeedTarget, r.windSpeed * DT);
  e.seaState = approach(e.seaState, e.seaStateTarget, r.seaState * DT);
  e.rain = approach(e.rain, e.rainTarget, r.rain * DT); e.fog = approach(e.fog, e.fogTarget, r.fog * DT);
  e.waveFrom = approachAngle(e.waveFrom, e.windFrom, SHIP.waveTurn * DT);
  e.hour = (e.hour + DT / 3600) % 24;
  // Gusts: noise with a memory, so the vane breathes and does not jitter.
  const k = DT / g.time;
  e.gust += -e.gust * k + gauss(s, 'env') * Math.sqrt(2 * k) * g.share * e.windSpeed;
}

/** True wind this instant, gusts included. */
export function windNow(s: SimState): { from: number; speed: number } {
  const e = s.env, swing = SHIP.gust.swing * (sin(s.time * 0.19 + (s.seed % 97)) * 0.6 + sin(s.time * 0.071 + (s.seed % 89) * PI) * 0.4);
  return { from: e.windFrom + swing, speed: Math.max(0, e.windSpeed + e.gust) };
}
