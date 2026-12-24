import type { RngStream, SimState } from '../types.ts';

const STREAMS: RngStream[] = ['env', 'flight', 'combat', 'damage', 'crew', 'director', 'misc'];

function mix(h: number): number {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return (h ^ (h >>> 16)) >>> 0;
}

export function seedStreams(seed: number): Record<RngStream, number> {
  const out = {} as Record<RngStream, number>;
  STREAMS.forEach((s, i) => { out[s] = mix((seed >>> 0) + Math.imul(i + 1, 0x9e3779b9)); });
  return out;
}

/** Next random number in [0, 1) from one stream (mulberry32). Mutates the state. */
export function rnd(state: SimState, stream: RngStream): number {
  const a = (state.rng[stream] = (state.rng[stream] + 0x6d2b79f5) >>> 0);
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export function rndRange(state: SimState, stream: RngStream, a: number, b: number): number { return a + (b - a) * rnd(state, stream); }
export function rndInt(state: SimState, stream: RngStream, n: number): number { return Math.floor(rnd(state, stream) * n); }
export function chance(state: SimState, stream: RngStream, p: number): boolean { return rnd(state, stream) < p; }
export function pick<T>(state: SimState, stream: RngStream, xs: readonly T[]): T { return xs[rndInt(state, stream, xs.length)]!; }
/** Roughly normal, mean 0, deviation 1. */
export function gauss(state: SimState, stream: RngStream): number {
  let s = 0; for (let i = 0; i < 6; i++) s += rnd(state, stream); return (s - 3) * 1.4142135623730951;
}
/** Stateless hash noise in [0, 1), for per-object variation without touching a stream. */
export function hash01(a: number, b = 0): number { return mix(Math.imul(a | 0, 0x9e3779b9) ^ Math.imul((b | 0) + 0x51ed27, 0x2545f491)) / 4294967296; }

/**
 * Stateless roll in [0, 1) for one entity's nth event, so one more drone on the ship does not
 * reshuffle everyone else's luck. Use for landings, hits and seeker weave.
 */
export function roll(seed: number, stream: RngStream, entity: number, n: number): number {
  return mix(mix((seed >>> 0) ^ Math.imul(STREAMS.indexOf(stream) + 11, 0x9e3779b9)) ^ mix(Math.imul(entity | 0, 0x2545f491) + Math.imul(n | 0, 0x51ed270b))) / 4294967296;
}
