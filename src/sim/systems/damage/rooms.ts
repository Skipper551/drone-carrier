/**
 * How fire, smoke, heat, water and air move between compartments. One function, `advanceRooms`,
 * moves the real ship and the forecast alike, so what the table warns of is what will happen.
 * It knows nothing about people, orders or reports, and draws no random numbers.
 */
import { clamp01 } from '../../core/math.ts';
import { AIR, FIRE, HEAT, LIST, MAGAZINE, SMOKE, WATER } from '../../data/damage.ts';
import { COMPS, DOORS } from '../../data/layout.ts';
import type { CompState, SimState } from '../../types.ts';

export const ROOMS = COMPS.length;
export const roomIndex: Record<string, number> = {}; COMPS.forEach((c, i) => { roomIndex[c.id] = i; });
const area = COMPS.map((c) => (c.x1 - c.x0) * (c.y1 - c.y0));
/** Size against a 480 m2 room. */
export const SIZE = area.map((a) => a / 480);
const midX = COMPS.map((c) => (c.x0 + c.x1) / 2), midY = COMPS.map((c) => (c.y0 + c.y1) / 2);
/** Big rooms take longer to warm up, fill with smoke or run out of air. */
const SLOW = SIZE.map((s) => 1 / Math.sqrt(Math.max(0.6, s)));
const BELOW = area.reduce((n, a, i) => n + (COMPS[i]!.level === 2 ? a : 0), 0);
export const isMagazine = (i: number): boolean => COMPS[i]!.system === 'magFwd' || COMPS[i]!.system === 'magAft';

/** Two compartments that touch. `door` is an index into DOORS or -1. For decks above each other `a` is the upper one. */
export interface Link { a: number; b: number; wall: number; deck: number; door: number }
export const LINKS: Link[] = [];
const overlap = (a0: number, a1: number, b0: number, b1: number): number => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
for (let i = 0; i < ROOMS; i++) for (let j = i + 1; j < ROOMS; j++) {
  const a = COMPS[i]!, b = COMPS[j]!, door = DOORS.findIndex((d) => (d.a === a.id && d.b === b.id) || (d.a === b.id && d.b === a.id));
  let wall = 0, deck = 0;
  if (a.level === b.level) {
    const x = overlap(a.x0, a.x1, b.x0, b.x1), y = overlap(a.y0, a.y1, b.y0, b.y1);
    if ((a.x1 === b.x0 || b.x1 === a.x0) && y > 0) wall = Math.min(1, y / 24); else if ((a.y1 === b.y0 || b.y1 === a.y0) && x > 0) wall = Math.min(1, x / 24);
    // The flight deck is one open sheet of steel, there is no bulkhead to heat.
    if (a.level === 0) wall *= 0.3;
  } else if (b.level - a.level === 1) deck = overlap(a.x0, a.x1, b.x0, b.x1) * overlap(a.y0, a.y1, b.y0, b.y1) / Math.min(area[i]!, area[j]!);
  if (wall > 0 || deck > 0 || door >= 0) LINKS.push({ a: i, b: j, wall, deck, door });
}
/** Links of each room, for the interface and the crew. */
export const NEIGHBOURS: { to: number; link: Link }[][] = COMPS.map((_, i) => LINKS.filter((l) => l.a === i || l.b === i).map((l) => ({ to: l.a === i ? l.b : l.a, link: l })));

export type Room = Pick<CompState, 'fire' | 'smoke' | 'water' | 'heat' | 'breach' | 'health' | 'worst' | 'air' | 'flooding'>;
/** Everything outside the rooms that matters to them, held still during a forecast. */
export interface Conditions {
  /** Per DOORS entry: 0 open, 1 shut, 2 sealed. */
  doors: number[];
  /** Per room: fire put out per second, cooling, litres (share of a 480 m2 room) sprayed, fuel brought in, heat made, people breathing. */
  hose: number[]; cool: number[]; spray: number[]; fuel: number[]; warm: number[]; people: number[];
  /** Square metres' worth of water per second, share of life support, degrees of list. */
  pump: number; vent: number; list: number;
}

const dH = new Float64Array(ROOMS), dS = new Float64Array(ROOMS), dW = new Float64Array(ROOMS), dA = new Float64Array(ROOMS), best = new Float64Array(ROOMS), closed = new Uint8Array(ROOMS), doorsOf = new Uint8Array(ROOMS);
const idle = new Uint8Array(ROOMS);

/** Move everything on by `dt`. `from` receives, per room, the room that heats it most, or -1. */
export function advanceRooms(r: Room[], c: Conditions, dt: number, from: number[] | null = null): void {
  dH.fill(0); dS.fill(0); dW.fill(0); dA.fill(0); best.fill(0); closed.fill(0); doorsOf.fill(0);
  if (from) for (let i = 0; i < ROOMS; i++) from[i] = -1;
  for (let i = 0; i < ROOMS; i++) { const x = r[i]!; idle[i] = x.heat === 0 && x.smoke === 0 && x.water === 0 && x.air === 1 ? 1 : 0; }
  for (const l of LINKS) {
    // Two sound rooms have nothing to give each other. Most of the ship, most of the time.
    if (idle[l.a] && idle[l.b]) { if (l.door >= 0) { doorsOf[l.a]!++; doorsOf[l.b]!++; if (c.doors[l.door] === 2) { closed[l.a]!++; closed[l.b]!++; } } continue; }
    const A = r[l.a]!, B = r[l.b]!, state = l.door < 0 ? 2 : c.doors[l.door]!, up = COMPS[l.a]!.level !== COMPS[l.b]!.level;
    const hot = A.heat - B.heat;
    if (hot !== 0) {
      const k = l.wall * HEAT.wall + l.deck * (hot > 0 ? HEAT.down : HEAT.up) + (state === 0 ? HEAT.door * (up && hot > 0 ? 0.3 : 1) : 0), q = k * hot * dt;
      dH[l.a]! -= q * (hot > 0 ? HEAT.loss : 1) * SLOW[l.a]!; dH[l.b]! += q * (hot > 0 ? 1 : HEAT.loss) * SLOW[l.b]!;
      const into = hot > 0 ? l.b : l.a, much = Math.abs(q); if (much > best[into]!) { best[into] = much; if (from) from[into] = hot > 0 ? l.a : l.b; }
    }
    if (l.door < 0) continue;
    doorsOf[l.a]!++; doorsOf[l.b]!++;
    if (state === 2) { closed[l.a]!++; closed[l.b]!++; continue; }
    const ds = A.smoke - B.smoke, flow = ds * (state === 0 ? SMOKE.open : SMOKE.shut) * (up ? (ds < 0 ? SMOKE.up : SMOKE.down) : 1) * dt;
    dS[l.a]! -= flow * SLOW[l.a]!; dS[l.b]! += flow * SLOW[l.b]!;
    const da = (A.air - B.air) * (state === 0 ? AIR.open : AIR.shut) * dt; dA[l.a]! -= da * SLOW[l.a]!; dA[l.b]! += da * SLOW[l.b]!;
    if (A.water > 0 || B.water > 0) {
      // Square metres' worth on the move, so what leaves one room arrives in the other. Down a ladder it only falls.
      const w = up ? (state === 0 && B.water < 0.95 ? A.water * WATER.down : 0) : (A.water - B.water) * (state === 0 ? WATER.open : WATER.shut), m = w * Math.min(area[l.a]!, area[l.b]!) * dt;
      dW[l.a]! -= m / area[l.a]!; dW[l.b]! += m / area[l.b]!;
    }
  }
  let wet = 0; for (let i = 0; i < ROOMS; i++) if (r[i]!.water > 0 && !r[i]!.flooding) wet++;
  const pump = wet ? c.pump * dt / wet : 0;
  for (let i = 0; i < ROOMS; i++) {
    const x = r[i]!, d = COMPS[i]!, open = d.level === 0, tight = doorsOf[i]! > 0 && closed[i] === doorsOf[i], vent = tight ? 0 : c.vent;
    if (x.fire === 0 && x.heat === 0 && x.water === 0 && x.smoke === 0 && x.breach === 0 && x.air === 1 && dH[i] === 0 && dS[i] === 0 && dW[i] === 0 && c.warm[i] === 0 && c.people[i] === 0 && !x.flooding && !x.fire) continue;
    // Fire
    const f = x.fire;
    if (f > 0) {
      const breath = clamp01((x.air - FIRE.airNone) / (FIRE.airFull - FIRE.airNone)), burnt = x.health <= 0;
      let g = burnt ? -FIRE.burntOut : FIRE.growth * (d.fuel + c.fuel[i]!) * breath * f * (1 - f);
      g -= FIRE.starve * (1 - breath) * (1 - breath) + c.hose[i]! * (1 - FIRE.hoseLoss * f) + (x.water > FIRE.drown ? FIRE.drownRate * (x.water - FIRE.drown) : 0);
      x.fire = Math.min(1, f + g * dt); if (x.fire < 0.01) x.fire = 0;
      hurtRoom(x, FIRE.harm * f * (d.level === 2 || d.system !== 'hangar' && d.system !== 'deck' ? 1 : FIRE.sturdy) * dt);
      dA[i]! -= f * FIRE.air * dt * SLOW[i]! * SLOW[i]!; dS[i]! += f * SMOKE.make * dt * SLOW[i]!;
    }
    // Heat
    const top = Math.min(1, x.fire * HEAT.top);
    let h = x.heat + dH[i]! + c.warm[i]! * dt; if (top > h) h += (top - h) * HEAT.rise * dt;
    h -= h * (HEAT.cool + HEAT.coolVent * vent + (open ? HEAT.coolDeck : 0) + (x.fire < 0.05 ? c.cool[i]! : 0) + 0.03 * x.water) * dt; x.heat = h < 1e-4 && dH[i]! <= 0 ? 0 : Math.min(1, h);
    if (x.fire === 0 && x.heat > FIRE.ignite && x.health > 0 && x.water < FIRE.drown && x.air > FIRE.airNone + 0.1) x.fire = FIRE.spark;
    // Smoke and air
    if (open) { x.smoke = Math.min(1, x.fire * 0.6); x.air = 1; }
    else {
      const s = x.smoke + dS[i]! - x.smoke * (SMOKE.clear * (tight ? 0.2 : 1) + SMOKE.vent * vent) * dt; x.smoke = s < 1e-3 && x.fire === 0 && dS[i]! <= 0 ? 0 : clamp01(s);
      const a = x.air + dA[i]! - c.people[i]! * AIR.person * SLOW[i]! * SLOW[i]! * dt + (1 - x.air) * AIR.vent * vent * dt; x.air = a > 0.9995 && a >= x.air ? 1 : clamp01(a);
    }
    // Water
    let w = x.water + dW[i]! + c.spray[i]! * dt / SIZE[i]!;
    if (d.level === 2 && x.breach > 0) w += x.breach * (1 - x.water) * Math.max(0.3, 1 + WATER.listHole * c.list * (midY[i]! > 0 ? 1 : -1)) * dt / SIZE[i]!;
    if (x.flooding) w += Math.max(0, MAGAZINE.water - x.water) * dt / MAGAZINE.flood * 1.5;
    if (d.level === 1) w -= w * WATER.hangarRunOff * dt;
    if (!x.flooding && w > 0) w -= pump / area[i]!;
    // A trickle through a door must not vanish, or a leak would never fill the next room.
    x.water = open || (w < 1e-4 && dW[i]! <= 0 && x.breach === 0) ? 0 : clamp01(w);
    if (x.water > WATER.harmFrom && !isMagazine(i)) hurtRoom(x, WATER.harm * (x.water - WATER.harmFrom) * dt);
  }
}
/** Machinery only gets worse here. `worst` remembers how bad it was. */
export function hurtRoom(x: Room, by: number): void { x.health = Math.max(0, x.health - by); if (x.health < x.worst) x.worst = x.health; }

/** Danger added to a magazine in `dt` with its room like this. Seen by the step and the forecast. */
export function magazineHeats(x: Room, dt: number): number {
  return ((x.heat > MAGAZINE.from ? (x.heat - MAGAZINE.from) * MAGAZINE.heat : -MAGAZINE.cool) + x.fire * MAGAZINE.burning) * dt;
}

/** Degrees the water wants to lean the ship, starboard down positive, and bow up positive. */
export function waterMoment(r: readonly Room[], ballast: { port: number; starboard: number }): { list: number; trim: number; sunk: number } {
  let l = 0, t = 0, w = 0;
  for (let i = 0; i < ROOMS; i++) {
    const x = r[i]!; if (!x.water) continue; const m = x.water * area[i]! * (COMPS[i]!.level === 1 ? LIST.hangar : 1);
    l += m * midY[i]!; t -= m * midX[i]!; if (COMPS[i]!.level === 2) w += m;
  }
  return { list: l / LIST.perDegree + (ballast.starboard - ballast.port) * LIST.ballast, trim: t / LIST.trimPerDegree, sunk: w / BELOW + (ballast.port + ballast.starboard) * LIST.ballastWeight };
}
/** The further she leans the less holds her. */
export function leanFor(moment: number): number { const q = Math.min(0.93, (moment / LIST.limit) * (moment / LIST.limit)); return moment / (1 - q); }

export const doorCode = (s: SimState): number[] => s.doors.map((d) => (d.state === 'open' ? 0 : d.state === 'shut' ? 1 : 2));
