import type { Alarm } from '../../game/alarm.ts';
import { compDef, type SimState } from '../../sim/index.ts';
import type { Synth } from './synth.ts';

const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v)), DEG = Math.PI / 180;

/** How loud each kind of trouble is, 0 to 1. A deck fire is outside the glass, the rest comes up through the steel. */
export function loudness(s: Readonly<SimState>): { deckFire: number; belowFire: number; water: number; pumps: number } {
  let deckFire = 0, belowFire = 0, inflow = 0, wet = 0;
  for (const c of s.comps) { const lv = compDef(c.id).level; if (lv === 0) deckFire = Math.max(deckFire, c.fire); else belowFire += c.fire; if (c.water < 0.95) inflow += c.breach; if (lv === 2) wet += c.water; }
  return { deckFire: clamp(deckFire * 1.3, 0, 1), belowFire: clamp(belowFire * 0.5, 0, 1), water: clamp(Math.sqrt(inflow * 60), 0, 1), pumps: wet > 0.02 ? clamp(s.damage.pumps, 0, 1) : 0 };
}
/** Seconds between two groans of the hull, null when she is not working hard enough to complain. Degrees, and degrees per second. */
export function groanEvery(list: number, rate: number): number | null { const l = Math.abs(list), r = Math.abs(rate); return l < 2.5 && r < 0.04 ? null : clamp(30 - 1.7 * l - 90 * r, 5, 30); }
/** How long the ears are gone after a blow of this strength, seconds. Small ones only shake the cups. */
export const deafFor = (k: number): number => (k < 0.55 ? 0 : clamp(0.7 + k * 0.9, 1.2, 2.8));

interface Loop { gain: GainNode; filter: BiquadFilterNode }
/** Fire, water, pumps, the hull and the alarm bell. */
export class DamageSound {
  private fire: Loop; private under: Loop; private water: Loop; private pump: GainNode; private bell: GainNode; private rings = false; private next = 0; private strokes = 0; private list = 0; private rate = 0; private groan = 0; private deaf = 0;
  /** `outside` passes through the glass, `room` is the steel around the player, `clear` is never muffled. */
  constructor(private c: AudioContext, private synth: Synth, outside: AudioNode, private room: AudioNode, clear: AudioNode, private play: (v: 'trill' | 'strain' | 'relay' | 'ears', out: AudioNode, gain: number, pan: number, after: number) => void) {
    const gain = (v: number, to: AudioNode | AudioParam): GainNode => { const g = c.createGain(); g.gain.value = v; if (to instanceof AudioParam) g.connect(to); else g.connect(to); return g; };
    const loop = (src: AudioNode, type: BiquadFilterType, f: number, q: number, to: AudioNode): Loop => { const g = gain(0, to), filter = c.createBiquadFilter(); filter.type = type; filter.frequency.value = f; filter.Q.value = q; src.connect(filter).connect(g); return { gain: g, filter }; };
    const crackle = synth.crackle(), roar = synth.loop(true), wash = synth.loop(false); this.fire = loop(crackle, 'highpass', 500, 0.3, outside); roar.connect(this.fire.filter); this.under = loop(crackle, 'lowpass', 380, 0.6, room); roar.connect(this.under.filter); this.water = loop(wash, 'bandpass', 430, 0.7, room); this.bell = gain(1, clear);
    // A piston pump: a low hum that swells three times a second.
    this.pump = gain(0, room); const chug = gain(0.6, this.pump), beat = c.createOscillator(), depth = gain(0.4, chug.gain); beat.frequency.value = 2.9; beat.connect(depth); beat.start(); for (const [w, f, k] of [['triangle', 49, 1], ['sine', 98.6, 0.6], ['sawtooth', 24.6, 0.35]] as const) { const o = c.createOscillator(), g = gain(k, chug); o.type = w; o.frequency.value = f; o.connect(g); o.start(); }
  }
  private to(p: AudioParam, v: number, tau: number): void { p.setTargetAtTime(v, this.c.currentTime, tau); }
  /** After a big blow: a held breath, a faint ring in the ears, and only then the bell. Returns how long. */
  blow(k: number): number { const d = deafFor(k); if (d > 0) { this.deaf = Math.max(this.deaf, this.c.currentTime + d); this.play('ears', this.bell, clamp(k, 0.5, 1.5), 0, 0.35); } return d; }

  update(s: Readonly<SimState>, alarm: Alarm, dt: number, paused: boolean, out: number): void {
    const now = this.c.currentTime, l = loudness(s), run = paused ? 0.25 : 1, sway = 1 + 0.25 * Math.sin(now * 0.9) + 0.15 * Math.sin(now * 2.3);
    this.to(this.fire.gain.gain, 0.34 * l.deckFire * out * run, 0.4); this.to(this.under.gain.gain, 0.14 * l.belowFire * run, 0.6); this.to(this.water.gain.gain, 0.075 * l.water * sway * run, 0.3); this.to(this.water.filter.frequency, 360 + 160 * l.water * sway, 0.3); this.to(this.pump.gain, paused ? 0 : 0.06 * l.pumps, 0.7);
    // She groans when she leans, more often the further and the faster.
    const lean = s.ship.list / DEG; if (dt > 0 && !paused) this.rate += (clamp((lean - this.list) / dt, -1, 1) - this.rate) * Math.min(1, dt / 2); this.list = lean; const every = s.damage.doom ? 3.5 : groanEvery(lean, this.rate);
    if (every === null || paused) this.groan = Math.max(this.groan, now + 2); else { this.groan = Math.min(this.groan, now + every * 1.4); if (now >= this.groan) { this.play('strain', this.room, clamp(0.35 + Math.abs(lean) * 0.05, 0.35, 1.1), Math.sin(now * 7) * 0.5, 0); this.groan = now + every * (0.7 + 0.6 * Math.random()); } }
    if (alarm.ringing !== this.rings) { this.rings = alarm.ringing; this.bell.gain.cancelScheduledValues(now); this.to(this.bell.gain, this.rings ? 1 : 0, this.rings ? 0.005 : 0.05); this.next = now; this.strokes = 0; if (!this.rings) this.play('relay', this.room, 0.4, 0, 0); }
    if (this.rings && !paused && now >= this.next && now >= this.deaf) { this.play('trill', this.bell, this.strokes === 0 ? 1.9 : 1.15, 0, 0); this.strokes++; this.next = now + (alarm.grave ? 1.05 : 1.75); }
  }
}
