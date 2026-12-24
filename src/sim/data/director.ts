/** Tuning for taskings, confidence and pacing. */
export const DIRECTOR = {
  /** Seconds between checks of beats, taskings and the coach. */
  every: 0.5,
  identifyRange: 1800,
  escortAlone: 60,
  searchCells: 9,
  /** How far each airframe looks while searching, metres. */
  searchSight: { scout: 2600, relay: 1200, interceptor: 1200, lifter: 1200, strike: 1200, jammer: 1000, subhunter: 1600, swarm: 1800 } as Record<string, number>,
  /** Default amounts per tasking kind: seconds of looking, metres of cover, seconds of link. */
  need: { identify: 6, escort: 3000, relay: 120, rescue: 1, deliver: 1 } as Record<string, number>,
  confidence: { decline: -3, droneLost: -6, unitAbandoned: -0.5, crewDeath: -5, roomLost: -3, roomHit: -1, civilianHit: -40, leftBehind: -3,
    /** Something hostile got through to the ship. */
    struck: { drone: -5, missile: -7, seeker: -2, torpedo: -8 } as Record<string, number> },
  /** Share of what the dead and the lost rooms cost that no success wins back. */
  scar: 0.7,
  /** People in rafts: seconds from going into the water to the first death, and between deaths. */
  cold: { first: 100, each: 20 },
  /** Idle seconds before the coach repeats itself. */
  coachIdle: 25,
};
