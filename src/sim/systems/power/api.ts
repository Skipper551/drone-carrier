import { systemHealth } from '../../core/state.ts';
import { BUSES, POWER } from '../../data/power.ts';
import type { BusId, SimState } from '../../types.ts';

/** Top speed in m/s for a number of propulsion notches, with the engines as they are. */
export function maxSpeedFor(s: SimState, notches: number): number {
  const t = POWER.speed, n = Math.max(0, Math.min(t.length - 1, notches)), i = Math.floor(n), base = i + 1 < t.length ? t[i]! + (t[i + 1]! - t[i]!) * (n - i) : t[i]!;
  // Wrecked engines still turn over: half the speed is lost at zero health, not all of it.
  return base * (0.5 + 0.5 * systemHealth(s, 'engines'));
}
/** Fewest propulsion notches that hold this speed, or the most there are if none will. */
export function notchesForSpeed(s: SimState, speed: number): number {
  for (let n = 0; n <= POWER.max.propulsion; n++) if (maxSpeedFor(s, n) >= speed - 0.05) return n;
  return POWER.max.propulsion;
}

/** Hand out what there is in order of priority. Whatever is left over goes hungry. */
export function allocate(available: number, want: Record<BusId, number>, priority: readonly BusId[]): Record<BusId, number> {
  const got = { propulsion: 0, catapults: 0, charging: 0, sensors: 0, weapons: 0, life: 0 }; let left = available;
  for (const b of priority) { got[b] = Math.min(want[b], left); left -= got[b]; }
  return got;
}
/** What each bus would really get if these notches were asked for. */
export function powerAfter(s: SimState, want: Partial<Record<BusId, number>>): Record<BusId, number> {
  const w = { ...s.power.want };
  for (const b of BUSES) { const n = want[b]; if (n !== undefined) w[b] = Math.max(0, Math.min(POWER.max[b], Math.round(n))); }
  return allocate(s.power.available, w, s.power.priority);
}

/** Take charge from the capacitor bank. False, and nothing taken, when there is not enough. */
export function spendCapacitor(s: SimState, amount: number, keep = 0): boolean {
  if (s.power.capacitor - keep < amount - 1e-9) return false;
  s.power.capacitor = Math.max(0, s.power.capacitor - amount); return true;
}
/** Bank share per second flowing in at the present catapult power. */
export function capacitorRate(s: SimState): number { return s.power.got.catapults * POWER.capPerNotch * systemHealth(s, 'capacitors'); }
/** The railgun must leave this much for the catapults. */
export function capReserve(s: SimState): number { return s.power.capReserve; }
