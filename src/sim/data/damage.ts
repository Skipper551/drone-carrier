import type { DroneTypeId } from '../types.ts';

/** Tuning for hits, fire, smoke, water and magazines. Fire, smoke, heat, water and air are shares, 0..1. Seconds, metres. */

/** What one hit of energy 1 does. Energy 1 is one large flying munition, the "ordinary hit". */
export interface Strike {
  name: string;
  fire: number; smoke: number;
  /** Hole to the sea, share of a 480 m2 room per second. Only counts below the waterline. */
  hole: number;
  /** Share of the machinery lost at once, and of the hull. */
  health: number; hull: number;
  /** Reach on people, airframes and deck gear, and the chance that somebody at the centre is hurt. */
  radius: number; wound: number;
  /** Share of all this that also reaches the room below. */
  pierce: number;
}
const k = (name: string, fire: number, smoke: number, hole: number, health: number, hull: number, radius: number, wound: number, pierce: number): Strike => ({ name, fire, smoke, hole, health, hull, radius, wound, pierce });
export const STRIKES = {
  missile: k('Missile hit', 0.3, 0.35, 0.0095, 0.28, 0.05, 11, 0.4, 0),
  drone: k('Hostile drone hit', 0.3, 0.3, 0.007, 0.25, 0.04, 11, 0.4, 0),
  bomb: k('Bomb hit', 0.28, 0.35, 0.003, 0.3, 0.05, 13, 0.45, 0.6),
  torpedo: k('Torpedo hit', 0.12, 0.25, 0.014, 0.45, 0.12, 12, 0.45, 0),
  seeker: k('Seeker hit', 0.12, 0.12, 0.001, 0.08, 0.008, 5, 0.18, 0),
  shell: k('Shell hit', 0.1, 0.1, 0.0015, 0.08, 0.01, 6, 0.2, 0),
  crash: k('Crash', 0.24, 0.2, 0, 0.06, 0.005, 9, 0.12, 0),
  cookoff: k('Weapons cooked off', 0.4, 0.4, 0.002, 0.35, 0.04, 14, 0.5, 0.25),
} as const satisfies Record<string, Strike>;
export type StrikeKind = keyof typeof STRIKES;

export const HIT = {
  /** Share of the wounded who are killed outright. */
  killed: 0.18,
  /** Airframe hull and deck gear lost at the centre. */
  airframe: 1.15, gear: 0.9,
  /** Loose metal on the deck keeps tows and landings away for this long, within this radius. */
  debris: 40, debrisR: 3,
};

export const FIRE = {
  /** Growth per second for a room of fuel 1 with fresh air. It grows like a rumour: slow, fast, then there is no more room. */
  growth: 0.045,
  /** Heat at which a room without fire catches, and how big it starts. */
  ignite: 0.46, spark: 0.05,
  /** Each battery that is charging or hot, and each live load, adds this much fuel. */
  battery: 0.04, live: 0.12,
  /** Once everything has burnt the fire dies down by this much a second. */
  burntOut: 0.004,
  /** Without air it grows by nothing below `airNone`, by the full rate above `airFull`, and shrinks by `starve`. */
  airNone: 0.25, airFull: 0.65, starve: 0.016,
  /** Water in the room from this level puts it out. */
  drown: 0.35, drownRate: 0.05,
  /** Hoses do less against a big fire. */
  hoseLoss: 0.55,
  /** Machinery lost per second at full fire, and how much slower steel decks and hangars go. */
  harm: 0.0068, sturdy: 0.5,
  /** Air used per second at full fire in a 480 m2 room. */
  air: 0.011,
  /** Drones this close to the seat are in it, and how much further a full fire reaches. */
  reach: 9, spread: 26, airframe: 0.004,
  /** Room for hoses: teams that can work side by side below, and in the hangar and on deck. */
  room: 2, roomBig: 3,
};

export const HEAT = {
  /** Heat runs up to 1.25 times the fire, at this rate. */
  rise: 0.02, top: 1.25,
  /** Cooling per second: always, with full life support, and on the open deck. */
  cool: 0.0016, coolVent: 0.001, coolDeck: 0.008,
  /** Hoses cool a room that is out. */
  hose: 0.012,
  /** Conduction per second: a whole shared bulkhead (24 m), a whole deck above or below, an open door. */
  wall: 0.007, up: 0.006, down: 0.002, door: 0.009,
  /** Share of what flows out that the hot side really loses. The fire makes more. */
  loss: 0.15,
  /** Too hot to leave alone: it would catch again. */
  safe: 0.32,
};

export const SMOKE = {
  make: 0.055, clear: 0.0025, vent: 0.012,
  /** Exchange through a door per second: open, shut. Ladders draw it up. */
  open: 0.035, shut: 0.002, up: 1.5, down: 0.3,
};

export const AIR = {
  /** Used by one person per second in a 480 m2 room. */
  person: 0.00024,
  open: 0.05, shut: 0.004, vent: 0.012,
  /** People faint below this. */
  faint: 0.14,
};

export const WATER = {
  open: 0.03, shut: 0.0012, down: 0.02,
  /** Machinery drowns above this level, this fast at full. */
  harmFrom: 0.3, harm: 0.012,
  /** Square metres' worth of water per second with full power, people and a healthy pump room. */
  pump: 3.6,
  /** Life support notches for full pumps, and what is left when nobody mans the pump room. */
  pumpNotches: 2, unmanned: 0.55,
  /** One hosing team fills a 480 m2 room by this much a second. In the hangar most of it runs off. */
  hose: 0.0008, hangarRunOff: 0.004,
  /** Holes on the low side drink more, per degree of list. */
  listHole: 0.05,
};

/** Water moments. Room area times fill times arm: metres cubed per degree. */
export const LIST = {
  perDegree: 960, trimPerDegree: 38900,
  /** The ship leans further than the moment alone says, and lets go near this many degrees of moment. */
  limit: 22,
  settle: 14,
  capsize: 22, sink: 0.5,
  /** Hangar water sits high and half of it is off the ship again. */
  hangar: 0.3,
  /** A full tank row, in degrees of moment, seconds to fill it, and its share of `sunk`. */
  ballast: 7, ballastTime: 70, ballastWeight: 0.06,
};

export const MAGAZINE = {
  /** It warms up above this heat, this fast, and faster when it burns itself. */
  from: 0.22, heat: 0.015, burning: 0.02, cool: 0.004,
  /** Seconds to flood one. Cannot be undone, only stopped early. */
  flood: 20, water: 0.7,
  /** Seconds from the explosion to the end of the watch. */
  end: 6,
  /** Share of the people in and around it who die. */
  killed: 0.7,
  /** Looked at every this many seconds while something burns. */
  look: 3,
  /** A warning comes when the forecast says it goes within this time, and still says so with a crew this much better than it is. */
  sure: 0.99, within: 240, better: 1.3,
  /** This close there is no time for second thoughts, and said again at these marks. */
  near: 95, again: [120, 60, 30],
};

/** Live weapons on a drone in the fire: seconds to go, and the fire that starts and stops the clock. */
export const COOKOFF = { seconds: 45, start: 0.3, stop: 0.2, energy: { strike: 1.1, subhunter: 0.9, swarm: 0.8 } as Partial<Record<DroneTypeId, number>>, light: 0.45 };
/** Three or more fast chargers warm the charger room, per second and charger above two. */
export const CHARGER_HEAT = { from: 3, rate: 0.0022, warn: 0.3 };
/** Shut and sealed doors keep heat in: a room full of running machinery warms up. */
export const MACHINES = { rooms: ['RCT', 'ENP', 'ENS', 'CHG'], rate: 0.0011, top: 0.42 };
/** Energy of a crash on deck: the airframe itself, a full battery, live weapons. */
export const CRASH = { empty: 0.35, battery: 0.5, armed: 0.5 };
/**
 * A battery that has been in a fire or a crash can light again for `hot` seconds after the flames are out, with
 * `relight` as the chance per second. A hose on it cools it `cooled` times faster.
 */
export const BATTERY = { least: 0.25, from: 0.2, hot: 160, relight: 0.007, spark: 0.1, cooled: 5 };
