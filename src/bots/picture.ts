import type { SimState } from '../sim/types.ts';

/**
 * What a player can know. The same state with the truth taken out: no actors, nothing about what is
 * behind a contact, nothing about the enemy, no scenario variables, no dice. One object per game,
 * brought up to date in place, so that the caches behind the queries keep working.
 */
export function lookAt(s: SimState, picture: SimState | null): SimState {
  const v = Object.assign(picture ?? ({} as SimState), s);
  v.actors = []; v.contactTruth = {}; v.enemy = JSON.parse(JSON.stringify(s.enemy, (k, x: unknown) => (k === '' || typeof x === 'object' ? x : null))) as SimState['enemy'];
  v.seed = 0; v.rng = { ...s.rng }; for (const k in v.rng) v.rng[k as keyof SimState['rng']] = 0;
  v.scenario = { id: s.scenario.id, vars: {}, fired: [], coach: s.scenario.coach };
  // Which actor a tasking means is the truth. The contact and the place are what the message said.
  v.taskings = s.taskings.map((k) => ({ ...k, target: null }));
  return v;
}
