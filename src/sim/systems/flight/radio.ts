import { report } from '../../core/log.ts';
import type { Drone, OrderSource, Ref, Report, SimState } from '../../types.ts';

export const refOf = (d: Drone): Ref => ({ kind: 'drone', id: d.id });
export const percent = (x: number): string => `${Math.round(x * 100)} percent`;

/** The last thing said about this drone, so a loss can name what led to it. */
export function lastAbout(s: SimState, d: Drone, levels: Report['level'][] = ['warn', 'bad']): number | null {
  for (let i = s.reports.length - 1; i >= 0; i--) { const r = s.reports[i]!; if (r.ref?.kind === 'drone' && r.ref.id === d.id && levels.includes(r.level)) return r.id; }
  return null;
}
/** Report about a drone. A drone out of contact cannot call, so it stays quiet. */
export function call(s: SimState, d: Drone, level: Report['level'], text: string, from = 'Air', because: number | null = null): number | null {
  if (d.link === 'lost') return null;
  return report(s, level, from, text, { cause: d.cause, ref: refOf(d), because });
}
export function remember(s: SimState, d: Drone, text: string): void { d.history.push({ t: s.time, text }); if (d.history.length > 40) d.history.shift(); }
/** An order from the player takes the drone away from the rules, any other source is shown as the cause. */
export function takenBy(d: Drone, src: OrderSource): void {
  if (src.by === 'player') { d.manual = true; d.manualUntil = 0; d.cause = null; } else d.cause = src;
}
