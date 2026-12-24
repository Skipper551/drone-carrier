import type { LayerId, ViewMode } from '../../game/game.ts';

/** URL parameters, for tests, screenshots and links. */
export interface Params {
  scenario: string; seed: number; speed: 1 | 2 | 4; paused: boolean; view: ViewMode | 'outside'; layer: LayerId | null;
  quality: 'low' | 'normal' | null; skip: number; slow: boolean; look: number | null; stats: boolean;
  /** Time of day and weather at the start, to look at a night or a storm without a scenario for it. */
  /** Go out and follow what matters now, from the first frame. */
  follow: boolean;
  hour: number | null; rain: number | null; fog: number | null;
  /** The start screen comes first unless the address names a watch. */
  title: boolean;
}
export function readParams(q: URLSearchParams = new URLSearchParams(location.search)): Params {
  const view = q.get('view'), layer = q.get('layer'), sp = Number(q.get('speed'));
  const num = (k: string, lo: number, hi: number): number | null => { const v = q.get(k); return v === null || v === '' || !Number.isFinite(Number(v)) ? null : Math.min(hi, Math.max(lo, Number(v))); };
  return {
    follow: q.get('follow') === '1',
    hour: num('hour', 0, 24), rain: num('rain', 0, 1), fog: num('fog', 0, 1),
    title: !q.has('scenario') && !q.has('view') && !q.has('skip'), scenario: q.get('scenario') ?? 'firstWatch', seed: Number(q.get('seed') ?? 1) || 1,
    speed: sp === 2 || sp === 4 ? sp : 1, paused: q.get('paused') === '1',
    view: view === 'bridge' || view === 'window' || view === 'outside' ? view : 'table',
    layer: layer === 'deck' || layer === 'hangar' || layer === 'comps' || layer === 'sea' ? layer : null,
    quality: q.get('quality') === 'low' ? 'low' : q.get('quality') === 'normal' ? 'normal' : null,
    skip: Math.max(0, Number(q.get('skip') ?? 0) || 0),
    slow: navigator.webdriver === true || q.get('slow') === '1',
    look: q.has('look') ? Number(q.get('look')) : null, stats: q.get('stats') === '1',
  };
}
