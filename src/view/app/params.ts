import type { LayerId, ViewMode } from '../../game/game.ts';

/** URL parameters, for tests, screenshots and links. */
export interface Params {
  scenario: string; seed: number; speed: 1 | 2 | 4; paused: boolean; view: ViewMode | 'outside'; layer: LayerId | null;
  quality: 'low' | 'normal' | null; skip: number; slow: boolean; look: number | null; stats: boolean;
}
export function readParams(q: URLSearchParams = new URLSearchParams(location.search)): Params {
  const view = q.get('view'), layer = q.get('layer'), sp = Number(q.get('speed'));
  return {
    scenario: q.get('scenario') ?? 'firstWatch', seed: Number(q.get('seed') ?? 1) || 1,
    speed: sp === 2 || sp === 4 ? sp : 1, paused: q.get('paused') === '1',
    view: view === 'bridge' || view === 'window' || view === 'outside' ? view : 'table',
    layer: layer === 'deck' || layer === 'hangar' || layer === 'comps' || layer === 'sea' ? layer : null,
    quality: q.get('quality') === 'low' ? 'low' : q.get('quality') === 'normal' ? 'normal' : null,
    skip: Math.max(0, Number(q.get('skip') ?? 0) || 0),
    slow: navigator.webdriver === true || q.get('slow') === '1',
    look: q.has('look') ? Number(q.get('look')) : null, stats: q.get('stats') === '1',
  };
}
