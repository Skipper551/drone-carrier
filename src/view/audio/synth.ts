/**
 * All sound is made here from oscillators and noise. No samples to load, nothing to license.
 * Works on any audio context, so the voices can also be rendered offline and measured.
 */
export interface NoiseShape { type?: BiquadFilterType; f0: number; f1?: number; q?: number; gain: number; attack?: number; pan?: number; brown?: boolean }
export interface ToneShape { wave?: OscillatorType; f0: number; f1?: number; gain: number; attack?: number; pan?: number; hold?: number }

export class Synth {
  private white: AudioBuffer; private brown: AudioBuffer;
  constructor(readonly ctx: BaseAudioContext) {
    const n = ctx.sampleRate * 3, make = (): AudioBuffer => ctx.createBuffer(1, n, ctx.sampleRate); this.white = make(); this.brown = make();
    const w = this.white.getChannelData(0), b = this.brown.getChannelData(0); let low = 0, peak = 0; for (let i = 0; i < n; i++) { w[i] = Math.random() * 2 - 1; low = low * 0.985 + w[i]! * 0.06; b[i] = low; }
    // Fade the ends into each other so the loop has no click.
    const x = Math.floor(ctx.sampleRate * 0.05); for (const d of [w, b]) for (let i = 0; i < x; i++) { const k = i / x; d[i] = d[i]! * k + d[n - x + i]! * (1 - k); } for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(b[i]!)); for (let i = 0; i < n; i++) b[i] = b[i]! / peak;
  }
  /** An endless noise source for wind, sea and machinery. */
  loop(brown: boolean): AudioBufferSourceNode { const s = this.ctx.createBufferSource(); s.buffer = brown ? this.brown : this.white; s.loop = true; s.loopEnd = 2.95; s.start(); return s; }

  /** Burning: sparse sharp pops, each dying in a few thousandths of a second. */
  crackle(): AudioBufferSourceNode {
    const sr = this.ctx.sampleRate, n = sr * 3, b = this.ctx.createBuffer(1, n, sr), d = b.getChannelData(0); for (let i = 0; i < 170; i++) { const at = Math.floor(Math.random() * (n - 900)), k = Math.pow(Math.random(), 3) * 0.95 + 0.05, len = 60 + Math.random() * 700; for (let j = 0; j < len; j++) d[at + j] = d[at + j]! + (Math.random() * 2 - 1) * k * Math.exp((-5 * j) / len); }
    const s = this.ctx.createBufferSource(); s.buffer = b; s.loop = true; s.start(); return s;
  }

  private envelope(out: AudioNode, t: number, dur: number, gain: number, attack: number, pan: number, hold = 0): GainNode {
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(gain, 0.0002), t + attack); if (hold > 0) g.gain.setValueAtTime(Math.max(gain, 0.0002), t + attack + hold); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    if (pan) { const p = this.ctx.createStereoPanner(); p.pan.value = Math.max(-0.85, Math.min(0.85, pan)); g.connect(p).connect(out); } else g.connect(out); return g;
  }
  noise(out: AudioNode, t: number, dur: number, o: NoiseShape): void {
    const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(); s.buffer = o.brown ? this.brown : this.white; s.loop = true; s.loopEnd = 2.95; f.type = o.type ?? 'bandpass'; f.Q.value = o.q ?? 1; f.frequency.setValueAtTime(o.f0, t); if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + dur);
    s.connect(f).connect(this.envelope(out, t, dur, o.gain, o.attack ?? 0.002, o.pan ?? 0)); s.start(t, Math.random() * 2); s.stop(t + dur + 0.02);
  }
  tone(out: AudioNode, t: number, dur: number, o: ToneShape): void {
    const s = this.ctx.createOscillator(); s.type = o.wave ?? 'sine'; s.frequency.setValueAtTime(o.f0, t); if (o.f1) s.frequency.exponentialRampToValueAtTime(o.f1, t + dur); s.connect(this.envelope(out, t, dur, o.gain, o.attack ?? 0.002, o.pan ?? 0, o.hold)); s.start(t); s.stop(t + dur + 0.02);
  }
  /** Struck metal: partials that are not in tune with each other, higher ones dying first. */
  metal(out: AudioNode, t: number, dur: number, f: number, gain: number, pan = 0): void { [1, 1.52, 2.31, 3.17, 4.43].forEach((k, i) => this.tone(out, t, dur / (1 + i * 0.55), { f0: f * k, gain: gain / (1 + i * 0.8), pan })); }
}

/** Every one-shot, by name. `m` is strength, `p` is left to right. Start times are seconds on the context clock. */
export type VoiceName = 'latch' | 'tap' | 'tick' | 'press' | 'slide' | 'undo' | 'pick' | 'drop' | 'snap' | 'squelch' | 'thump' | 'boom' | 'knock' | 'ratchet' | 'bark' | 'groan' | 'twang' | 'surge' | 'scrape' | 'crash' | 'couple' | 'uncouple' | 'clunk' | 'servo' | 'contactor' | 'relay' | 'bell' | 'alarm' | 'gun' | 'whoosh' | 'crack' | 'blast' | 'hull' | 'rush' | 'horn' | 'trill' | 'strain' | 'below' | 'clatter' | 'ears';
type Voice = (s: Synth, o: AudioNode, t: number, m: number, p: number) => void;

export const VOICES: Record<VoiceName, Voice> = {
  // The table.
  latch(s, o, t, m) { s.noise(o, t, 0.022, { f0: 2600, q: 1.2, gain: 0.34 * m }); s.metal(o, t, 0.07, 640, 0.09 * m); s.noise(o, t + 0.045, 0.05, { f0: 900, q: 1.5, gain: 0.4 * m }); s.tone(o, t + 0.045, 0.09, { f0: 170, f1: 95, gain: 0.32 * m }); },
  tap(s, o, t, m) { for (const d of [0, 0.085]) { s.tone(o, t + d, 0.07, { f0: 150, f1: 96, gain: 0.34 * m }); s.noise(o, t + d, 0.03, { type: 'lowpass', f0: 520, gain: 0.3 * m }); } },
  tick(s, o, t, m) { s.noise(o, t, 0.014, { f0: 3400, q: 2, gain: 0.2 * m }); s.tone(o, t, 0.018, { f0: 1150, gain: 0.05 * m }); },
  press(s, o, t, m) { s.noise(o, t, 0.02, { f0: 1700, q: 1.4, gain: 0.26 * m }); s.tone(o, t, 0.045, { f0: 240, f1: 150, gain: 0.14 * m }); },
  slide(s, o, t, m) { s.noise(o, t, 0.13, { f0: 700, f1: 1500, q: 0.9, gain: 0.12 * m, attack: 0.03 }); },
  undo(s, o, t, m) { s.noise(o, t, 0.1, { f0: 1600, f1: 600, q: 0.9, gain: 0.13 * m, attack: 0.02 }); s.tone(o, t + 0.08, 0.05, { f0: 170, f1: 110, gain: 0.2 * m }); },
  pick(s, o, t, m) { s.noise(o, t, 0.03, { f0: 1300, q: 1.1, gain: 0.2 * m }); s.noise(o, t + 0.02, 0.09, { f0: 500, f1: 900, q: 0.8, gain: 0.1 * m, attack: 0.03 }); },
  drop(s, o, t, m) { s.tone(o, t, 0.1, { f0: 145, f1: 80, gain: 0.42 * m }); s.noise(o, t, 0.035, { f0: 1000, q: 0.9, gain: 0.3 * m }); },
  snap(s, o, t, m) { s.noise(o, t, 0.012, { f0: 2200, q: 2, gain: 0.2 * m }); s.tone(o, t, 0.03, { f0: 420, f1: 300, gain: 0.09 * m }); },
  squelch(s, o, t, m) { s.noise(o, t, 0.035, { f0: 2300, q: 0.7, gain: 0.11 * m }); s.noise(o, t + 0.03, 0.16, { f0: 1500, q: 0.9, gain: 0.045 * m, attack: 0.02 }); s.noise(o, t + 0.19, 0.03, { f0: 2000, q: 0.7, gain: 0.09 * m }); },
  // Launch.
  thump(s, o, t, m, p) { s.tone(o, t, 0.55, { f0: 92, f1: 34, gain: 0.95 * m, pan: p * 0.4 }); s.tone(o, t, 0.12, { wave: 'triangle', f0: 190, f1: 60, gain: 0.4 * m, pan: p * 0.4 }); s.noise(o, t, 0.16, { type: 'lowpass', f0: 1300, f1: 180, gain: 0.55 * m, pan: p }); s.noise(o, t + 0.02, 1.5, { f0: 1700, f1: 500, q: 0.6, gain: 0.16 * m, attack: 0.06, pan: p }); },
  boom(s, o, t, m, p) { s.tone(o, t, 0.9, { f0: 58, f1: 29, gain: 0.7 * m, attack: 0.012, pan: p * 0.3 }); s.noise(o, t, 0.7, { type: 'lowpass', f0: 240, f1: 70, gain: 0.5 * m, brown: true, pan: p * 0.3 }); for (let i = 0; i < 6; i++) s.noise(o, t + 0.03 + i * 0.034, 0.028, { f0: 340, q: 5, gain: 0.12 * m / (1 + i * 0.5) }); },
  knock(s, o, t, m, p) { s.tone(o, t, 0.16, { f0: 135, f1: 62, gain: 0.8 * m, pan: p }); s.noise(o, t, 0.045, { f0: 1100, q: 0.8, gain: 0.6 * m, pan: p }); s.metal(o, t, 0.5, 212, 0.13 * m, p); },
  ratchet(s, o, t, m, p) { for (let i = 0; i < 34; i++) { const at = t + i * 0.085 + (i % 3) * 0.002, k = m * (0.8 + 0.2 * Math.sin(i * 1.7)); s.noise(o, at, 0.018, { f0: 1500, q: 2.4, gain: 0.13 * k, pan: p }); s.tone(o, at, 0.025, { f0: 300, f1: 210, gain: 0.05 * k, pan: p }); } VOICES.knock(s, o, t + 34 * 0.085, 0.22 * m, p); },
  // Landing.
  bark(s, o, t, m, p) { for (const [d, k] of [[0, 1], [0.055, 0.8], [0.42, 0.35]] as const) { s.noise(o, t + d, 0.2, { f0: 1250, f1: 520, q: 1.7, gain: 0.62 * m * k, pan: p }); s.tone(o, t + d, 0.13, { wave: 'sawtooth', f0: 760, f1: 430, gain: 0.13 * m * k, pan: p }); s.tone(o, t + d, 0.15, { f0: 118, f1: 60, gain: 0.6 * m * k, pan: p }); } },
  groan(s, o, t, m, p) { const c = s.ctx, d = 1.9, g = c.createGain(), f = c.createBiquadFilter(), pan = c.createStereoPanner(); f.type = 'bandpass'; f.Q.value = 3.2; f.frequency.setValueAtTime(190, t); f.frequency.exponentialRampToValueAtTime(560, t + d); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.4 * m, t + 0.22); g.gain.setValueAtTime(0.4 * m, t + d * 0.75); g.gain.exponentialRampToValueAtTime(0.0001, t + d); pan.pan.value = p; for (const [k, a] of [[1, 1], [1.013, 0.8], [2.02, 0.35]] as const) { const q = c.createOscillator(), a1 = c.createGain(); q.type = 'sawtooth'; q.frequency.setValueAtTime(52 * k, t); q.frequency.exponentialRampToValueAtTime(128 * k, t + d); a1.gain.value = a; q.connect(a1).connect(f); q.start(t); q.stop(t + d + 0.02); } f.connect(g).connect(pan).connect(o); s.noise(o, t, d, { f0: 300, f1: 900, q: 2, gain: 0.16 * m, attack: 0.2, pan: p }); },
  twang(s, o, t, m, p) { [1, 2.01, 3.04, 4.1, 5.22, 6.4].forEach((k, i) => s.tone(o, t, 1.35 / (1 + i * 0.5), { wave: i ? 'sine' : 'triangle', f0: 98 * k * 1.06, f1: 92 * k, gain: (0.42 * m) / (1 + i * 0.75), pan: p })); s.noise(o, t, 0.05, { f0: 1900, q: 1, gain: 0.32 * m, pan: p }); for (let i = 0; i < 5; i++) s.noise(o, t + 0.12 + i * 0.09, 0.05, { f0: 700, q: 2, gain: 0.12 * m / (1 + i), pan: p }); },
  surge(s, o, t, m, p) { s.tone(o, t, 3.2, { wave: 'sawtooth', f0: 92, f1: 176, gain: 0.13 * m, attack: 0.5, pan: p }); s.tone(o, t, 3.2, { wave: 'sawtooth', f0: 93.5, f1: 179, gain: 0.11 * m, attack: 0.5, pan: p }); s.noise(o, t, 3.0, { f0: 500, f1: 1300, q: 0.8, gain: 0.2 * m, attack: 0.5, pan: p }); },
  scrape(s, o, t, m, p) { s.noise(o, t, 0.9, { f0: 1700, f1: 1000, q: 1.6, gain: 0.5 * m, attack: 0.01, pan: p }); s.metal(o, t, 0.8, 590, 0.07 * m, p); },
  crash(s, o, t, m, p) { s.tone(o, t, 0.9, { f0: 84, f1: 26, gain: 1.0 * m, pan: p * 0.4 }); s.noise(o, t, 0.5, { type: 'lowpass', f0: 3600, f1: 220, gain: 0.9 * m, pan: p }); s.metal(o, t + 0.01, 1.6, 173, 0.24 * m, p); s.metal(o, t + 0.07, 1.1, 291, 0.16 * m, p); for (let i = 0; i < 12; i++) { const d = 0.25 + i * 0.1 + Math.random() * 0.12; s.metal(o, t + d, 0.22, 500 + Math.random() * 1300, 0.08 * m / (1 + i * 0.2), p); s.noise(o, t + d, 0.05, { f0: 2400, q: 1.4, gain: 0.14 * m / (1 + i * 0.2), pan: p }); } },
  // Deck.
  couple(s, o, t, m, p) { s.metal(o, t, 0.12, 880, 0.1 * m, p); s.noise(o, t, 0.02, { f0: 2500, q: 1.5, gain: 0.3 * m, pan: p }); s.noise(o, t + 0.07, 0.03, { f0: 1300, q: 1.4, gain: 0.34 * m, pan: p }); },
  uncouple(s, o, t, m, p) { s.noise(o, t, 0.03, { f0: 1500, q: 1.4, gain: 0.26 * m, pan: p }); s.metal(o, t + 0.02, 0.1, 700, 0.06 * m, p); },
  clunk(s, o, t, m, p) { s.tone(o, t, 0.24, { f0: 98, f1: 48, gain: 0.62 * m, pan: p }); s.noise(o, t, 0.07, { f0: 650, q: 0.8, gain: 0.45 * m, pan: p }); s.metal(o, t, 0.35, 156, 0.09 * m, p); },
  servo(s, o, t, m, p) { s.tone(o, t, 0.95, { wave: 'triangle', f0: 260, f1: 430, gain: 0.1 * m, attack: 0.08, pan: p, hold: 0.6 }); s.noise(o, t, 0.95, { f0: 1500, q: 2, gain: 0.05 * m, attack: 0.08, pan: p }); VOICES.uncouple(s, o, t + 0.95, 0.9 * m, p); },
  contactor(s, o, t, m, p) { s.noise(o, t, 0.02, { f0: 1000, q: 1.4, gain: 0.3 * m, pan: p }); s.tone(o, t, 0.06, { f0: 200, f1: 120, gain: 0.22 * m, pan: p }); s.tone(o, t + 0.02, 0.5, { wave: 'triangle', f0: 100, gain: 0.05 * m, attack: 0.05, pan: p }); },
  relay(s, o, t, m) { s.noise(o, t, 0.012, { f0: 1900, q: 1.3, gain: 0.3 * m }); s.tone(o, t, 0.06, { f0: 230, f1: 120, gain: 0.26 * m }); s.noise(o, t + 0.05, 0.012, { f0: 1500, q: 1.3, gain: 0.18 * m }); },
  // The ship talking to her people: a struck bell and a horn, both a little worn.
  bell(s, o, t, m) { [1, 2.0, 2.76, 5.4].forEach((k, i) => s.tone(o, t, 1.5 / (1 + i * 0.8), { f0: 622 * k, gain: (0.15 * m) / (1 + i * 1.1) })); s.noise(o, t, 0.01, { f0: 3000, q: 1, gain: 0.1 * m }); },
  alarm(s, o, t, m) { for (let i = 0; i < 3; i++) { s.tone(o, t + i * 0.62, 0.44, { wave: 'square', f0: 415, f1: 408, gain: 0.05 * m, attack: 0.02, hold: 0.32 }); s.tone(o, t + i * 0.62, 0.44, { wave: 'sawtooth', f0: 311, f1: 306, gain: 0.05 * m, attack: 0.02, hold: 0.32 }); } },
  horn(s, o, t, m) { for (const f of [98, 123.5, 147]) s.tone(o, t, 2.8, { wave: 'sawtooth', f0: f, gain: 0.06 * m, attack: 0.25, hold: 1.9 }); },
  // Weapons and damage.
  gun(s, o, t, m, p) { for (let i = 0; i < 5; i++) { s.noise(o, t + i * 0.11, 0.09, { type: 'lowpass', f0: 1600, f1: 240, gain: 0.5 * m, pan: p }); s.tone(o, t + i * 0.11, 0.1, { f0: 128, f1: 58, gain: 0.45 * m, pan: p }); } },
  whoosh(s, o, t, m, p) { s.noise(o, t, 2.4, { f0: 500, f1: 1700, q: 0.6, gain: 0.55 * m, attack: 0.05, pan: p }); s.noise(o, t, 2.0, { type: 'lowpass', f0: 260, gain: 0.5 * m, attack: 0.04, brown: true, pan: p }); },
  crack(s, o, t, m, p) { s.noise(o, t, 0.05, { type: 'highpass', f0: 1500, gain: 0.7 * m, pan: p }); s.tone(o, t, 0.35, { f0: 160, f1: 40, gain: 0.7 * m, pan: p }); s.noise(o, t + 0.03, 1.2, { f0: 900, f1: 250, q: 0.6, gain: 0.2 * m, pan: p }); },
  blast(s, o, t, m, p) { s.tone(o, t, 1.2, { f0: 62, f1: 26, gain: 0.8 * m, attack: 0.008, pan: p }); s.noise(o, t, 1.6, { type: 'lowpass', f0: 700, f1: 90, gain: 0.7 * m, brown: true, pan: p }); },
  hull(s, o, t, m, p) { VOICES.blast(s, o, t, 1.15 * m, p * 0.5); s.metal(o, t + 0.02, 2.2, 88, 0.22 * m, p * 0.5); s.noise(o, t + 0.25, 1.4, { f0: 2600, f1: 900, q: 1.2, gain: 0.08 * m, attack: 0.1 }); },
  rush(s, o, t, m, p) { s.noise(o, t, 2.6, { f0: 480, f1: 760, q: 0.6, gain: 0.26 * m, attack: 0.5, pan: p }); },
  // Trouble on board. An electric bell on the bulkhead, the hull working, a blast felt through the feet, a mug on the floor.
  trill(s, o, t, m) { for (let i = 0; i < 13; i++) { const k = m * (0.85 + 0.15 * Math.sin(i * 2.1)); s.tone(o, t + i * 0.058, i === 12 ? 0.7 : 0.13, { f0: 1130, gain: 0.075 * k }); s.tone(o, t + i * 0.058, i === 12 ? 0.45 : 0.09, { f0: 2710, gain: 0.032 * k }); s.noise(o, t + i * 0.058, 0.01, { f0: 3300, q: 1.2, gain: 0.05 * k }); } },
  strain(s, o, t, m, p) { const d = 2.2 + Math.random() * 1.6, f = 58 + Math.random() * 34; for (const [k, a] of [[1, 1], [1.49, 0.5], [2.02, 0.6], [3.07, 0.22]] as const) s.tone(o, t, d, { wave: 'triangle', f0: f * k, f1: f * k * (0.78 + Math.random() * 0.1), gain: 0.13 * m * a, attack: d * 0.4, pan: p }); s.noise(o, t + d * 0.2, d * 0.7, { f0: 260, f1: 170, q: 6, gain: 0.3 * m, attack: d * 0.3, pan: p }); for (let i = 0; i < 4; i++) s.noise(o, t + d * (0.3 + Math.random() * 0.6), 0.04, { f0: 420 + Math.random() * 300, q: 4, gain: 0.16 * m, pan: p }); },
  below(s, o, t, m, p) { s.tone(o, t, 1.5, { f0: 48, f1: 23, gain: 1.05 * m, attack: 0.02, pan: p * 0.4 }); s.noise(o, t, 1.1, { type: 'lowpass', f0: 210, f1: 60, gain: 0.95 * m, attack: 0.015, brown: true, pan: p * 0.4 }); for (let i = 0; i < 9; i++) s.noise(o, t + 0.09 + i * 0.05, 0.035, { f0: 300 + (i % 3) * 90, q: 5, gain: 0.2 * m / (1 + i * 0.35) }); s.metal(o, t + 0.05, 2.4, 71, 0.13 * m, p * 0.4); },
  clatter(s, o, t, m, p) { for (const [d, k] of [[0, 1], [0.11, 0.5], [0.19, 0.3], [0.25, 0.16]] as const) { s.metal(o, t + d, 0.12, 1450 + d * 900, 0.07 * m * k, p); s.noise(o, t + d, 0.03, { f0: 1500, q: 1, gain: 0.3 * m * k, pan: p }); } },
  ears(s, o, t, m) { s.tone(o, t, 3, { f0: 3150, gain: 0.011 * m, attack: 0.25 }); s.tone(o, t, 2.6, { f0: 3171, gain: 0.008 * m, attack: 0.3 }); },
};
