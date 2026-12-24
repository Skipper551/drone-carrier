/**
 * Pure questions about the world. None of these may change the state or draw random numbers.
 * The interface asks them while the player is still dragging, bots ask them to decide, and the
 * simulation uses the same functions, so what is shown is what will happen.
 */
import type { LiftId, MoveLeg, Reason, Ref } from './types.ts';

export interface MovePreview {
  /** False when the order would be refused. True with `why` set means it would wait. */
  ok: boolean; why: Reason | null;
  legs: MoveLeg[]; via: LiftId | null; seconds: number;
  blockers: Ref[]; foulsStrip: boolean;
}
export interface DeckWind { head: number; cross: number }
export interface HelmSample { t: number; x: number; y: number; heading: number; speed: number; heel: number; cat: DeckWind; strip: DeckWind }
export interface HelmPreview {
  /** Every 5 s for 90 s, from the real ship model. */
  samples: HelmSample[];
  /** Once settled on the new course and speed. */
  steady: { speed: number; cat: DeckWind; strip: DeckWind };
  /** Propulsion notches needed for that speed. */
  notches: number;
}
/** Chances plus what drives them, biggest first. `blocked` = physically impossible right now. */
export interface Check { odds: import('./types.ts').Odds; factors: Reason[]; blocked: Reason[] }

export { previewMove, routeOf, footprint, occupantOf, sweepRadius, stripFoul, launchLane, nearestFree, spotFree, towPace, wingsOut, planWhy, spreadRefusal, chargeSpeed, repairSeconds } from './systems/deck/api.ts';
export { launchCheck, landCheck, launchLimits, landLimits, minutesLeft, marginSeconds, secondsToTouch, nextFinalIn, launchCost, linkRange } from './systems/flight/api.ts';
export { previewHelm, steadyWind } from './systems/ship/api.ts';
export { powerAfter, maxSpeedFor, notchesForSpeed } from './systems/power/api.ts';
export { crewRates, crewSensors, crewReload, bridgeDark, teamPreview, teamNow, teamsNow, trappedNow, sealCheck, headcount, peopleIn } from './systems/crew/api.ts';
export { forecast, troubles, magazineWarning, LOSS as lossOf } from './systems/damage/forecast.ts';
export { doorRefusal, doorName, counterFloodCheck } from './systems/damage/index.ts';
