import { emit, report } from '../../core/log.ts';
import type { Drone, SimState } from '../../types.ts';
import { releaseStrip, setPlace } from '../deck/api.ts';
import { BATTERY, CRASH } from '../../data/damage.ts';
import { strikeShip } from '../damage/api.ts';
import { refOf, remember } from './radio.ts';

/** Take a drone out of every list that still counts on it. */
export function forget(s: SimState, d: Drone): void {
  const i = s.deck.stack.indexOf(d.id); if (i >= 0) s.deck.stack.splice(i, 1);
  releaseStrip(s, d.id); d.cleared = false; d.approach = null; d.recoverTo = null; d.pendingMission = null; d.mission = null; d.plan = []; d.waypoint = null; d.speed = 0; d.phase = 'none'; d.leg = 0; d.phaseT = 0; d.waiting = null;
}
/** Gone for good. The director counts the loss against the fleet's confidence. */
export function lose(s: SimState, d: Drone, how: string, text: string, event: 'crash' | 'ditch', because: number | null): void {
  emit(s, event, refOf(d), { x: d.pose.x, y: d.pose.y, z: d.pose.z, frame: d.frame });
  forget(s, d); setPlace(s, d, { kind: 'gone', how, at: s.time }); d.hull = 0; d.battery = Math.max(0, d.battery); remember(s, d, how);
  report(s, 'bad', 'Air', text.trim(), { cause: d.cause, ref: refOf(d), because });
}
/** A wreck on the deck. It keeps its place in the world until a deck team has cleared it. */
export function crashOnDeck(s: SimState, d: Drone, text: string, where: 'strip' | 'pad'): void {
  emit(s, 'crash', refOf(d), { x: d.pose.x, y: d.pose.y });
  const speed = d.speed, battery = d.battery, armed = d.armed; forget(s, d); d.armed = false; if (battery > BATTERY.least) d.hotUntil = s.time + BATTERY.hot; setPlace(s, d, { kind: 'wreck', clear: 0 }); d.hull = 0; d.battery = 0; remember(s, d, where === 'strip' ? 'Crashed on the strip' : 'Crashed on the pad');
  // Views and the slide in recovery.ts still need its speed.
  if (where === 'strip') { d.speed = speed; d.phase = 'rollout'; d.leg = 3; }
  const id = report(s, 'bad', 'Deck', text, { cause: d.cause, ref: refOf(d) });
  // A battery full of energy, and whatever was on the rails.
  strikeShip(s, { x: d.pose.x, y: d.pose.y, level: 0, energy: CRASH.empty + CRASH.battery * battery + (armed ? CRASH.armed : 0), kind: 'crash', because: id, text: `The wreck of ${d.tail} is burning.` });
}
