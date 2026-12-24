import { reason, report } from '../../core/log.ts';
import { KN, TAU, clamp, wrapTau } from '../../core/math.ts';
import { DT, systemHealth } from '../../core/state.ts';
import { isNumber, no, OK, type Handlers } from '../../core/orders.ts';
import { LIGHTS, SHIP } from '../../data/ship.ts';
import type { SimState } from '../../types.ts';
import { maxSpeedFor, notchesForSpeed } from '../power/api.ts';
import { driveNow, nightNow, windOver } from './api.ts';
import { advance, advanceSwell, restingRoll, seaMotion, swellAt } from './motion.ts';
import { stepWeather, windNow } from './weather.ts';

export { setWeather, type WeatherChange } from './weather.ts';

/** Weather, then the ship's answer to helm, engines and sea, then the wind over her deck. */
export function shipSystem(s: SimState): void {
  const S = s.ship;
  S.px = S.x; S.py = S.y; S.pheading = S.heading; S.proll = S.roll; S.ppitch = S.pitch; S.pheave = S.heave;
  stepWeather(s);

  const sea = seaMotion(s.env, S.heading, S.speed);
  advanceSwell(S.swell, s.env, S.heading, S.speed, DT);
  advance(S, { heading: S.orderedHeading, speed: S.orderedSpeed }, maxSpeedFor(s, s.power.got.propulsion), driveNow(s), systemHealth(s, 'steering'), S.list, sea.roll * swellAt(S.swell, 0.9), DT);

  // Pitch follows the slope of the swell, heave its height, a quarter wave apart.
  const w = TAU / SHIP.pitch.period, slope = S.trim + sea.pitch * swellAt(S.swell, 0);
  S.pitchRate += (w * w * (slope - S.pitch) - 2 * SHIP.pitch.damping * w * S.pitchRate) * DT;
  S.pitch += S.pitchRate * DT;
  S.heave += (sea.heave * swellAt(S.swell, -1.5) - S.heave) * Math.min(1, DT * 2);

  // Remember recent peaks of motion, not steady lean: list and heel are judged on their own.
  const lean = restingRoll(S.speed, S.yawRate, S.list), now = Math.max(Math.abs(S.pitch - S.trim), Math.abs(S.roll - lean) * SHIP.rollShare) / SHIP.motionFull;
  S.deckMotion = Math.max(now, S.deckMotion * (1 - DT / SHIP.motionMemory));

  const wind = windNow(s); S.wod = windOver(wind.from, wind.speed, S.heading, S.speed);
}

export const shipOrders: Handlers = {
  lights(s, o, src) {
    const S = s.ship, to = o.to; if (!Object.hasOwn(LIGHTS, to)) return no(reason('badLights', 'Dark, landing lights or floodlights', [{ kind: 'ship', id: 0 }])); if (S.lights === to) return OK;
    S.lights = to; s.deck.rev++;
    if (nightNow(s) > 0.3) report(s, 'info', 'Deck', to === 'dark' ? 'Deck lights out. Hard to see us now, and hard to see anything here.' : to === 'landing' ? 'Landing lights on.' : 'Floodlights on. We are seen from far away.', { cause: src, ref: { kind: 'ship', id: 0 } });
    return OK;
  },
  helm(s, o, src) {
    const S = s.ship;
    for (const v of [o.heading, o.speed]) if (v !== undefined && !(isNumber(v) && Math.abs(v) < 1e6)) return no(reason('badHelm', 'That is not a course', [{ kind: 'ship', id: 0 }]));
    if (o.heading === undefined && o.speed === undefined) return no(reason('badHelm', 'Give a course or a speed', [{ kind: 'ship', id: 0 }]));
    if (o.heading !== undefined) S.orderedHeading = wrapTau(o.heading);
    if (o.speed !== undefined) {
      S.orderedSpeed = clamp(o.speed, 0, SHIP.topSpeed);
      const can = maxSpeedFor(s, s.power.got.propulsion), need = notchesForSpeed(s, S.orderedSpeed), has = s.power.got.propulsion;
      if (S.orderedSpeed > can + 0.3 * KN) report(s, 'info', 'Engineering', `${Math.round(S.orderedSpeed / KN)} knots needs ${need} on propulsion. With ${has} she makes ${Math.round(can / KN)}.`, { cause: src, ref: { kind: 'bus', id: 'propulsion' } });
    }
    return OK;
  },
};
