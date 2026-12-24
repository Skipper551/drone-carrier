import type { Game } from '../../game/game.ts';
import type { AudioView } from '../contracts.ts';

/** Silent for now. */
export function createAudio(_game: Game): AudioView { return { update() { /* nothing yet */ }, unlock() { /* nothing yet */ } }; }
