import type { Game } from '../../game/game.ts';
import { CATS } from '../../sim/data/layout.ts';
import { compDef } from '../../sim/index.ts';
import { worldToShip } from '../../sim/core/math.ts';
import { EYE, ROOM } from '../bridge/plan.ts';
import { clamp, poseNow, type ShipNow } from './frames.ts';
import type { Aim } from './rig.ts';

const DEG = Math.PI / 180, p = { x: 0, y: 0, z: 0, h: 0 };
/** Where to look, from the standing eye, to see a point given in ship axes. */
function towards(x: number, y: number, z: number): Aim {
  const dx = x - ROOM.at.x - EYE.x, dz = y - ROOM.at.z - EYE.z, dy = z - ROOM.at.y - EYE.y;
  return { yaw: clamp(Math.atan2(dx, -dz), -100 * DEG, 100 * DEG), pitch: clamp(Math.atan2(dy, Math.hypot(dx, dz)) * 0.55, -9 * DEG, 8 * DEG) - 3.5 * DEG };
}
/**
 * What the player raises their head for: a lander, a shot, a bolter, a fire, or the forward port quarter.
 * A drone that has stopped in the wire keeps the look until the tow robot takes it off the strip.
 */
export function aimNow(g: Game, ship: ShipNow, alpha: number): Aim {
  const s = g.state, rank = { rollout: 6, bolter: 5, final: 4, launch: 3, hover: 3, waveOff: 2 } as Record<string, number>; let best = 0, out: Aim | null = null;
  for (const d of s.drones) {
    const r = rank[d.phase] ?? (d.place.kind === 'strip' ? 4.5 : 0); if (r <= best || d.place.kind === 'gone' || (d.phase === 'launch' && d.phaseT > 9)) continue; poseNow(d.pose, alpha, p);
    if (d.frame === 'world') { const q = worldToShip(p.x, p.y, ship.x, ship.y, ship.heading); best = r; out = towards(q.x, q.y, p.z - 16); } else { best = r; out = towards(p.x, p.y, p.z); }
  }
  if (best >= 3 && out) return out; for (const c of s.deck.cats) if (c.phase === 'tension' || c.phase === 'firing') { const k = CATS[c.id]; return towards(k.from.x + 24, k.from.y, 0); }
  const burning = s.comps.find((c) => c.fire > 0.3 && c.id.startsWith('FD')); if (burning) { const k = compDef(burning.id); return towards((k.x0 + k.x1) / 2, (k.y0 + k.y1) / 2, 4); }
  return out ?? { yaw: 24 * DEG, pitch: -8 * DEG, idle: true };
}
