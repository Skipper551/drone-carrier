import type { Game } from '../../game/game.ts';
import { DT, q, type Drone, type SimState } from '../../sim/index.ts';
import { worldToShip } from '../../sim/core/math.ts';
import { AIR } from '../../sim/data/flight.ts';
import { CATS, STRIP } from '../../sim/data/layout.ts';
import type { AudioView, Frame } from '../contracts.ts';
import { onClatter } from '../bridge/loose.ts';
import { ROOM } from '../bridge/plan.ts';
import { onCue } from '../ui/cue.ts';
import { DamageSound } from './damage.ts';
import { lineup, notesFor, TOUCH, whine, type Bus } from './score.ts';
import { Synth, VOICES, type VoiceName } from './synth.ts';

const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v)), lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const SL = Math.hypot(STRIP.to.x - STRIP.from.x, STRIP.to.y - STRIP.from.y), UX = (STRIP.to.x - STRIP.from.x) / SL, UY = (STRIP.to.y - STRIP.from.y) / SL;
/** An endless source with a loudness that follows the state. */
interface Bed { gain: GainNode; pan?: StereoPannerNode; osc: OscillatorNode[]; filter?: BiquadFilterNode }

/** The mix. Everything is driven by the state and its events; it never changes them. */
class Audio implements AudioView {
  private ctx: AudioContext | null = null; private s!: Synth; private master!: GainNode; private bus!: Record<Bus | 'touch', GainNode>; private muffle!: BiquadFilterNode; private hush!: GainNode; private duck!: GainNode; private bed!: Record<'engine' | 'sea' | 'wind' | 'rain' | 'vent' | 'whine' | 'tones' | 'lift' | 'motor', Bed>;
  private seen = -1; private reports = -1; private last = new Map<string, number>(); private resetting = new Set<string>(); private view = 0; private open = 0; private life = 1; private paused = false; private squelchAt = 0; private harm!: DamageSound;

  constructor(private game: Game) { onCue((c, k) => { const [v, g] = TOUCH[c]; this.play(v, 'touch', g * clamp(k, 0.3, 1.4), 0, 0); }); onClatter((k, x) => this.play('clatter', 'room', 0.25 + 0.75 * k, clamp(x / 5, -0.7, 0.7), 0)); document.addEventListener('visibilitychange', () => { if (this.ctx) void (document.hidden ? this.ctx.suspend() : this.ctx.resume()); }); }

  /** Browsers only allow sound after the first press. */
  unlock(): void { if (!this.ctx) { try { this.build(new AudioContext({ latencyHint: 'interactive' })); } catch { return; } } if (this.ctx!.state === 'suspended' && !document.hidden) void this.ctx!.resume(); }

  private build(c: AudioContext): void {
    this.ctx = c; this.s = new Synth(c); const gain = (v: number, to: AudioNode): GainNode => { const g = c.createGain(); g.gain.value = v; g.connect(to); return g; };
    const press = c.createDynamicsCompressor(); press.threshold.value = -14; press.knee.value = 10; press.ratio.value = 5; press.attack.value = 0.003; press.release.value = 0.18; press.connect(c.destination); this.master = gain(0, press);
    // Everything outside comes through a steel wall and double glass, and stops for a crash.
    this.hush = gain(1, this.master); this.muffle = c.createBiquadFilter(); this.muffle.type = 'lowpass'; this.muffle.Q.value = 0.4; this.muffle.frequency.value = 1200; this.muffle.connect(this.hush); this.duck = gain(1, this.muffle);
    this.bus = { deck: gain(1, this.muffle), room: gain(1, this.hush), radio: gain(0.9, this.master), touch: gain(0.75, this.master) }; const synth = this.s;
    const hum = (freqs: [OscillatorType, number][], out: AudioNode, cut?: number): Bed => { const g = gain(0, out), pan = c.createStereoPanner(); pan.connect(g); let to: AudioNode = pan, filter: BiquadFilterNode | undefined; if (cut) { filter = c.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = cut; filter.connect(pan); to = filter; } const osc = freqs.map(([w, f]) => { const o = c.createOscillator(); o.type = w; o.frequency.value = f; o.connect(to); o.start(); return o; }); return { gain: g, pan, osc, ...(filter ? { filter } : {}) }; };
    const air = (brown: boolean, type: BiquadFilterType, f: number, Q: number, out: AudioNode): Bed => { const g = gain(0, out), filter = c.createBiquadFilter(); filter.type = type; filter.frequency.value = f; filter.Q.value = Q; synth.loop(brown).connect(filter).connect(g); return { gain: g, osc: [], filter }; };
    this.bed = { engine: hum([['triangle', 41], ['sine', 61.7], ['sawtooth', 27.4]], this.hush, 150), sea: air(true, 'lowpass', 420, 0.3, this.duck), wind: air(false, 'bandpass', 420, 0.9, this.duck), rain: air(false, 'highpass', 2600, 0.3, this.hush), vent: air(false, 'bandpass', 240, 0.5, this.hush), whine: hum([['triangle', 180], ['triangle', 181]], this.bus.deck), tones: hum([['sine', 392], ['sine', 392]], this.bus.radio), lift: hum([['sawtooth', 73], ['triangle', 147.5]], this.duck, 420), motor: hum([['sawtooth', 88], ['sawtooth', 89.4]], this.bus.deck, 900) };
    this.harm = new DamageSound(c, synth, this.duck, this.hush, this.master, (v, out, k, pan, after) => { if (c.state === 'running' && !this.game.settings.muted) VOICES[v](synth, out, c.currentTime + 0.004 + after, k, pan); });
  }

  private play(v: VoiceName, bus: Bus | 'touch', gain: number, pan: number, after: number): void { const c = this.ctx; if (!c || c.state !== 'running' || this.game.settings.muted) return; VOICES[v](this.s, this.bus[bus], c.currentTime + 0.004 + after, gain, pan); }
  /** Glide a parameter without stepping. */
  private to(p: AudioParam, v: number, tau = 0.08): void { p.setTargetAtTime(v, this.ctx!.currentTime, tau); }

  update(f: Frame): void {
    const s = f.game.state; if (this.seen < 0 || this.seen > s.eventSeq) { this.seen = s.eventSeq; this.reports = s.reports.length ? s.reports[s.reports.length - 1]!.id : 0; }
    const c = this.ctx; if (!c || c.state !== 'running') { this.seen = s.eventSeq; return; }
    const g = f.game, look = f.lookUp, atGlass = Math.max(g.ui.view === 'window' ? 1 : 0, f.outdoors ?? 0); this.open = f.outdoors ?? 0; this.view += (atGlass - this.view) * (1 - Math.exp(-f.dt / 0.3)); this.paused = g.paused; this.to(this.master.gain, g.settings.muted ? 0 : Math.pow(g.settings.volume, 1.5) * 1.1, 0.03); this.to(this.muffle.frequency, lerp(lerp(lerp(1150, 1900, look), 6200, this.view), 15000, this.open), 0.12); this.to(this.bus.deck.gain, lerp(lerp(0.85, 1, look), 1.15, this.view), 0.12); this.to(this.bus.touch.gain, lerp(0.75, 0.4, look), 0.1);
    this.events(s, f); this.beds(s, f); this.harm.update(s, g.alarm, f.dt, g.paused, lerp(lerp(0.7, 1, look), 1.7, this.view));
  }

  private panOf(s: Readonly<SimState>, x: number, y: number, frame: 'ship' | 'world'): { pan: number; far: number } { const p = frame === 'world' ? worldToShip(x, y, s.ship.x, s.ship.y, s.ship.heading) : { x, y }, dx = p.x - ROOM.at.x, far = Math.hypot(dx, p.y - ROOM.at.z); return { pan: clamp(dx / Math.max(60, far), -1, 1) * 0.75, far }; }
  private events(s: Readonly<SimState>, f: Frame): void {
    const now = this.ctx!.currentTime, fresh = 0.6 * f.game.speed / DT;
    for (const e of s.events) {
      if (e.n <= this.seen) continue; this.seen = e.n; if (s.tick - e.tick > fresh) continue; const { pan, far } = this.panOf(s, e.x, e.y, e.frame);
      if (e.kind === 'catFire') this.breathe(false); if (e.kind === 'crash') { this.hush.gain.cancelScheduledValues(now); this.hush.gain.setValueAtTime(0, now); this.hush.gain.setValueAtTime(1, now + 0.15); }
      if (e.frame === 'ship' && (e.kind === 'explosion' || e.kind === 'shipHit' || e.kind === 'crash')) this.stun(this.harm.blow((e.mag * (e.kind === 'crash' ? 0.7 : 0.8)) / (1 + far / 260)));
      for (const n of notesFor(e.kind, f.game.speed, e.frame === 'ship' && e.z < -2)) { const key = e.kind + n.voice; if (n.gap && now - (this.last.get(key) ?? -99) < n.gap) continue; this.last.set(key, now); const away = e.frame === 'world' ? clamp(1 / (1 + far / 900), 0.12, 1) : 1, late = e.frame === 'world' ? Math.min(6, far / 340) / f.game.speed : 0; this.play(n.voice, n.bus, n.gain * away * (e.mag > 1 ? 1.2 : 1), n.bus === 'deck' ? pan : 0, (n.after ?? 0) + (n.voice === 'surge' ? 0 : late)); }
    }
    // The shuttle being winched back.
    for (const k of s.deck.cats) { const on = k.phase === 'reset'; if (on && !this.resetting.has(k.id)) { this.resetting.add(k.id); if (f.game.speed === 1) this.play('ratchet', 'deck', 0.42, this.panOf(s, CATS[k.id].from.x + 20, CATS[k.id].from.y, 'ship').pan, 0.8); } else if (!on) this.resetting.delete(k.id); }
    // A squelch before somebody speaks. Not for every line when several come at once.
    const r = s.reports[s.reports.length - 1]; if (r && r.id > this.reports) { this.reports = r.id; if (now - this.squelchAt > 1.4 && f.game.speed < 4) { this.squelchAt = now; this.play('squelch', 'radio', r.level === 'bad' || r.level === 'warn' ? 2.2 : 1.5, 0, 0.02); } }
  }

  /** Everything that never stops: engines, sea, wind, rain, fans, and the held notes of launch and landing. */
  private beds(s: Readonly<SimState>, f: Frame): void {
    const b = this.bed, now = this.ctx!.currentTime, run = this.paused ? 0 : 1, slow = f.game.speed === 1, quiet = this.paused ? 0.45 : 1, sh = s.ship, v = clamp(sh.speed / 15.4, 0, 1), wind = sh.wod.speed, out = lerp(lerp(0.55, 0.8, f.lookUp), 1.5, this.view);
    const push = clamp(s.power.got.propulsion / 8, 0, 1), f0 = 34 + 17 * v + 5 * push; this.to(b.engine.osc[0]!.frequency, f0, 0.8); this.to(b.engine.osc[1]!.frequency, f0 * 1.503, 0.8); this.to(b.engine.osc[2]!.frequency, f0 * 0.667, 0.8); this.to(b.engine.gain.gain, (0.022 + 0.042 * v + 0.012 * push) * quiet, 0.4);
    this.to(b.sea.gain.gain, (0.018 + 0.034 * v + 0.022 * clamp(s.env.seaState / 4, 0, 1)) * out * quiet, 0.5); const gust = 1 + 0.22 * Math.sin(now * 0.7) + 0.14 * Math.sin(now * 1.93 + 1); this.to(b.wind.gain.gain, 0.07 * Math.pow(clamp(wind / 22, 0, 1.4), 1.7) * out * gust * quiet, 0.25); this.to(b.wind.filter!.frequency, 300 + wind * 16 * gust, 0.3);
    this.to(b.rain.gain.gain, 0.05 * s.env.rain * out * quiet, 0.5); const life = s.power.got.life > 0 && s.power.available > 0 ? 0.6 + 0.2 * s.power.got.life / 3 : 0; this.life += (life - this.life) * (1 - Math.exp(-f.dt / 1.1)); this.to(b.vent.gain.gain, 0.035 * this.life, 0.2); this.to(b.vent.filter!.frequency, 120 + 180 * this.life, 0.3);
    // Capacitor whine while a drone strains against the holdback.
    const held = s.drones.find((d) => d.phase === 'launch' && d.place.kind === 'spot' && d.leg === 0 && d.place.spot !== 'PAD'), w = held && slow && run ? whine(held.phaseT, AIR.launch.tension) : { gain: 0, hz: 180 }; if (w.gain > 0) { this.to(b.whine.osc[0]!.frequency, w.hz, 0.05); this.to(b.whine.osc[1]!.frequency, w.hz * 1.004, 0.05); b.whine.pan!.pan.value = 0.3; } this.to(b.whine.gain.gain, w.gain * 0.1, w.gain > 0 ? 0.06 : 0.012);
    // The whole room holds its breath for the quarter second before the shot.
    this.breathe(!!held && slow && run === 1 && held.phaseT > AIR.launch.tension * 0.93);
    const lander = s.drones.find((d) => d.phase === 'final'); this.approach(s, lander, slow && run === 1); this.motor(s, lander, run);
    let lift = 0; for (const l of s.deck.lifts) lift = Math.max(lift, Math.abs(l.pos - l.ppos) > 1e-5 ? 1 : 0); this.to(b.lift.gain.gain, lift * run * (f.game.speed > 1 ? 0.4 : 1) * 0.07, lift ? 0.18 : 0.09); this.to(b.lift.osc[0]!.frequency, 58 + 16 * lift, 0.25); this.to(b.lift.osc[1]!.frequency, 118 + 30 * lift, 0.25);
  }
  private held = false;
  /** The blow is heard whole, then the room goes away for a moment and comes back slowly. */
  private stun(d: number): void { if (d <= 0) return; const g = this.hush.gain, t = this.ctx!.currentTime; g.setValueAtTime(1, t + 0.55); g.setTargetAtTime(0.1, t + 0.55, 0.16); g.setTargetAtTime(1, t + d, 0.5); }
  private breathe(on: boolean): void { if (on === this.held) return; this.held = on; const g = this.hush.gain, t = this.ctx!.currentTime; g.cancelScheduledValues(t); if (on) g.setTargetAtTime(0.12, t, 0.02); else g.setValueAtTime(1, t); }
  /** Two soft tones that meet when the lander is on the centreline. The rest of the deck gives way for the last seconds. */
  private approach(s: Readonly<SimState>, d: Drone | undefined, on: boolean): void {
    const b = this.bed.tones, t = d ? q.secondsToTouch(s as SimState, d) : 99; let g = 0;
    if (d && on && t < 15) { const p = d.frame === 'world' ? worldToShip(d.pose.x, d.pose.y, s.ship.x, s.ship.y, s.ship.heading) : d.pose, off = -(p.x - STRIP.from.x) * UY + (p.y - STRIP.from.y) * UX; this.to(b.osc[0]!.frequency, 392, 0.05); this.to(b.osc[1]!.frequency, 392 * lineup(off), 0.12); g = 0.045 * clamp((15 - t) / 5, 0, 1) * (t < 0.35 ? 0 : 1); }
    this.to(b.gain.gain, g, g ? 0.2 : 0.03); this.to(this.duck.gain, d && t < 5 ? 0.5 : 1, 0.25);
  }
  /** One engine note for whoever is closest to the bridge. */
  private motor(s: Readonly<SimState>, lander: Drone | undefined, run: number): void {
    const b = this.bed.motor; let best: Drone | null = null, near = 1100, pan = 0; for (const d of s.drones) { if (d.place.kind !== 'air' && !(d.phase === 'launch' || d.phase === 'rollout')) continue; const r = this.panOf(s, d.pose.x, d.pose.y, d.frame); if (r.far < near) { near = r.far; best = d; pan = r.pan; } }
    if (!best || !run) { this.to(b.gain.gain, 0, 0.12); return; } const jet = best.type === 'interceptor' || best.type === 'strike', full = best.phase === 'launch' || best.phase === 'bolter' || best.phase === 'waveOff', base = best.type === 'lifter' ? 47 : jet ? 132 : 74, f = base * (full ? 1.35 : best === lander ? 0.82 : best.phase === 'rollout' ? 0.7 : 1);
    this.to(b.osc[0]!.frequency, f, 0.2); this.to(b.osc[1]!.frequency, f * 1.017, 0.2); this.to(b.filter!.frequency, jet ? 1500 : 700, 0.2); b.pan!.pan.value = pan; this.to(b.gain.gain, (0.085 * (full ? 1.3 : 1)) / (1 + Math.pow(near / 170, 2)), 0.12);
  }
}

export function createAudio(game: Game): AudioView { return new Audio(game); }
