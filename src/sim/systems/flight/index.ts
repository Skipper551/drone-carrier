import { sinkBuoys } from './special.ts';
import { approach, bearing, dirWorld, hypot } from '../../core/math.ts';
import { DT, airborne, keepPrev } from '../../core/state.ts';
import { AIRFRAMES } from '../../data/airframes.ts';
import { QUEUE } from '../../data/deck.ts';
import { AIR, FLIGHT } from '../../data/flight.ts';
import type { Drone, SimState, Vec2 } from '../../types.ts';
import { drainFactor, drainRate, marginSeconds, secondsLeft } from './energy.ts';
import { updateLinks } from './link.ts';
import { lose } from './losses.ts';
import { stepCatapults, stepLaunch } from './launch.ts';
import { sendHome, stepReturn, stepStation, stepTransit } from './missions.ts';
import { deliverOrders } from './orders.ts';
import { call, lastAbout, percent } from './radio.ts';
import { sendNextIn, stepFinal, stepGoAround, stepInbound, stepRollout, stepStack } from './recovery.ts';
import { unload } from './tasks.ts';
import { stepHover, stepPadApproach } from './vertical.ts';

export { flightOrders } from './orders.ts';

/**
 * The air life of every drone, from the catapult to the wire. `drone.phase` names the stage and
 * `drone.leg` the step within it (listed at the top of launch.ts and recovery.ts). Positions while
 * flying are in the world frame, and everything near the ship is worked out against the ship as
 * she is this very step, so the strip may move and turn under a drone on final.
 */
export function flightSystem(s: SimState): void {
  stepCatapults(s); sendNextIn(s); sinkBuoys(s);
  for (const d of s.drones) {
    const p = d.pose;
    // A wreck and a drone waiting for its tow lie still. Views must not keep replaying the last slide.
    if (d.phase === 'none') { if (d.stores.people) unload(s, d); if (d.place.kind === 'strip' || d.place.kind === 'wreck') keepPrev(p); continue; }
    const vel: Vec2 = { x: (p.x - p.px) / DT, y: (p.y - p.py) / DT };
    if (d.phase !== 'launch' || airborne(d)) keepPrev(p);
    if (d.hours === 0 && airborne(d) && d.phase !== 'launch' && d.speed === 0) joinInFlight(s, d, vel);
    if (airborne(d)) { useBattery(s, d); if (!airborne(d)) continue; if (d.battery <= 0 && goingDown(s, d)) continue; }
    move(s, d, vel); if (airborne(d) && SMOOTH.includes(d.phase)) smooth(d, vel);
  }
  updateLinks(s, (d) => deliverOrders(s, d));
  // An order from the player is carried out once the drone is on station, or waits to land. A while later the rules may have it back.
  for (const d of s.drones) if (d.manual && airborne(d)) {
    if (d.manualUntil === 0 && (d.phase === 'station' || (d.phase === 'marshal' && d.leg === 0 && !d.cleared))) d.manualUntil = s.time + QUEUE.manualHold;
    else if (d.manualUntil > 0 && s.time > d.manualUntil) { d.manual = false; d.manualUntil = 0; }
  }
}

/** Drones from the last watch appear in mid flight, already up to speed. */
function joinInFlight(s: SimState, d: Drone, vel: Vec2): void {
  const p = d.pose; d.speed = FLIGHT[d.type].cruise; if (d.phase === 'return') p.h = p.ph = bearing(p.x, p.y, s.ship.x, s.ship.y);
  const u = dirWorld(p.h); vel.x = u.x * d.speed; vel.y = u.y * d.speed;
}
/** Where one way of steering hands over to another, the flight path bends and never breaks. */
const SMOOTH: Drone['phase'][] = ['transit', 'station', 'return', 'marshal', 'waveOff', 'bolter'];
function smooth(d: Drone, vel: Vec2): void {
  const p = d.pose, ax = (p.x - p.px) / DT - vel.x, ay = (p.y - p.py) / DT - vel.y, a = hypot(ax, ay), most = AIR.bend * DT; if (a <= most) return;
  p.x = p.px + (vel.x + (ax / a) * most) * DT; p.y = p.py + (vel.y + (ay / a) * most) * DT;
}

function move(s: SimState, d: Drone, vel: Vec2): void {
  const up = AIRFRAMES[d.type].vertical;
  switch (d.phase) {
    case 'launch': stepLaunch(s, d); break;
    case 'transit': d.phaseT += DT; stepTransit(s, d); break;
    case 'station': d.phaseT += DT; stepStation(s, d); break;
    case 'return': d.phaseT += DT; stepReturn(s, d); break;
    case 'marshal': if (d.leg === 0) stepStack(s, d); else if (up) stepPadApproach(s, d, vel); else stepInbound(s, d, vel); break;
    case 'final': if (up) stepPadApproach(s, d, vel); else stepFinal(s, d, vel); break;
    case 'hover': stepHover(s, d, vel); break;
    case 'waveOff': case 'bolter': stepGoAround(s, d); break;
    case 'rollout': stepRollout(s, d); break;
    case 'none': break;
  }
}

/** Drain, and say so in time. Below the last safe margin the drone turns for home by itself. */
function useBattery(s: SimState, d: Drone): void {
  d.battery = Math.max(0, d.battery - drainRate(d, drainFactor(d)) * DT); d.hours += DT / 3600;
  const k = AIR.battery, out = d.phase === 'transit' || d.phase === 'station';
  if (d.calls < 1 && (out || d.phase === 'return') && marginSeconds(s, d) < k.low) { d.calls = 1; call(s, d, 'warn', out ? `${d.tail} getting low, ${Math.max(0, Math.round(marginSeconds(s, d)))} seconds to spare.` : `${d.tail} is short, ${percent(d.battery)}. It needs the strip as soon as it gets here.`); }
  if (d.calls < 2 && out && marginSeconds(s, d) < k.bingo) { d.calls = 2; sendHome(s, d, { by: 'auto', why: 'Just enough battery to get home' }, `${d.tail} heading home by itself, ${percent(d.battery)} left.`); }
  if (d.calls < 3 && d.phase === 'marshal' && d.leg === 0 && !d.cleared && secondsLeft(d, AIR.drain.marshal) < k.last) { d.calls = 3; call(s, d, 'bad', `${d.tail} must land now. ${Math.round(secondsLeft(d, AIR.drain.marshal))} seconds of battery.`); }
}

/** Battery flat: it glides down and is lost, unless it is already over the wires. */
function goingDown(s: SimState, d: Drone): boolean {
  // A lifter with a dead battery cannot hang over a pad that turns away under it.
  if ((d.phase === 'final' && !AIRFRAMES[d.type].vertical) || (d.phase === 'hover' && d.leg === 1) || (d.phase === 'bolter' && d.leg === 0) || (d.phase === 'launch' && d.leg === 3)) return false;
  const p = d.pose, vx = approach(d.speed, 45, 6 * DT); d.speed = vx; d.cleared = false; d.approach = null;
  const u = dirWorld(p.h); p.x += u.x * vx * DT; p.y += u.y * vx * DT; p.z -= Math.min(p.z, 14 * DT);
  if (p.z > 0) return true;
  const waited = d.waiting !== null ? ` It had been in the stack for ${minutes(s.time - d.waiting)}.` : d.phase === 'return' ? ` It was ${(hypot(p.x - s.ship.x, p.y - s.ship.y) / 1000).toFixed(1)} km short of the ship.` : '';
  const text = d.link === 'lost' ? `${d.tail} has not come back. Its battery is flat by now.` : `${d.tail} is in the sea, battery flat.${waited}`;
  lose(s, d, d.link === 'lost' ? 'Never came back' : 'Ditched, battery flat', text, 'ditch', lastAbout(s, d)); return true;
}
const minutes = (t: number): string => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
