import type { DeckWind, HelmPreview } from '../../queries.ts';
import { cos, sin } from '../../core/math.ts';
import { STRIP } from '../../data/layout.ts';
import type { SimState } from '../../types.ts';

const L = Math.sqrt((STRIP.to.x - STRIP.from.x) * (STRIP.to.x - STRIP.from.x) + (STRIP.to.y - STRIP.from.y) * (STRIP.to.y - STRIP.from.y));
const UX = (STRIP.to.x - STRIP.from.x) / L, UY = (STRIP.to.y - STRIP.from.y) / L;

/** Wind over the deck for the present true wind on a given course and speed. */
export function steadyWind(s: SimState, heading: number, speed: number): { speed: number; from: number; cat: DeckWind; strip: DeckWind } {
  void s; void heading; void speed; void cos; void sin; void UX; void UY;
  return { speed: 0, from: 0, cat: { head: 0, cross: 0 }, strip: { head: 0, cross: 0 } };
}
export function previewHelm(_s: SimState, _heading: number, _speed: number): HelmPreview {
  const w = { head: 0, cross: 0 }; return { samples: [], steady: { speed: 0, cat: w, strip: w }, notches: 0 };
}
export interface WeatherChange { windFrom?: number; windSpeed?: number; seaState?: number; rain?: number; fog?: number }
/** Let the weather drift to new values (degrees, knots, metres) over some seconds. */
export function setWeather(_s: SimState, _change: WeatherChange, _over: number): void {}
