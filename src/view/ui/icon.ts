import type { DroneTypeId } from '../../sim/index.ts';
import { DRAWINGS, SWARM_CELLS } from '../table/silhouettes.ts';
import { C, css } from '../table/theme.ts';

const SPAN: Record<DroneTypeId, number> = { scout: 18.4, interceptor: 9.6, lifter: 17.2, relay: 10.4, strike: 10, jammer: 9.6, subhunter: 10.6, swarm: 8.8 };
const cache = new Map<string, string>();
/** Small plan view of an airframe for rows and cards, nose to the right. Same drawing as on the deck. */
export function icon(type: DroneTypeId, px: number, color: number = C.ink): string {
  const key = type + px + color, hit = cache.get(key); if (hit) return hit;
  const k = 2, c = document.createElement('canvas'); c.width = c.height = px * k; const g = c.getContext('2d')!, d = DRAWINGS[type], s = (px * k) / SPAN[type];
  g.translate((px * k) / 2, (px * k) / 2); g.scale(s, s); g.fillStyle = g.strokeStyle = css(color); g.lineJoin = 'round';
  const path = (p: readonly (readonly [number, number])[], m = 1): void => { g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y * m) : g.moveTo(x, y * m)); g.closePath(); g.fill(); };
  for (const p of d.parts) path(p); if (d.outer) { path(d.outer); path(d.outer, -1); }
  for (const r of d.rings ?? []) { g.lineWidth = r.w; g.beginPath(); g.arc(r.x, r.y, r.r, 0, 7); g.stroke(); }
  if (type === 'swarm') { g.lineWidth = 0.5; g.strokeRect(-3, -3.8, 6, 7.6); for (const q of SWARM_CELLS) { g.beginPath(); g.moveTo(q.x + 0.8, q.y); g.lineTo(q.x - 0.7, q.y + 0.65); g.lineTo(q.x - 0.7, q.y - 0.65); g.fill(); } }
  const url = c.toDataURL(); cache.set(key, url); return url;
}
