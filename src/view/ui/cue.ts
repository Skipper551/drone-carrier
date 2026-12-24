/** Small interface noises. The audio view listens; nothing else may depend on them. */
export type Cue = 'order' | 'refused' | 'select' | 'lift' | 'snap' | 'drop' | 'tap' | 'open' | 'layer' | 'clock' | 'undo' | 'detent' | 'press' | 'notch' | 'coach';
const ears = new Set<(c: Cue, strength: number) => void>();
export function onCue(f: (c: Cue, strength: number) => void): () => void { ears.add(f); return () => { ears.delete(f); }; }
export function cue(c: Cue, strength = 1): void { for (const f of ears) f(c, strength); }
