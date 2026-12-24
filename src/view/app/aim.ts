import type { Game } from '../../game/game.ts';
import { CATS, DECK, STRIP } from '../../sim/data/layout.ts';
import { worldToShip } from '../../sim/core/math.ts';
import { BOARD, EYE, ROOM } from '../bridge/plan.ts';
import { clamp, lerp, poseNow, smooth01, type ShipNow } from './frames.ts';
import type { Aim } from './rig.ts';

const DEG = Math.PI / 180, p = { x: 0, y: 0, z: 0, h: 0 };
type Eye = { x: number; y: number; z: number };
/** Bearing and height of a point in ship axes, seen from an eye in the room. */
function sight(e: Eye, x: number, y: number, z: number): { yaw: number; up: number; far: number } {
  const dx = x - ROOM.at.x - e.x, dz = y - ROOM.at.z - e.z, dy = z - ROOM.at.y - e.y, far = Math.hypot(dx, dz); return { yaw: Math.atan2(dx, -dz), up: Math.atan2(dy, far), far };
}
/** Where to look to see a point given in ship axes. */
function towards(e: Eye, x: number, y: number, z: number): Aim { const s = sight(e, x, y, z); return { yaw: clamp(s.yaw, -110 * DEG, 100 * DEG), pitch: clamp(s.up * 0.55, -9 * DEG, 8 * DEG) - 3.5 * DEG }; }
/**
 * Watching one come in. Far out the picture is the stern with the sky over it, drawn in close, with
 * the drone hanging in that sky. As it grows the view widens and settles on the drone itself.
 */
function approach(e: Eye, id: number, x: number, y: number, z: number): Aim {
  const d = sight(e, x, y, z), stern = sight(e, STRIP.from.x, STRIP.from.y, 0), far = smooth01((d.far - 150) / 650);
  return { yaw: lerp(stern.yaw, d.yaw, lerp(0.9, 0.55, far)), pitch: lerp(Math.max(d.up, -4 * DEG) - 0.6 * DEG, 0.4 * DEG, far), step: true, zoom: lerp(0.62, 0.45, smooth01((d.far - 90) / 260)), call: id };
}
/**
 * What the player raises their head for: a lander, a shot, a bolter, a fire, or the forward port quarter.
 * A drone that has stopped in the wire keeps the look until the tow robot takes it off the strip.
 */
export function aimNow(g: Game, ship: ShipNow, alpha: number, eye: Eye = EYE): Aim {
  const s = g.state, rank = { rollout: 6, bolter: 5, final: 4, launch: 3, hover: 3, waveOff: 2 } as Record<string, number>; let best = 0, out: Aim | null = null;
  for (const d of s.drones) {
    const r = rank[d.phase] ?? (d.place.kind === 'strip' ? 4.5 : 0); if (r <= best || d.place.kind === 'gone' || (d.phase === 'launch' && d.phaseT > 9)) continue; poseNow(d.pose, alpha, p);
    best = r; if (d.frame === 'world') { const q = worldToShip(p.x, p.y, ship.x, ship.y, ship.heading); p.x = q.x; p.y = q.y; p.z -= DECK.height; }
    // Stay at the aft glass through the touch and the wire, then turn with it as it rolls out abeam.
    out = d.type !== 'lifter' && (d.phase === 'final' || (d.phase === 'rollout' && p.x < STRIP.from.x + 48)) ? approach(eye, d.id, p.x, p.y, p.z) : towards(eye, p.x, p.y, p.z);
  }
  if (best >= 3 && out) return out; for (const c of s.deck.cats) if (c.phase === 'tension' || c.phase === 'firing') { const k = CATS[c.id]; return towards(eye, k.from.x + 24, k.from.y, 0); }
  const burning = s.comps.filter((c) => c.fire > 0.05 && c.id.startsWith('FD')).sort((a, b) => b.fire - a.fire)[0]; if (burning) return towards(eye, burning.seat.x, burning.seat.y, 4);
  // Trouble below cannot be seen from here. While it is news, look at the damage control plot.
  if (g.alarm.open && s.comps.some((c) => c.fire > 0.03 || c.breach > 0.0008)) { const dx = BOARD.x - eye.x, dz = BOARD.z - 0.25 - eye.z; return { yaw: Math.atan2(dx, -dz), pitch: Math.atan2(BOARD.y - eye.y, Math.hypot(dx, dz)) * 0.9, zoom: 0.62 }; }
  return out ?? { yaw: 24 * DEG, pitch: -8 * DEG, idle: true };
}
