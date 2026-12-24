/** Helpers for tests about other vessels, sensors, missions and shots: an open sea with whatever you put in it. */
import { applyOrder, checkInvariants, createState, SCENARIOS, step, type Actor, type ActorKind, type Contact, type Drone, type DroneTypeId, type Order, type ScenarioDef, type SimState } from '../src/sim/index.ts';
import type { AirgroupEntry } from '../src/sim/data/scenario.ts';
import { spawnActor, type SpawnSpec } from '../src/sim/systems/hostiles/api.ts';
import { bestTrackFor } from '../src/sim/systems/sensors/api.ts';

export interface Sea { seed?: number; sensors?: number; rain?: number; fog?: number; sea?: number; hour?: number; kn?: number; heading?: number; group?: AirgroupEntry[] }
export function sea(w: Sea = {}): SimState {
  const d = JSON.parse(JSON.stringify(SCENARIOS.sandbox)) as ScenarioDef; d.airgroup = w.group ?? []; d.beats = []; delete d.coach;
  d.env = { windFrom: 0, windSpeed: 12, seaState: w.sea ?? 0.5, rain: w.rain ?? 0, fog: w.fog ?? 0, hour: w.hour ?? 12 }; d.ship = { heading: w.heading ?? 0, speed: w.kn ?? 10 };
  d.power = { propulsion: 5, catapults: 2, charging: 0, sensors: w.sensors ?? 2, weapons: 0, life: 2 }; const s = createState(d, w.seed ?? 1); step(s); return s;
}
export const air = (type: DroneTypeId, x: number, y: number, more: Partial<AirgroupEntry> = {}): AirgroupEntry => ({ type, num: 1, air: { x, y, phase: 'station' }, mission: { kind: 'patrol', x, y, r: 500 }, ...more });
/** Something this far off, standing still unless told otherwise. */
export function put(s: SimState, kind: ActorKind, side: Actor['side'], x: number, y: number, more: Partial<SpawnSpec> = {}): Actor {
  return spawnActor(s, { kind, side, x: s.ship.x + x, y: s.ship.y + y, heading: 0, speed: 0, ...(side !== 'hostile' && !more.orders && !more.route ? { orders: { kind: 'hold' } } : {}), ...more });
}
export const track = (s: SimState, a: Actor | Drone): Contact | null => bestTrackFor(s, { kind: 'tail' in a ? 'drone' : 'actor', id: a.id });
export function run(s: SimState, seconds: number, until?: () => boolean): number {
  for (let i = 0; i < Math.round(seconds * 10); i++) { if (until?.()) return i / 10; step(s); if (i % 7 === 0) { const bad = checkInvariants(s); if (bad.length) throw new Error(`t=${s.time.toFixed(1)} ${bad.join('; ')}`); } } return seconds;
}
export const order = (s: SimState, o: Order): string => { const r = applyOrder(s, o, { by: 'player' }); return r.ok ? 'ok' : r.reason.code; };
export const said = (s: SimState, text: RegExp): boolean => s.reports.some((r) => text.test(r.text));
export const only = (s: SimState): Drone => s.drones[0]!;
