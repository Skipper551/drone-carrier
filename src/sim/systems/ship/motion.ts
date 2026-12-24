import { SHIP } from '../../data/ship.ts';
import { TAU, approach, clamp, clamp01, cos, lerp, sin, wrapPi, wrapTau } from '../../core/math.ts';
import type { EnvState } from '../../types.ts';

/** The part of the ship that answers the helm. SimState.ship has all of these, and so has the preview's copy. */
export interface Hull { x: number; y: number; heading: number; speed: number; yawRate: number; rudder: number; roll: number; rollRate: number }

/** Piecewise linear lookup in a table sorted by its first column. */
export function table(rows: readonly (readonly [number, number])[], x: number): number {
  if (x <= rows[0]![0]) return rows[0]![1];
  for (let i = 1; i < rows.length; i++) { const [x1, y1] = rows[i]!, [x0, y0] = rows[i - 1]!; if (x <= x1) return lerp(y0, y1, (x - x0) / (x1 - x0)); }
  return rows[rows.length - 1]![1];
}

export function maxTurnRate(speed: number, steering: number): number { return table(SHIP.turnRate, speed) * steering; }

/** Lean the turn and any flooding would settle at. Positive = starboard down, so a starboard turn is negative. */
export function restingRoll(speed: number, yawRate: number, list: number): number { return list - SHIP.heelPerTurn * speed * yawRate; }

/**
 * One step of steering, speed and heel. The real ship and the helm preview both run this, so the
 * preview is what will happen (it only leaves out gusts and waves).
 * `vmax` is the speed the propulsion can hold, `drive` the share of propulsion power 0..1.
 */
export function advance(m: Hull, order: { heading: number; speed: number }, vmax: number, drive: number, steering: number, list: number, swellRoll: number, dt: number): void {
  // Helmsman: full rudder until the turn already under way would nearly finish the job.
  const rate = maxTurnRate(m.speed, steering), error = wrapPi(order.heading - m.heading);
  const wanted = clamp((error - m.yawRate * SHIP.rudderLead) / SHIP.rudderFull, -1, 1);
  m.rudder = approach(m.rudder, wanted, dt / SHIP.rudderTime);
  m.yawRate += (m.rudder * rate - m.yawRate) * (dt / SHIP.yawLag);
  m.heading = wrapTau(m.heading + m.yawRate * dt);

  // A hard turn scrubs off speed, whatever the engines do.
  const hard = rate > 1e-6 ? clamp01(Math.abs(m.yawRate) / Math.max(rate, 0.02)) : 0;
  const target = Math.min(order.speed, vmax) * (1 - SHIP.turnDrag * hard);
  const up = SHIP.accel * lerp(SHIP.accelFloor, 1, drive);
  m.speed = Math.max(0, m.speed + clamp((target - m.speed) * SHIP.settle, -SHIP.decel, up) * dt);

  m.x += sin(m.heading) * m.speed * dt; m.y += cos(m.heading) * m.speed * dt;

  const w = TAU / SHIP.roll.period;
  m.rollRate += (w * w * (restingRoll(m.speed, m.yawRate, list) + swellRoll - m.roll) - 2 * SHIP.roll.damping * w * m.rollRate) * dt;
  m.roll += m.rollRate * dt;
}

/** Share of head sea and beam sea on this heading, 0..1 each. */
function seaAngle(env: EnvState, heading: number): { ahead: number; beam: number; c: number } {
  const c = cos(env.waveFrom - heading), a = Math.abs(c);
  let f = 1; for (let i = 0; i < SHIP.sea.pitchFocus; i++) f *= a;
  return { ahead: f, beam: 1 - a * a, c };
}

/** Peak pitch, roll and heave the present sea gives on this heading and speed. */
export function seaMotion(env: EnvState, heading: number, speed: number): { pitch: number; roll: number; heave: number } {
  const k = SHIP.sea, a = seaAngle(env, heading);
  return {
    pitch: env.seaState * k.pitch * lerp(k.pitchBeam, 1, a.ahead) * lerp(k.pitchStill, a.c > 0 ? 1 : k.pitchRun, a.c > 0 ? speed / k.pitchSpeed : Math.min(1, speed / k.pitchSpeed)),
    roll: env.seaState * lerp(k.rollHead, k.rollBeam, a.beam),
    heave: env.seaState * k.heave,
  };
}
/** What deckMotion should come to on this heading and speed, 0..1 (more in a gale). */
export function expectedMotion(env: EnvState, heading: number, speed: number, heel = 0): number {
  const m = seaMotion(env, heading, speed);
  return (Math.max(m.pitch, m.roll * SHIP.rollShare) + Math.abs(heel) * SHIP.rollShare * 0.5) / SHIP.motionFull;
}

/** Move the swell phases on as the ship meets them: faster when she runs into the waves. */
export function advanceSwell(swell: number[], env: EnvState, heading: number, speed: number, dt: number): void {
  const c = cos(env.waveFrom - heading);
  SHIP.sea.waves.forEach(([w], i) => { swell[i] = wrapTau((swell[i] ?? 0) + (w + (w * w / 9.81) * speed * c) * dt); });
}
/** Combined swell, about -1..1, shifted by a phase. */
export function swellAt(swell: readonly number[], shift: number): number {
  let v = 0; SHIP.sea.waves.forEach(([, share], i) => { v += share * sin((swell[i] ?? 0) + shift); }); return v;
}
