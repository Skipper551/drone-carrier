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
export { deckStrain, looseOnDeck } from './systems/deck/loose.ts';
export { outlook, type Outlook } from './systems/director/outlook.ts';
export { launchCheck, landCheck, launchLimits, landLimits, minutesLeft, marginSeconds, secondsToTouch, nextFinalIn, launchCost, linkRange } from './systems/flight/api.ts';
export { darkDeck, lightSeen, lightTow, nightNow, previewHelm, steadyWind } from './systems/ship/api.ts';
export { powerAfter, maxSpeedFor, notchesForSpeed } from './systems/power/api.ts';
export { crewRates, crewSensors, crewReload, bridgeDark, teamPreview, teamNow, teamsNow, trappedNow, sealCheck, headcount, peopleIn } from './systems/crew/api.ts';
export { secondTeam, doorMeans } from './systems/damage/call.ts';
export { forecast, troubles, magazineWarning, woundedNow, unfought, LOSS as lossOf } from './systems/damage/forecast.ts';
export { doorRefusal, doorName, counterFloodCheck } from './systems/damage/index.ts';
/** The picture: what the ship knows about contacts, and how far it sees. Views ask these and never read actors or contactTruth. */
export { contactById, rangeTo, bearingTo, relativeBearing, speedOf, courseOf, sideOf, sureOf, staleness, secondsToShip, looksName, contactName, rangeText, bearingText, radarRange, radarRangeAt, sightRange } from './systems/sensors/api.ts';
export { inbound, type Inbound } from './systems/sensors/raid.ts';
/** Shots: chance and flight time of a round fired now, flown in advance. */
export { shotOdds } from './systems/weapons/projectiles.ts';
/** Missions: what a drone would do about a tasking, what it must load first, and what it still has to shoot with. */
export { missionForTasking, loadoutFor } from './systems/flight/sortie.ts';
export { airborneArmed, shotsLeft, targetId, mayShoot } from './systems/flight/tasks.ts';
export { secondsToAir, secondsToReach } from './systems/flight/reach.ts';
/** Standing rules: the words to build a rule from are in data/rules.ts, these say what a rule may be, reads like, is doing and will quarrel about. */
export { newChip, optionsOf, ruleChoices, ruleRefusal, ruleSentence, chipText, rulesNow, ruleDriving, ruleConflicts, ruleTry, type RuleNow, type RuleTaskNow, type RuleMood, type RuleConflict, type RuleTry } from './systems/rules/api.ts';
