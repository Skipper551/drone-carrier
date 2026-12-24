import type { Drone, DroneTypeId, SimState } from '../../sim/index.ts';
import { airborne, findDrone, q } from '../../sim/index.ts';
import { windOver, type DeckWinds } from '../../sim/systems/ship/api.ts';
import { seaMotion } from '../../sim/systems/ship/motion.ts';
import type { UiState } from '../../game/game.ts';

/** The airframe a limit is about. Without a real one the limits of an interceptor stand in. */
export interface Craft { drone: Drone | null; type: DroneTypeId; name: string }
export type Mode = 'launch' | 'land';
export type CatId = 'C1' | 'C2' | 'PAD';

export const catOf = (d: Drone): CatId | null => d.place.kind === 'spot' && (d.place.spot === 'C1' || d.place.spot === 'C2' || d.place.spot === 'PAD') ? d.place.spot : null;
const picked = (s: SimState, ui: UiState): Drone | null => { const r = ui.selection.find((x) => x.kind === 'drone'); return r ? findDrone(s, Number(r.id)) : null; };
const craft = (d: Drone | null | undefined): Craft => d ? { drone: d, type: d.type, name: d.tail } : { drone: null, type: 'interceptor', name: '' };

/** Next to come down: the one on final, else the selected one if it flies, else the front of the stack. */
export function nextLander(s: SimState): Drone | null {
  return s.drones.find((d) => airborne(d) && (d.phase === 'final' || d.phase === 'waveOff')) ?? (s.deck.stack.length ? findDrone(s, s.deck.stack[0]!) : null) ?? s.drones.find((d) => airborne(d) && (d.phase === 'marshal' || d.phase === 'return')) ?? null;
}
export function landCraft(s: SimState, ui: UiState): Craft {
  const p = picked(s, ui), f = s.drones.find((d) => airborne(d) && d.phase === 'final');
  return craft(p && airborne(p) ? p : f ?? nextLander(s) ?? p ?? s.drones.find((d) => catOf(d)) ?? null);
}
export function launchCraft(s: SimState, ui: UiState): Craft {
  const p = picked(s, ui); return craft(p && !airborne(p) ? p : s.drones.find((d) => catOf(d) === 'C1') ?? s.drones.find((d) => catOf(d)) ?? p ?? null);
}
/** Which of the two jobs the wind is wanted for right now. */
export function focusMode(s: SimState, ui: UiState): Mode {
  const p = picked(s, ui); if (p) return airborne(p) ? 'land' : 'launch';
  if (s.drones.some((d) => airborne(d) && ['final', 'marshal', 'return'].includes(d.phase))) return 'land'; return 'launch';
}

/** How far inside its limits, as a share of the limit. Positive is inside. Zero is the edge of the patch. */
export function margin(s: SimState, mode: Mode, type: DroneTypeId, w: DeckWinds, heading: number, speed: number): number {
  const L = mode === 'launch' ? q.launchLimits(type) : q.landLimits(type), a = mode === 'launch' ? w.cat : w.strip, pitch = seaMotion(s.env, heading, speed).pitch;
  return Math.min(1.5, (a.head - L.head) / Math.max(2, L.head), (L.cross - Math.abs(a.cross)) / Math.max(1, L.cross), (L.pitch - pitch) / Math.max(0.01, L.pitch));
}
export const windAt = (s: SimState, heading: number, speed: number): DeckWinds => windOver(s.env.windFrom, s.env.windSpeed, heading, speed);
