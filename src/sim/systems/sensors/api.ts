import type { Contact, SimState } from '../../types.ts';

/** The track that stands for a true object, if the player has one. */
export function bestTrackFor(_s: SimState, _truth: { kind: 'actor' | 'drone' | 'projectile'; id: number }): Contact | null { return null; }
