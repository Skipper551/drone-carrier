import type { BufferGeometry } from 'three';
import { Mesher, type Paint } from './mesher.ts';

/**
 * Someone at work on deck, facing +x, feet at the origin. Seen from a bridge fifty metres away:
 * the vest and the helmet carry the colour of the team. Tag 1 takes that colour, 2 and 3 are the
 * legs, 4 and 5 the arms, so the shader can walk them.
 */
export function deckHand(): BufferGeometry {
  const m = new Mesher(), suit: Paint = { color: 0x2f373b, rough: 0.92 }, vest: Paint = { color: 0xffffff, rough: 0.85, tag: 1 };
  m.paint(vest).at(0, 1.2, 0, () => m.box(0.27, 0.56, 0.42, 0.07)); m.paint(suit).at(0, 0.88, 0, () => m.box(0.24, 0.16, 0.36, 0.04)).at(-0.17, 1.2, 0, () => m.box(0.12, 0.36, 0.28, 0.03));
  m.paint({ color: 0x9a7358, rough: 0.8 }).at(0.02, 1.62, 0, () => m.ball(0.1, 7, 5, 1.2)); m.paint(vest).at(0, 1.68, 0, () => m.ball(0.135, 8, 5, 0.85));
  for (const s of [-1, 1]) { m.paint({ ...suit, tag: s < 0 ? 2 : 3 }).bar([0, 0.9, s * 0.1], [0, 0.1, s * 0.11], 0.085, 6, 0.06).at(0.05, 0.05, s * 0.11, () => m.box(0.27, 0.1, 0.11)); m.paint({ ...suit, tag: s < 0 ? 4 : 5 }).bar([0, 1.42, s * 0.26], [0.03, 0.86, s * 0.28], 0.062, 6, 0.045); }
  return m.build();
}
/** For the vertex shader of the crowd: `aWho` = colour and a phase, `aDo` = how fast it walks (0..1) and how far the arms are raised (0..1). */
export const WALK_GLSL = `attribute vec4 aWho; attribute vec2 aDo; uniform float uT;
  vec3 handMove(vec3 p, inout vec3 n) {
    float t = aMat.w; if (t < 1.5) return p + vec3(0.0, abs(cos(uT * 7.4 + aWho.w)) * 0.035 * aDo.x, 0.0); float s = sin(uT * 7.4 + aWho.w) * aDo.x, a, y;
    if (t < 3.5) { a = (t < 2.5 ? s : -s) * 0.62; y = 0.92; } else { a = mix((t < 4.5 ? -s : s) * 0.55, 1.15 + (t < 4.5 ? 0.2 : -0.1), aDo.y); y = 1.42; }
    float c = cos(a), k = sin(a); vec2 q = p.xy - vec2(0.0, y); n.xy = vec2(c * n.x - k * n.y, k * n.x + c * n.y); return vec3(c * q.x - k * q.y, k * q.x + c * q.y + y, p.z);
  }`;
