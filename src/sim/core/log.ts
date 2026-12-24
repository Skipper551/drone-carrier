import type { EventKind, OrderSource, Reason, Ref, Report, SimState } from '../types.ts';

const MAX_REPORTS = 240, MAX_EVENTS = 256;

/** Something the player should read. Returns its id so a later report can name it as the cause. */
export function report(s: SimState, level: Report['level'], from: string, text: string, opts: { cause?: OrderSource | null; ref?: Ref | null; because?: number | null } = {}): number {
  const id = s.nextId++;
  s.reports.push({ id, t: s.time, level, from, text, cause: opts.cause ?? null, ref: opts.ref ?? null, because: opts.because ?? null });
  if (s.reports.length > MAX_REPORTS) s.reports.splice(0, s.reports.length - MAX_REPORTS);
  return id;
}

/** Something that just happened, for sound and effects. Never read by game logic. */
export function emit(s: SimState, kind: EventKind, ref: Ref | null, at: { x: number; y: number; z?: number; frame?: 'ship' | 'world'; mag?: number } = { x: 0, y: 0 }): void {
  s.events.push({ n: ++s.eventSeq, tick: s.tick, kind, ref, mag: at.mag ?? 1, x: at.x, y: at.y, z: at.z ?? 0, frame: at.frame ?? 'ship' });
  if (s.events.length > MAX_EVENTS) s.events.splice(0, s.events.length - MAX_EVENTS);
}

export function reason(code: string, text: string, refs: Ref[] = [], extra: Partial<Pick<Reason, 'actual' | 'limit' | 'fix'>> = {}): Reason { return { code, text, refs, ...extra }; }

export function bump(s: SimState, stat: string, by = 1): void { s.stats[stat] = (s.stats[stat] ?? 0) + by; }

export function confidence(s: SimState, delta: number, text: string): void {
  s.confidence = Math.max(0, Math.min(100, s.confidence + delta));
  s.confidenceLog.push({ t: s.time, delta, text });
  if (s.confidenceLog.length > 120) s.confidenceLog.shift();
}
