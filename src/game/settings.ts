import type { Settings } from './game.ts';

const KEY = 'drone-carrier.settings';
export const DEFAULTS: Settings = { quality: 'normal', volume: 0.7, muted: false, uiScale: 1, reducedMotion: false };

export function loadSettings(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>, s = { ...DEFAULTS };
    if (raw.quality === 'low' || raw.quality === 'normal') s.quality = raw.quality; if (typeof raw.volume === 'number' && raw.volume >= 0 && raw.volume <= 1) s.volume = raw.volume;
    if (typeof raw.muted === 'boolean') s.muted = raw.muted; if (typeof raw.reducedMotion === 'boolean') s.reducedMotion = raw.reducedMotion; if (typeof raw.uiScale === 'number') s.uiScale = Math.min(1.3, Math.max(0.9, raw.uiScale)); return s;
  } catch { return { ...DEFAULTS }; }
}
export function saveSettings(s: Settings): void { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private window: keep them for this visit */ } }
