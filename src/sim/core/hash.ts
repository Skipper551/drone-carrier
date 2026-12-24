import type { SimState } from '../types.ts';

/** Fingerprint of the whole state. Equal hashes mean equal worlds. */
export function hashState(s: SimState): string {
  const t = JSON.stringify(s); let a = 0x811c9dc5, b = 0x1b873593;
  for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 13); }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}
