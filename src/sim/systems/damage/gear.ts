/** Lifts, catapults, wires, mounts and tow robots: things that stand in a compartment and can break and be repaired. */
import { distPointSeg } from '../../core/geom.ts';
import { clamp01, hypot } from '../../core/math.ts';
import { compAt, mountDef } from '../../core/state.ts';
import { CATS, LIFTS, STRIP } from '../../data/layout.ts';
import type { Ref, SimState } from '../../types.ts';

export interface Gear {
  ref: Ref; name: string; health: number; set: (h: number) => void;
  /** Metres from a point to its nearest part. */
  far: (x: number, y: number) => number;
  comps: string[];
  /** Below this it does not work at all. */
  dead: number;
}

/** Everything breakable on a level, with the compartments it can be repaired from. */
export function gearOn(s: SimState, level: 0 | 1 | 2): Gear[] {
  const out: Gear[] = []; if (level === 2) return out;
  for (const l of s.deck.lifts) { const k = LIFTS[l.id]; out.push({ ref: { kind: 'lift', id: l.id }, name: k.name, health: l.health, set: (h) => { l.health = h; }, far: (x, y) => Math.max(0, Math.max(Math.abs(x - k.x) - k.l / 2, Math.abs(y - k.y) - k.w / 2)), comps: [compAt(0, k.x, k.y)!.id, compAt(1, k.x, k.y)!.id], dead: 0 }); }
  if (level === 0) {
    for (const c of s.deck.cats) { const k = CATS[c.id]; out.push({ ref: { kind: 'cat', id: c.id }, name: c.id === 'C1' ? 'Catapult 1' : 'Catapult 2', health: c.health, set: (h) => { c.health = h; }, far: (x, y) => distPointSeg(x, y, k.from.x, k.from.y, k.to.x, k.to.y), comps: ['FD3'], dead: 0.2 }); }
    // The wires lie across the aft half. A hit there takes them out, one further forward only scars the paint.
    const w = { x: STRIP.from.x + (STRIP.to.x - STRIP.from.x) * 0.45, y: STRIP.from.y + (STRIP.to.y - STRIP.from.y) * 0.45 };
    out.push({ ref: { kind: 'strip', id: 'strip' }, name: 'The wires', health: s.deck.strip.health, set: (h) => { s.deck.strip.health = h; }, far: (x, y) => Math.max(0, distPointSeg(x, y, STRIP.from.x, STRIP.from.y, w.x, w.y) - STRIP.width / 2), comps: ['FD1'], dead: 0.2 });
    for (const m of s.mounts) { const k = mountDef(m.id), at = compAt(0, Math.max(-109, Math.min(109, k.x)), Math.max(-26.9, Math.min(26.9, k.y)))!.id; out.push({ ref: { kind: 'mount', id: m.id }, name: k.name, health: m.health, set: (h) => { m.health = h; }, far: (x, y) => hypot(x - k.x, y - k.y), comps: [at], dead: 0 }); }
  }
  for (const b of s.deck.bots) if (b.level === level) out.push({ ref: { kind: 'env', id: `bot${b.id}` }, name: 'A tow robot', health: b.health, set: (h) => { b.health = h; }, far: (x, y) => hypot(x - b.pose.x, y - b.pose.y), comps: [compAt(level, b.pose.x, b.pose.y)?.id ?? (level ? 'HG2' : 'FD2')], dead: 0 });
  return out;
}
/** Broken gear a team standing in this compartment can repair, worst first. */
export function brokenGear(s: SimState, comp: string, level: 0 | 1 | 2): Gear[] { return gearOn(s, level).filter((g) => g.health < 0.999 && g.comps.includes(comp) && !(g.ref.kind === 'cat' && s.deck.cats.some((c) => c.wrecked && c.id === g.ref.id))).sort((a, b) => a.health - b.health); }

/** Break what is in reach. Returns the names of what stopped working. */
export function breakGear(s: SimState, level: 0 | 1 | 2, x: number, y: number, radius: number, much: number): { name: string; ref: Ref }[] {
  const out: { name: string; ref: Ref }[] = [];
  for (const g of gearOn(s, level)) {
    const d = g.far(x, y); if (d >= radius || g.health <= 0) continue;
    const h = clamp01(g.health - much * (1 - d / radius)), was = g.health > g.dead; g.set(h < 0.05 ? 0 : h); if (was && (h < 0.05 || h <= g.dead)) out.push({ name: g.name, ref: g.ref });
  }
  if (out.length) s.deck.rev++;
  return out;
}
