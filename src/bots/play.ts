import { applyOrder, checkInvariants, createState, SCENARIOS, step } from '../sim/index.ts';
import type { Order } from '../sim/types.ts';
import { lookAt } from './picture.ts';
import { RULES_ONLY } from './rulesOnly.ts';
import { playerNamed, type Memory, type Player } from './players.ts';

export interface GameResult {
  scenario: string; bot: string; seed: number; won: boolean; title: string; why: string[]; t: number;
  confidence: number; lost: number; dead: number; orders: number; refused: number;
  /** Longest stretch without an accepted order, seconds, and when it began. */
  gap: number; gapAt: number;
  sorties: Record<string, number>; saved: number; broken: string[];
}
/** Seconds between two looks at the table, and after an order until the next: drag, read, decide. A person is no faster over a whole watch. */
const LOOK = 2, HAND = 6, LIMIT = 1800, LIMIT_ENDLESS = 4200;

export function playGame(scenario: string, seed: number, bot: string, how: Player | null = null, watch: ((o: Order, t: number, ok: boolean) => void) | null = null): GameResult {
  const def = SCENARIOS[scenario]; if (!def) throw new Error(`No scenario ${scenario}`); const think = how ?? playerNamed(bot === 'rules' ? 'idle' : bot); if (!think) throw new Error(`No player ${bot}`);
  const s = createState(def, seed), m: Memory = { waits: {}, helmAt: 5 }, broken: string[] = [], sorties: Record<string, number> = {}, up = new Set<number>(); let orders = 0, refused = 0, last = 0, gap = 0, gapAt = 0, next = 3, view = null as ReturnType<typeof lookAt> | null;
  // A captain who writes good standing rules and then keeps his hands in his pockets.
  if (bot === 'rules') { for (const r of [...s.rules]) applyOrder(s, { type: 'ruleDelete', rule: r.id }, { by: 'player' }); for (const def of RULES_ONLY) applyOrder(s, { type: 'ruleAdd', def }, { by: 'player' }); }
  while (!s.outcome && s.time < (def.endless ? LIMIT_ENDLESS : LIMIT)) {
    if (s.time >= next) {
      view = lookAt(s, view); next = s.time + LOOK;
      const give = (o: Order): boolean => { const r = applyOrder(s, o, { by: 'player' }); watch?.(o, s.time, r.ok); if (r.ok) orders++; else refused++; return r.ok; };
      if (think(view, give, m)) { if (s.time - last > gap) { gap = s.time - last; gapAt = last; } last = s.time; next = s.time + HAND; }
    }
    step(s); if (s.tick % 10 === 0 && broken.length < 5) for (const b of checkInvariants(s)) broken.push(`${s.time.toFixed(1)} ${b}`);
    for (const d of s.drones) { const air = d.place.kind === 'air'; if (air && !up.has(d.id)) { up.add(d.id); if (d.phase !== 'marshal' && d.phase !== 'return') sorties[d.type] = (sorties[d.type] ?? 0) + 1; } else if (!air) up.delete(d.id); }
  }
  if (s.time - last > gap) { gap = s.time - last; gapAt = last; } const o = s.outcome, vars = s.scenario.vars; let saved = 0; for (const k in vars) if (k.startsWith('rescue:')) saved += Number(vars[k]);
  return { scenario, bot, seed, won: o?.won ?? false, title: o?.title ?? 'Never ended', why: o?.why ?? [], t: s.time, confidence: s.confidence, lost: s.drones.filter((d) => d.place.kind === 'gone').length, dead: s.stats['dead'] ?? 0, orders, refused, gap, gapAt, sorties, saved, broken };
}
