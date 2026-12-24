import { applyOrder, compDef, createState, q, SCENARIOS, step } from '../src/sim/index.ts';
import { strikeShip } from '../src/sim/systems/damage/api.ts';

export interface Shown {
  seed: number; name: string;
  /** What the table said, once a second: at, seconds to live, who comes and whether in time. */
  said: { at: number; lives: number; why: string; carer: string | null; inTime: boolean }[];
  diedAt: number | null;
}
/** Two hits, nobody at the table does anything. What was shown for everybody who got hurt, and what became of them. */
export function wounded(seed: number, rooms: [string, string], crewAuto: boolean, seconds = 420): Shown[] {
  const s = createState(SCENARIOS['sandbox']!, seed), by = new Map<string, Shown>(); if (!crewAuto) applyOrder(s, { type: 'crewAuto', on: false }, { by: 'player' }); for (let i = 0; i < 20; i++) step(s);
  const hit = (id: string): void => { const d = compDef(id); strikeShip(s, { x: (d.x0 + d.x1) / 2 + (seed % 5) - 2, y: (d.y0 + d.y1) / 2, level: d.level, energy: 0.9 + 0.1 * (seed % 7), kind: 'missile', because: null }); };
  hit(rooms[0]); const t0 = s.time;
  for (let i = 0; i < seconds * 10 && !s.damage.doom; i++) {
    if (i === 400) hit(rooms[1]); step(s); if (i % 10 !== 5) continue; const list = s.teams.some((t) => t.members.some((m) => m.state === 'hurt' && m.care === 'team')) ? q.woundedNow(s) : [];
    for (const w of list) { const k = `${w.team}:${w.name}`; let x = by.get(k); if (!x) by.set(k, (x = { seed, name: w.name, said: [], diedAt: null })); x.said.push({ at: s.time - t0, lives: w.lives, why: w.why, carer: w.carer?.callsign ?? null, inTime: w.carer?.inTime ?? false }); }
    for (const [k, x] of by) if (x.diedAt === null) { const [id, name] = k.split(':'); if (s.teams.find((t) => t.id === Number(id))!.members.find((m) => m.name === name)!.state === 'dead') x.diedAt = s.time - t0; }
  }
  return [...by.values()];
}
