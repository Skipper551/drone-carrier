/** Heavy weather on the flight deck. Airframes that nobody lashed down begin to slide. */
import { bump, emit, report } from '../../core/log.ts';
import { DEG, KN } from '../../core/math.ts';
import { DT, onBoard, spotDef } from '../../core/state.ts';
import { LOOSE } from '../../data/deck.ts';
import type { Drone, Ref, SimState } from '../../types.ts';
import { lose } from '../flight/losses.ts';
import { dropMove } from './moves.ts';
import { moveOf } from './trip.ts';
import { steadyWind } from '../ship/api.ts';
import { seaMotion } from '../ship/motion.ts';

/**
 * How hard sea and wind tear at a parked airframe. 1 and more: it slides. Now, or on another course
 * and speed: across the sea she rolls and everything on deck wants to go over the side.
 */
export function deckStrain(s: SimState, at?: { heading: number; speed: number }): number {
  const S = s.ship, m = seaMotion(s.env, at?.heading ?? S.heading, at?.speed ?? S.speed), wind = (at ? steadyWind(s, at.heading, at.speed).speed : S.wod.speed) / LOOSE.wind;
  return ((m.roll + LOOSE.pitchShare * m.pitch + Math.abs(S.list)) / DEG + LOOSE.windPart * wind * wind) / LOOSE.holds;
}
/** What would slide: on the flight deck, standing free, not on a catapult and with nobody busy lashing it. */
export function looseOnDeck(s: SimState): Drone[] {
  return s.drones.filter((d) => onBoard(d) && d.level === 0 && !d.lashed && d.job?.kind !== 'lash' && d.phase === 'none' && (d.place.kind === 'loose' || (d.place.kind === 'spot' && spotDef(d.place.spot).kind === 'park')));
}
const ref = (d: Drone): Ref => ({ kind: 'drone', id: d.id });

export function heavyWeather(s: SimState): void {
  if (s.tick % LOOSE.every !== 0) return; const told = s.damage.told, strain = deckStrain(s); if (strain < LOOSE.warnAt) return;
  const loose = looseOnDeck(s); if (!loose.length) return; const tails = loose.map((d) => d.tail);
  if (s.time - (told['loose'] ?? -1e6) > LOOSE.again) {
    told['loose'] = s.time;
    const who = tails.length === 1 ? tails[0]! : `${tails.slice(0, -1).join(', ')} and ${tails[tails.length - 1]!}`;
    told['looseReport'] = report(s, 'warn', 'Deck', `${who} ${tails.length === 1 ? 'is' : 'are'} working loose. Lash ${tails.length === 1 ? 'it' : 'them'}, strike below, or put her head to the sea.`, { ref: ref(loose[0]!), cause: { by: 'auto', why: 'Rolling in a heavy sea' } });
  }
  if (strain < 1) { for (const d of loose) if (told[`slid:${d.id}`]) told[`slid:${d.id}`] = Math.max(0, told[`slid:${d.id}`]! - LOOSE.every * DT); return; }
  // The harder it blows, the sooner the next slide. `slid` counts how much the lashings-that-are-not-there have been asked to hold.
  for (const d of loose) {
    const n = (told[`slid:${d.id}`] ?? 0) + LOOSE.every * DT * (strain * strain); if (n < LOOSE.slideAfter) { told[`slid:${d.id}`] = n; continue; }
    told[`slid:${d.id}`] = 0; const where = d.place.kind === 'spot' ? ` on ${spotDef(d.place.spot).name}` : '', because = told['looseReport'] ?? null;
    if (d.hull <= LOOSE.overboardBelow) {
      const m = moveOf(s, d.id); if (m) dropMove(s, m); d.job = null; lose(s, d, 'Went over the side in heavy weather', `${d.tail} broke loose${where} and went over the side. It was not lashed down.`, 'ditch', because); s.deck.rev++; continue; }
    d.hull = Math.max(0.05, d.hull - LOOSE.hurt); d.history.push({ t: s.time, text: `Slid${where} in heavy weather, not lashed` }); if (d.history.length > 40) d.history.shift(); bump(s, 'slides');
    emit(s, 'hardLanding', ref(d), { x: d.pose.x, y: d.pose.y, z: d.pose.z, mag: 0.6 });
    report(s, 'warn', 'Deck', `${d.tail} slid into its chocks${where}. Hull ${Math.round(d.hull * 100)} percent. It is not lashed down.`, { ref: ref(d), because });
  }
}
