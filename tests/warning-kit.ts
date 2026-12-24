import { applyOrder, compDef, createState, q, SCENARIOS, step } from '../src/sim/index.ts';
import type { StrikeKind } from '../src/sim/data/damage.ts';
import { strikeShip } from '../src/sim/systems/damage/api.ts';

export interface Watched {
  /** Every time a magazine warning was on: from, till, the seconds it promised first, whether that magazine went up while it was on, and how far off the promise was. */
  warnings: { at: number; till: number; said: number; true: boolean; off: number }[];
  blewAt: number | null;
  /** Seconds between the start of the last warning and the explosion. */
  lead: number | null;
}
const KINDS: StrikeKind[] = ['missile', 'drone', 'missile', 'bomb', 'missile'];
/** One hit in each of these rooms, 15 seconds apart. Nobody at the table does anything for ten minutes. */
export function hitAndWait(seed: number, rooms: string, crewAuto: boolean, minutes = 10): Watched {
  const [room, ...more] = rooms.split('+') as [string, ...string[]];
  const s = createState(SCENARIOS['sandbox']!, seed); if (!crewAuto) applyOrder(s, { type: 'crewAuto', on: false }, { by: 'player' }); for (let i = 0; i < 20; i++) step(s);
  const d = compDef(room), t0 = s.time, kind = KINDS[seed % KINDS.length]!; const hit = (d: ReturnType<typeof compDef>): void => { strikeShip(s, { x: d.x0 + (d.x1 - d.x0) * (0.25 + 0.5 * ((seed * 0.37) % 1)), y: (d.y0 + d.y1) / 2, level: d.level, energy: 0.6 + 0.8 * ((seed * 0.61) % 1), kind, because: null }); }; hit(d);
  const out: Watched = { warnings: [], blewAt: null, lead: null }, on: Record<string, Watched['warnings'][number] | null> = { magAft: null, magFwd: null };
  for (let i = 0; i < minutes * 600; i++) {
    if (more.length && i % 150 === 149) hit(compDef(more.shift()!)); step(s); const t = s.time - t0;
    if (s.damage.doom) { if (!/magazine/.test(s.damage.doom.title)) break; out.blewAt = t; const id = /aft/.test(s.damage.doom.title) ? 'magAft' : 'magFwd', w = on[id]; if (w) { w.true = true; w.off = t - w.at - w.said; w.till = t; out.lead = t - w.at; } break; }
    if (i % 20 !== 10) continue; const quiet = !s.comps.some((c) => c.fire > 0) && s.magazines.every((m) => m.danger === 0); if (quiet) { if (t > 60 && !more.length && !s.comps.some((c) => c.heat > 0.4)) break; }
    for (const id of ['magAft', 'magFwd'] as const) { const sec = quiet ? null : q.magazineWarning(s, id)?.seconds ?? null, w = on[id]; if (sec === null) on[id] = null; else if (w) w.till = t; else { const x = { at: t, till: t, said: sec, true: false, off: 0 }; on[id] = x; out.warnings.push(x); } }
  }
  return out;
}
