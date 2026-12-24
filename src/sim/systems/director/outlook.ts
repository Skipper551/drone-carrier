/** The weather forecast: the scenario's own timetable, so what is promised is what comes. */
import { SCENARIOS } from '../../data/scenarios/index.ts';
import { custom } from './custom.ts';
import type { SimState } from '../../types.ts';

/** One change that is coming. `t` is when it begins and `by` when it is complete, seconds of the watch. Degrees, knots, metres. */
export interface Outlook { t: number; by: number; windFrom?: number; windSpeed?: number; seaState?: number; rain?: number }

/** Changes that are still to come or not yet finished, soonest first. */
export function outlook(s: SimState): Outlook[] {
  const def = SCENARIOS[s.scenario.id] ?? custom[s.scenario.id]; if (!def?.weather) return [];
  return def.weather.filter((w) => s.time < w.t + w.over).map(({ t, over, fog: _fog, ...w }) => ({ t, by: t + over, ...w }));
}
