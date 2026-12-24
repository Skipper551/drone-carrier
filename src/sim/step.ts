import { DT } from './core/state.ts';
import type { SimState } from './types.ts';
import { crewSystem } from './systems/crew/index.ts';
import { damageSystem } from './systems/damage/index.ts';
import { deckSystem } from './systems/deck/index.ts';
import { directorSystem } from './systems/director/index.ts';
import { flightSystem } from './systems/flight/index.ts';
import { hostilesSystem } from './systems/hostiles/index.ts';
import { powerSystem } from './systems/power/index.ts';
import { rulesSystem } from './systems/rules/index.ts';
import { sensorsSystem } from './systems/sensors/index.ts';
import { shipSystem } from './systems/ship/index.ts';
import { weaponsSystem } from './systems/weapons/index.ts';

/** Fixed order. Every system sees what the ones before it did in the same step. */
const SYSTEMS: ((s: SimState) => void)[] = [
  directorSystem, rulesSystem, shipSystem, powerSystem, crewSystem, damageSystem,
  deckSystem, flightSystem, hostilesSystem, sensorsSystem, weaponsSystem,
];

/** Advance the world by DT seconds. */
export function step(s: SimState): void {
  if (s.outcome) return;
  s.tick++; s.time = s.tick * DT;
  for (const sys of SYSTEMS) sys(s);
}
