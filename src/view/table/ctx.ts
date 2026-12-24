import type { Drone, Level, OrderSource, Pose, Ref, SimState, Vec2 } from '../../sim/index.ts';
import { frameOf, q } from '../../sim/index.ts';
import type { Game } from '../../game/game.ts';
import { wrapPi } from '../../sim/core/math.ts';
import { STRIP } from '../../sim/data/layout.ts';
import type { HoloBatch } from './batch.ts';
import { C } from './theme.ts';
import type { Layout, LevelView } from './layout.ts';
import type { Interact } from './interact.ts';

/** Everything a painter may look at. Painters never change the simulation or the interface state. */
export interface Ctx {
  b: HoloBatch; game: Game; s: SimState; L: Layout; V: Record<Level, LevelView>;
  /** Seconds since start, seconds since last frame, interpolation between steps. */
  now: number; dt: number; alpha: number;
  act: Interact;
}

export const KN = 0.514444;
export const kn = (ms: number): number => ms / KN;
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
export const sameRef = (a: Ref | null, b: Ref | null): boolean => !!a && !!b && a.kind === b.kind && a.id === b.id;
export const lerpPose = (p: Pose, a: number): { x: number; y: number; z: number; h: number } => ({ x: lerp(p.px, p.x, a), y: lerp(p.py, p.y, a), z: lerp(p.pz, p.z, a), h: p.ph + wrapPi(p.h - p.ph) * a });

/** Unit vector along the strip towards the bow, and to its starboard side. */
const SX = STRIP.to.x - STRIP.from.x, SY = STRIP.to.y - STRIP.from.y;
export const STRIP_LEN = Math.hypot(SX, SY);
export const STRIP_U: Vec2 = { x: SX / STRIP_LEN, y: SY / STRIP_LEN };
export const STRIP_N: Vec2 = { x: -STRIP_U.y, y: STRIP_U.x };
/** Heading of the strip relative to the bow, negative = to port. */
export const STRIP_ANGLE = Math.atan2(SY, SX);
export const onStrip = (along: number, off = 0): Vec2 => ({ x: STRIP.from.x + STRIP_U.x * along + STRIP_N.x * off, y: STRIP.from.y + STRIP_U.y * along + STRIP_N.y * off });

/** World position seen from the interpolated ship: x ahead, y to starboard. */
export function fromShip(c: Ctx, wx: number, wy: number): Vec2 {
  const S = c.s.ship, h = S.pheading + wrapPi(S.heading - S.pheading) * c.alpha, sn = Math.sin(h), cs = Math.cos(h), dx = wx - lerp(S.px, S.x, c.alpha), dy = wy - lerp(S.py, S.y, c.alpha);
  return { x: dx * sn + dy * cs, y: dx * cs - dy * sn };
}
export const shipHeading = (c: Ctx): number => c.s.ship.pheading + wrapPi(c.s.ship.heading - c.s.ship.pheading) * c.alpha;

/** Good to fly as it stands: this is what a filled silhouette means. */
export function ready(d: Drone): boolean {
  if (d.place.kind === 'air') return true;
  return d.battery >= 0.3 && d.hull >= 0.5 && !d.job && d.place.kind !== 'wreck' && d.place.kind !== 'loose';
}
export const halfSpan = (d: Drone): number => { const a = frameOf(d), sh = d.fold < 0.5 ? a.spread : a.parked; let r = 0; for (const [, y] of sh) r = Math.max(r, y); return r; };
export const halfLen = (d: Drone): number => { let r = 0; for (const [x] of frameOf(d).parked) r = Math.max(r, Math.abs(x)); return r; };

export type StripStatus = 'clear' | 'use' | 'foul' | 'closed';
export function stripStatus(s: SimState): { status: StripStatus; culprits: Ref[] } {
  const st = s.deck.strip; if (st.closed || st.health <= 0) return { status: 'closed', culprits: st.closed?.refs ?? [] };
  const landing = st.claim?.by === 'land' ? st.claim.id : -1, foul = st.foul.length ? st.foul : q.stripFoul(s, undefined, landing);
  const real = foul.filter((r) => !(r.kind === 'drone' && r.id === landing));
  if (real.length) return { status: 'foul', culprits: real };
  return { status: st.claim ? 'use' : 'clear', culprits: [] };
}
/** Rules go by their place in the book, the number the player sees there. */
export const causeFlag = (s: SimState, c: OrderSource | null): string => { if (!c || c.by === 'player') return ''; if (c.by !== 'rule') return c.by === 'auto' ? 'AUTO' : ''; const n = s.rules.findIndex((r) => r.id === c.ruleId) + 1; return n ? `Rule ${n}` : ''; };
/** Is this the rule the player points at in the list? Then its flags stand out. */
export const ruleLit = (c: Ctx, w: OrderSource | null): boolean => w?.by === 'rule' && [c.game.ui.hover, ...c.game.ui.selection].some((r) => r?.kind === 'rule' && r.id === w.ruleId);
/** The flag beside whatever a rule has set going. Spelled out, because R3 is also a repair team. */
export function flagAt(c: Ctx, w: OrderSource | null, x: number, y: number, a = 1): void { const f = causeFlag(c.s, w); if (!f) return; const on = ruleLit(c, w); c.b.plate(f, x, y, C.ink, { size: on ? 11 : 9, face: 'bold', edge: on ? C.select : C.dim, pad: on ? 3 : 2, a }); }

export const mmss = (sec: number): string => { const n = Math.max(0, Math.round(sec)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
export const deg3 = (rad: number): string => { let d = Math.round((rad * 180) / Math.PI) % 360; if (d < 0) d += 360; return String(d).padStart(3, '0'); };
