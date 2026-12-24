import type { EventKind } from '../../sim/types.ts';
import type { Cue } from '../ui/cue.ts';
import type { VoiceName } from './synth.ts';

/** Where a sound lives: `deck` is heard through the bridge structure, `room` and `radio` are beside the player. */
export type Bus = 'deck' | 'room' | 'radio';
export interface Note { voice: VoiceName; bus: Bus; gain: number; /** Seconds after the event. */ after?: number; /** Still played at 2x and 4x. */ fast?: boolean; /** Shortest real time between two of these. */ gap?: number }

/** One entry per moment, in the order the player hears it. Bells are not here: the alarm in src/game decides when they ring. The launch and landing follow ui-spec section 4. */
export const SCORE: Partial<Record<EventKind, Note[]>> = {
  catTension: [{ voice: 'relay', bus: 'room', gain: 0.6 }],
  catFire: [{ voice: 'thump', bus: 'deck', gain: 1, fast: true }, { voice: 'boom', bus: 'room', gain: 0.55, after: 0.1 }],
  catEnd: [{ voice: 'knock', bus: 'deck', gain: 0.95 }],
  touch: [{ voice: 'bark', bus: 'deck', gain: 1.5, fast: true }], hardLanding: [{ voice: 'knock', bus: 'deck', gain: 1, after: 0.03 }, { voice: 'boom', bus: 'room', gain: 0.5, after: 0.05 }],
  wire: [{ voice: 'groan', bus: 'deck', gain: 1.3 }], stopped: [{ voice: 'twang', bus: 'deck', gain: 1.3, fast: true }], bolter: [{ voice: 'scrape', bus: 'deck', gain: 0.8 }, { voice: 'surge', bus: 'deck', gain: 0.9, after: 0.25 }], waveOff: [{ voice: 'surge', bus: 'deck', gain: 0.8 }],
  crash: [{ voice: 'crash', bus: 'deck', gain: 1.1, after: 0.15, fast: true }], ditch: [{ voice: 'blast', bus: 'deck', gain: 0.4 }],
  couple: [{ voice: 'couple', bus: 'deck', gain: 0.6, gap: 0.12 }], uncouple: [{ voice: 'uncouple', bus: 'deck', gain: 0.6, gap: 0.12 }], liftStart: [{ voice: 'clunk', bus: 'deck', gain: 0.5 }], liftStop: [{ voice: 'clunk', bus: 'deck', gain: 0.85 }], fold: [{ voice: 'servo', bus: 'deck', gain: 0.6, gap: 0.3 }],
  chargeStart: [{ voice: 'contactor', bus: 'deck', gain: 0.5, gap: 0.3 }], chargeDone: [{ voice: 'relay', bus: 'room', gain: 0.35, gap: 0.5 }], jobDone: [{ voice: 'relay', bus: 'room', gain: 0.35, gap: 0.5 }],
  power: [{ voice: 'relay', bus: 'room', gain: 0.9, gap: 0.4 }], scram: [{ voice: 'clunk', bus: 'room', gain: 0.9, gap: 4 }],
  gun: [{ voice: 'gun', bus: 'deck', gain: 0.6, gap: 0.5 }], laser: [{ voice: 'contactor', bus: 'deck', gain: 0.9, gap: 0.4 }], launchSam: [{ voice: 'whoosh', bus: 'deck', gain: 0.8, gap: 0.2 }], salvo: [{ voice: 'whoosh', bus: 'deck', gain: 0.8, gap: 0.2 }], seeker: [{ voice: 'whoosh', bus: 'deck', gain: 0.5, gap: 0.3 }], rail: [{ voice: 'crack', bus: 'deck', gain: 1 }], decoy: [{ voice: 'whoosh', bus: 'deck', gain: 0.35, gap: 0.4 }],
  hit: [{ voice: 'blast', bus: 'deck', gain: 0.5, gap: 0.2 }], kill: [{ voice: 'blast', bus: 'deck', gain: 0.6, gap: 0.2 }], intercept: [{ voice: 'blast', bus: 'deck', gain: 0.55, gap: 0.2 }], explosion: [{ voice: 'blast', bus: 'deck', gain: 0.9, gap: 0.2, fast: true }], shipHit: [{ voice: 'hull', bus: 'room', gain: 1, fast: true }],
  fire: [{ voice: 'whoosh', bus: 'deck', gain: 0.3, gap: 2 }], flood: [{ voice: 'rush', bus: 'deck', gain: 1.6, gap: 2 }], door: [{ voice: 'clunk', bus: 'deck', gain: 0.35, gap: 0.3 }], contact: [{ voice: 'relay', bus: 'room', gain: 0.5, gap: 1 }], tasking: [{ voice: 'bell', bus: 'room', gain: 0.8, gap: 1 }], taskDone: [{ voice: 'bell', bus: 'room', gain: 0.6, gap: 1 }], outcome: [{ voice: 'horn', bus: 'deck', gain: 1 }],
};
/** The table under the player's hands. */
export const TOUCH: Record<Cue, [VoiceName, number]> = { order: ['latch', 0.8], refused: ['tap', 1], select: ['tick', 1.7], lift: ['pick', 1.9], snap: ['snap', 0.6], drop: ['drop', 0.8], tap: ['press', 0.7], open: ['slide', 2], layer: ['slide', 2.6], clock: ['press', 1], undo: ['undo', 1], detent: ['tick', 1.3], press: ['press', 0.8], notch: ['snap', 1.4], coach: ['tick', 1] };

/** The same moments when they happen under the flight deck: no crack, only what the steel carries up. */
export const BELOW: Partial<Record<EventKind, Note[]>> = {
  explosion: [{ voice: 'below', bus: 'room', gain: 1, gap: 0.2, fast: true }], shipHit: [{ voice: 'below', bus: 'room', gain: 1, gap: 0.2, fast: true }, { voice: 'hull', bus: 'room', gain: 0.45, after: 0.06 }], fire: [], crash: [{ voice: 'below', bus: 'room', gain: 0.7, after: 0.15, fast: true }, { voice: 'crash', bus: 'deck', gain: 0.35, after: 0.15 }],
};
/** What to play for an event at this clock speed. Sped up, only the thump, the bark and the twang survive. */
export function notesFor(kind: EventKind, speed: number, below = false): Note[] { const n = (below ? BELOW[kind] : undefined) ?? SCORE[kind] ?? []; return speed > 1 ? n.filter((x) => x.fast) : n; }

/** Capacitor whine for a launch under tension: 0 to 1 loudness and pitch. It cuts out just before the shot. */
export function whine(phaseT: number, tension: number): { gain: number; hz: number } {
  const u = phaseT / tension; if (u <= 0.02 || u >= 0.93) return { gain: 0, hz: u >= 0.93 ? 620 : 180 }; const k = Math.pow(u / 0.93, 1.6); return { gain: 0.25 + 0.75 * k, hz: 180 + 440 * k };
}
/** Second lineup tone against the first, as a ratio: 1 on the centreline, a fourth apart when badly off. */
export const lineup = (off: number): number => 1 + Math.min(1 / 3, Math.pow(Math.abs(off) / 14, 0.8) / 3);
