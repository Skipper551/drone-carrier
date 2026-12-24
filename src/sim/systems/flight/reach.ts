/** How soon an airframe could be at a contact: the tow, the catapult and the flight, taken together. */
import { airborne, onBoard } from '../../core/state.ts';
import { AIRFRAMES } from '../../data/airframes.ts';
import { AIR, FLIGHT } from '../../data/flight.ts';
import { ARMS } from '../../data/missions.ts';
import type { Contact, Drone, SimState } from '../../types.ts';
import { previewMove } from '../deck/api.ts';
import { pickCatapult } from './orders.ts';

/** Seconds to come within `near` metres of something that keeps its course, or null when it is never caught. */
export function chase(dx: number, dy: number, vx: number, vy: number, speed: number, near: number): number | null {
  // Distance after t seconds has to be what we can fly in t seconds plus what we may stay short of it.
  const a = speed * speed - vx * vx - vy * vy, b = dx * vx + dy * vy - speed * near, c = dx * dx + dy * dy - near * near;
  if (c <= 0) return 0; if (Math.abs(a) < 1e-6) return b < 0 ? -c / (2 * b) : null;
  const disc = b * b + a * c; if (disc < 0) return null; const t = (b + Math.sqrt(disc)) / a, u = (b - Math.sqrt(disc)) / a, ok = [t, u].filter((x) => x > 0); return ok.length ? Math.min(...ok) : null;
}

/** Seconds from now until it could be off the deck, 0 when it is flying, null when no catapult works for it. */
export function secondsToAir(s: SimState, d: Drone): number | null {
  if (airborne(d)) return 0; if (!onBoard(d)) return null;
  const off = AIR.launch.tension + AIR.launch.climbOut, at = d.place.kind === 'spot' ? d.place.spot : null; if (at === 'C1' || at === 'C2' || at === 'PAD') return off;
  const going = s.deck.moves.find((m) => m.drone === d.id)?.to, to = going === 'C1' || going === 'C2' || going === 'PAD' ? going : pickCatapult(s, d); if (!to) return null;
  const trip = previewMove(s, d.id, to); return trip.ok ? trip.seconds + off : null;
}

/** Seconds until it could shoot at (when armed for it) or look at this contact, if it was sent this moment. Null: never. */
export function secondsToReach(s: SimState, d: Drone, c: Contact): number | null {
  const ready = secondsToAir(s, d); if (ready === null) return null; const up = airborne(d) ? 0 : ready + AIR.launch.workUp;
  const arm = ARMS.find((a) => (d.stores[a.store] ?? 0) > 0 && a.against.includes(c.domain)), from = airborne(d) ? d.pose : s.ship;
  const t = chase(c.x + c.vx * up - from.x, c.y + c.vy * up - from.y, c.vx, c.vy, FLIGHT[d.type].cruise, arm ? arm.range * 0.8 : AIRFRAMES[d.type].vertical ? 0 : 500); return t === null ? null : up + t;
}
