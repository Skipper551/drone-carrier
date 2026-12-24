/** What this browser remembers about watches that were played: won or not, and the best score. Nothing leaves the machine. */
export interface Played { won: boolean; best: number; t: number }
const KEY = 'dc.watches';

export function records(): Record<string, Played> {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown; return v && typeof v === 'object' ? (v as Record<string, Played>) : {}; } catch { return {}; }
}
/** Keep the result if it is better than what is there. Returns the best one before this watch, or null. */
export function remember(id: string, won: boolean, score: number, t: number): Played | null {
  const all = records(), old = all[id] ?? null; if (old && old.best >= score && (old.won || !won)) return old;
  all[id] = { won: won || !!old?.won, best: Math.max(score, old?.best ?? 0), t: Math.round(!old || score > old.best ? t : old.t) };
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* private windows may refuse */ } return old;
}
