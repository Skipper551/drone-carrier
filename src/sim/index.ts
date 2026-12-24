/** Public face of the simulation. Views, bots and the game shell import from here. */
export * from './types.ts';
export { step } from './step.ts';
export { applyOrder } from './orders.ts';
export { createState, makeDrone, STATE_VERSION } from './create.ts';
export { hashState } from './core/hash.ts';
export { DT, airborne, compAt, compDef, doorDef, findDrone, frameOf, getDrone, hasSpot, mountDef, onBoard, spotDef } from './core/state.ts';
export { SCENARIOS } from './data/scenarios/index.ts';
export type { ScenarioDef } from './data/scenario.ts';
export { checkInvariants } from './invariants.ts';
export * as q from './queries.ts';
