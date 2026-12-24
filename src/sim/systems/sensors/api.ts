import { bump, emit, report } from '../../core/log.ts';
import { airborne } from '../../core/state.ts';
import { bearing, clamp, clamp01, cos, hypot, lerp, sin, smooth, wrapTau } from '../../core/math.ts';
import { roll } from '../../core/rng.ts';
import { ACTORS } from '../../data/actors.ts';
import { JAM, SENSORS, TRACK } from '../../data/sensors.ts';
import type { Actor, Contact, Looks, Ref, SimState } from '../../types.ts';

// ---------------------------------------------------------------- safe for everyone: reads the picture only

export function contactById(s: SimState, id: number): Contact | null { for (const c of s.contacts) if (c.id === id) return c; return null; }
/** Metres from the ship. */
export function rangeTo(s: SimState, c: { x: number; y: number }): number { return hypot(c.x - s.ship.x, c.y - s.ship.y); }
/** Compass bearing from the ship. */
export function bearingTo(s: SimState, c: { x: number; y: number }): number { return bearing(s.ship.x, s.ship.y, c.x, c.y); }
/** Bearing off the bow, clockwise, 0 to TAU: what decides whether a mount bears. */
export function relativeBearing(s: SimState, c: { x: number; y: number }): number { return wrapTau(bearingTo(s, c) - s.ship.heading); }
export function speedOf(c: Contact): number { return hypot(c.vx, c.vy); }
export function courseOf(c: Contact): number { return bearing(0, 0, c.vx, c.vy); }
/** What we treat it as: the player's word first, then the crew's guess. */
export function sideOf(c: Contact): Contact['guess'] { return c.playerId ?? c.guess; }
/** Confidence in `sideOf`: the player's word counts as certain. */
export function sureOf(c: Contact): number { return c.playerId !== null ? 1 : c.confidence; }
/** 0 = seen just now, 1 = about to be dropped from the picture. */
export function staleness(s: SimState, c: Contact): number { const a = s.time - c.seenAt - 1; return a <= 0 ? 0 : clamp01(a / (TRACK.drop[lossClass(c)] - 1)); }
export function lossClass(c: Contact): 'air' | 'surface' | 'sub' | 'missile' { return c.domain; }
/** Seconds until it reaches the ship at its present closing speed, Infinity when it is not closing. */
export function secondsToShip(s: SimState, c: Contact): number {
  const dx = s.ship.x - c.x, dy = s.ship.y - c.y, d = hypot(dx, dy) || 1, v = (c.vx * dx + c.vy * dy) / d; return v > 0.5 ? d / v : Infinity;
}

const NAMES: Record<'missile' | 'seeker' | 'torpedo' | 'own', [string, string]> = { missile: ['a', 'missile'], seeker: ['a', 'swarm seeker'], torpedo: ['a', 'torpedo'], own: ['', 'one of ours'] };
export function looksName(k: Looks, article = false): string {
  const [a, n] = k in NAMES ? NAMES[k as 'own'] : [ACTORS[k as Actor['kind']].a, ACTORS[k as Actor['kind']].name]; return article && a ? `${a} ${n}` : n;
}
/** "Trawler", "Raider?", "Unknown": what to write beside the symbol. */
export function contactName(c: Contact): string {
  if (!c.looks) return c.guess === 'unknown' ? 'Unknown' : c.guess === 'hostile' ? 'Hostile' : c.guess === 'friendly' ? 'Friendly' : 'Neutral';
  const n = looksName(c.looks); return `${n[0]!.toUpperCase()}${n.slice(1)}${c.confidence < TRACK.sure ? '?' : ''}`;
}
const three = (r: number): string => String(Math.round((wrapTau(r) * 180) / 3.141592653589793) % 360).padStart(3, '0');
export function rangeText(m: number): string { return m < 950 ? `${Math.round(m / 50) * 50} m` : m < 9950 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 1000)} km`; }
/** "bearing 040, 6.2 km" */
export function bearingText(s: SimState, c: { x: number; y: number }): string { return `bearing ${three(bearingTo(s, c))}, ${rangeText(rangeTo(s, c))}`; }

/** 0 at night, 1 by day. */
export function daylight(hour: number): number { return smooth((hour - 5) / 2) * (1 - smooth((hour - 19) / 2)); }
/** Radar range now on a freighter-sized target, metres. 0 when silent, unpowered or wrecked. */
export function radarRange(s: SimState): number { return s.sensors.radar === 'silent' ? 0 : radarRangeAt(s, s.power.got.sensors); }
/** Radar range if it had this many notches. For the power panel's "what would I gain". */
export function radarRangeAt(s: SimState, notches: number): number {
  const n = clamp(notches, 0, SENSORS.radar.length - 1), i = Math.floor(n), room = s.comps.find((c) => c.id === 'SEN')?.health ?? 1;
  return lerp(SENSORS.radar[i]!, SENSORS.radar[Math.min(i + 1, SENSORS.radar.length - 1)]!, n - i) * (room < 0.1 ? 0 : 0.35 + 0.65 * room) * (1 - SENSORS.rainRadar * s.env.rain) * (1 - SENSORS.fogRadar * s.env.fog);
}
/** How far the lookouts on the mast see a ship-sized thing, metres. 6 km on a clear day. */
export function sightRange(s: SimState, lit = false): number {
  return SENSORS.eyes * lerp(1, SENSORS.eyesRain, s.env.rain) * lerp(1, SENSORS.eyesFog, s.env.fog) * lerp(lit ? SENSORS.eyesNightLit : SENSORS.eyesNight, 1, daylight(s.env.hour));
}
/**
 * How well something can be made out by eye: 1 close by, 0 at the edge of sight or beyond.
 * `size` is 1 for a freighter, see `visual` in data/actors.ts. For lookouts, the bridge and the window.
 */
export function visibleFrom(s: SimState, from: { x: number; y: number; z: number }, at: { x: number; y: number; z: number }, size = 1, lit = false): number {
  const r = sightRange(s, lit) * size; return r <= 0 ? 0 : clamp01(1 - hypot(at.x - from.x, at.y - from.y, at.z - from.z) / r);
}

/** How well the operations teams work the plot: 1 = normal. CREW SYSTEM fills this in. */
export function opsFactor(_s: SimState): number { return 1; }

// ---------------------------------------------------------------- jamming

/** Strength of one hostile jammer at a distance, 0..1. */
export function jamStrength(d: number): number { return d >= JAM.reach ? 0 : clamp01(1.15 - d / JAM.reach); }
/** Hostile jamming at a place, 0..1. Flight uses it for links. */
export function hostileJamAt(s: SimState, x: number, y: number): number {
  let j = 0;
  for (const a of s.actors) if (a.kind === 'jamDrone' && a.side === 'hostile' && !a.dead) j += jamStrength(hypot(a.pose.x - x, a.pose.y - y)) * 0.6;
  for (const c of s.clouds) if (c.kind === 'jam' && c.side === 'hostile' && hypot(c.x - x, c.y - y) < c.r) j += 0.5;
  return Math.min(1, j);
}
/** Our jammer drones on station, as hostile sensors feel them at a place, 0..1. */
export function ownJamAt(s: SimState, x: number, y: number): number {
  let j = 0;
  for (const d of s.drones) if (d.type === 'jammer' && airborne(d) && d.mission?.kind === 'jam' && d.phase === 'station') j += clamp01(1.3 - hypot(d.pose.x - x, d.pose.y - y) / JAM.ownReach);
  return Math.min(1, j);
}

// ---------------------------------------------------------------- truth: for weapons, flight and the director, never for the table or rules

export type Truth = SimState['contactTruth'][number];
/** What a seeker or a drone really chases when it is sent after a contact. Null for an echo. */
export function truthOf(s: SimState, contact: number): Truth | null { const t = s.contactTruth[contact]; return t && t.kind !== 'none' ? t : null; }
/** The track we hold on something real, freshest first. Null when we do not see it. */
export function bestTrackFor(s: SimState, truth: { kind: 'actor' | 'drone' | 'projectile'; id: number }): Contact | null {
  let best: Contact | null = null;
  for (const c of s.contacts) { const t = s.contactTruth[c.id]; if (t && t.id === truth.id && t.kind === truth.kind && (!best || c.seenAt > best.seenAt || (c.seenAt === best.seenAt && c.err < best.err))) best = c; }
  return best;
}

/** Who sees it, in words: "S-03", "Radar", "Lookouts". */
export function seer(s: SimState, c: Contact): string {
  if (c.by?.kind === 'drone') { const id = c.by.id; return s.drones.find((d) => d.id === id)?.tail ?? 'A drone'; }
  return c.how === 'fleet' ? 'Fleet' : c.how === 'radio' ? 'Radio' : c.how === 'eyes' ? 'Lookouts' : c.how === 'sonar' ? 'Sonar' : 'Radar';
}

/** True when a matching report was made in the last `seconds`. Keeps the radio quiet. */
export function recently(s: SimState, seconds: number, test: (text: string) => boolean): boolean {
  for (let i = s.reports.length - 1; i >= 0; i--) { const r = s.reports[i]!; if (s.time - r.t > seconds) return false; if (test(r.text)) return true; }
  return false;
}

export function newContact(s: SimState, at: { x: number; y: number; z: number; domain: Contact['domain']; err: number }, truth: Truth, by: Ref | null, how: Contact['how']): Contact | null {
  if (s.contacts.length >= TRACK.maxContacts) return null;
  const id = s.nextId++; bump(s, 'tracks');
  const c: Contact = {
    id, domain: at.domain, x: at.x, y: at.y, z: at.z, px: at.x, py: at.y, vx: 0, vy: 0, err: at.err, guess: 'unknown', confidence: TRACK.start,
    label: `T${9 + s.stats.tracks!}`, playerId: null, seenAt: s.time, firstSeen: s.time, jammed: false, looks: null, by, how, told: { seen: false, as: null, lost: false },
  };
  s.contacts.push(c); s.contactTruth[id] = truth;
  emit(s, 'contact', { kind: 'contact', id }, { x: c.x, y: c.y, z: c.z, frame: 'world' });
  return c;
}
export function dropContact(s: SimState, id: number): void { s.contacts = s.contacts.filter((c) => c.id !== id); delete s.contactTruth[id]; }
/** It is gone and we know it: shot down, sunk or home. */
export function loseTracksOf(s: SimState, truthId: number): void { for (const c of [...s.contacts]) { const t = s.contactTruth[c.id]; if (t && t.id === truthId && t.kind !== 'none') dropContact(s, c.id); } }

/** A contact with nothing behind it, for `seconds`. Sensors make these under jamming, scenarios may plant one. */
export function addEcho(s: SimState, e: { x: number; y: number; z?: number; seconds: number; domain?: Contact['domain']; vx?: number; vy?: number; confidence?: number; jammed?: boolean }): Contact | null {
  // The id of a 'none' truth is the tick at which the echo fades.
  const c = newContact(s, { x: e.x, y: e.y, z: e.z ?? 0, domain: e.domain ?? 'surface', err: 400 }, { kind: 'none', id: s.tick + Math.round(e.seconds * 10) }, { kind: 'ship', id: 0 }, 'radar');
  if (c) { c.vx = e.vx ?? 0; c.vy = e.vy ?? 0; c.confidence = e.confidence ?? c.confidence; c.jammed = e.jammed ?? false; }
  return c;
}

/**
 * The fleet, or a ship in trouble, tells us about something we do not see ourselves. Makes a rough
 * track or keeps the old one alive. Taskings use it, so there is always something to send a drone to.
 */
export function cueContact(s: SimState, a: Actor, known: boolean): Contact | null {
  const K = TRACK.cue, had = bestTrackFor(s, { kind: 'actor', id: a.id }); if (had && s.time - had.seenAt < K.every) return had;
  const n = Math.floor(s.time / K.every), at = { x: a.pose.x + (roll(s.seed, 'combat', a.id, 5000 + n) - 0.5) * K.err, y: a.pose.y + (roll(s.seed, 'combat', a.id, 6000 + n) - 0.5) * K.err };
  const c = had ?? newContact(s, { ...at, z: a.pose.z, domain: ACTORS[a.kind].domain, err: K.err }, { kind: 'actor', id: a.id }, null, 'fleet'); if (!c) return null;
  c.x = at.x; c.y = at.y; c.z = a.pose.z; c.vx = sin(a.pose.h) * a.speed; c.vy = cos(a.pose.h) * a.speed; c.err = K.err; c.seenAt = s.time; c.by = null; c.how = 'fleet';
  if (!had) { c.px = c.x; c.py = c.y; c.told.seen = true; }
  if (known) { c.confidence = Math.max(c.confidence, K.confidence); c.looks = a.kind; c.guess = a.side; c.told.as = a.kind; }
  return c;
}

/** Firing gives an actor away: a flash and a trail are seen from far off, even by eye. */
export function exposeActor(s: SimState, a: Actor, weapon: 'bullets' | 'missile' | 'seekers' | 'torpedo'): void {
  const d = hypot(a.pose.x - s.ship.x, a.pose.y - s.ship.y); let c = bestTrackFor(s, { kind: 'actor', id: a.id });
  if (!c && d < 25000) {
    const err = Math.min(2500, 150 + d * 0.12), ang = roll(s.seed, 'combat', a.id, 40 + s.tick) * 6.283185307179586;
    const def = ACTORS[a.kind], off = err * 0.5;
    c = newContact(s, { x: a.pose.x + off * (ang > 3.14 ? -1 : 1) * 0.7, y: a.pose.y + off * (ang % 3.14 > 1.57 ? -1 : 1) * 0.7, z: a.pose.z, domain: def.domain, err }, { kind: 'actor', id: a.id }, { kind: 'ship', id: 0 }, 'eyes');
  }
  if (!c) return;
  const news = c.guess !== 'hostile' || c.confidence < 0.9;
  if (c.playerId !== null && c.playerId !== 'hostile') c.playerId = null;
  c.guess = 'hostile'; c.looks = a.kind; c.confidence = Math.max(c.confidence, 0.92); c.told.seen = true; c.told.as = a.kind;
  const what = weapon === 'bullets' ? 'is shooting at us' : weapon === 'torpedo' ? 'has fired a torpedo' : weapon === 'seekers' ? 'has fired a swarm salvo' : 'has launched a missile';
  if (news || (weapon !== 'bullets' && !recently(s, 10, (t) => t.includes(what)))) report(s, 'bad', 'Sensors', `${c.label}, ${looksName(a.kind, true)}, ${what}, ${bearingText(s, c)}.`, { ref: { kind: 'contact', id: c.id } });
  if (news) emit(s, 'identified', { kind: 'contact', id: c.id }, { x: c.x, y: c.y, z: c.z, frame: 'world', mag: 2 });
}
