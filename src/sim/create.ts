import { AIRFRAMES } from './data/airframes.ts';
import { BOT_HOMES, COMPS, DOORS, HANGAR_DROP, LIFTS, MOUNTS } from './data/layout.ts';
import type { AirgroupEntry, ScenarioDef } from './data/scenario.ts';
import { DEG, KN } from './core/math.ts';
import { seedStreams } from './core/rng.ts';
import { pose, spotDef } from './core/state.ts';
import { makeTeams } from './systems/crew/people.ts';
import { freshRule } from './systems/rules/make.ts';
import { allocate } from './systems/power/api.ts';
import { steadyWind } from './systems/ship/api.ts';
import type { BusId, Drone, LiftId, SimState } from './types.ts';

export const STATE_VERSION = 2;

export function makeDrone(id: number, e: AirgroupEntry): Drone {
  const a = AIRFRAMES[e.type], load = a.loadouts.find((l) => l.id === e.loadout) ?? a.loadouts[0]!;
  const spot = e.spot ? spotDef(e.spot) : null, air = e.air;
  const p = spot ? pose(spot.x, spot.y, spot.level === 1 ? -HANGAR_DROP : 0, spot.h) : pose(air?.x ?? 0, air?.y ?? 0, air?.z ?? 300, 0);
  const fold = a.folds && spot && !e.spread ? 1 : 0;
  return {
    id, type: e.type, tail: `${a.letter}-${String(e.num).padStart(2, '0')}`,
    level: spot?.level ?? 0, place: spot ? { kind: 'spot', spot: spot.id } : { kind: 'air' },
    pose: p, frame: spot ? 'ship' : 'world', speed: 0,
    battery: e.battery ?? 1, hull: e.hull ?? 1, wear: e.wear ?? 0,
    fold, foldTarget: fold === 1 ? 1 : 0,
    loadout: load.id, stores: { ...load.stores }, armed: load.armed,
    job: null, charge: 0, chargeRate: 0, chargeAt: 0,
    phase: spot ? 'none' : air?.phase ?? 'station', phaseT: 0, leg: 0, cleared: false, approach: null, waiting: null, calls: 0,
    mission: e.mission ?? null, pendingMission: null, plan: [], recoverTo: null,
    manual: false, manualUntil: 0, lashed: false, cookoff: null, hotUntil: 0, landing: null,
    waypoint: null, bolters: 0, link: 'good', linkLostAt: null, linkVia: null,
    lastKnown: { x: p.x, y: p.y, z: p.z, h: p.h, t: 0, battery: e.battery ?? 1 },
    units: e.type === 'swarm' ? 12 : 1, unitsHome: 0, cause: null,
    sorties: 0, hours: 0, kills: 0, history: [], nextShot: 0,
  };
}

export function createState(def: ScenarioDef, seed: number): SimState {
  const h = def.ship.heading * DEG, u = def.ship.speed * KN, wind = def.env.windSpeed * KN, from = def.env.windFrom * DEG;
  const zero = (): Record<BusId, number> => ({ propulsion: 0, catapults: 0, charging: 0, sensors: 0, weapons: 0, life: 0 });
  const want = { propulsion: 5, catapults: 3, charging: 3, sensors: 2, weapons: 2, life: 2, ...def.power };
  const s: SimState = {
    version: STATE_VERSION, seed: seed >>> 0, tick: 0, time: 0, nextId: 1, rng: seedStreams(seed),
    scenario: { id: def.id, vars: { ...def.vars }, fired: [], coach: null },
    outcome: null, confidence: def.confidence ?? 100, confidenceLog: [], score: 0, stats: {},
    env: {
      windFrom: from, windSpeed: wind, windFromTarget: from, windSpeedTarget: wind, gust: 0,
      seaState: def.env.seaState, seaStateTarget: def.env.seaState, waveFrom: (def.env.waveFrom ?? def.env.windFrom) * DEG,
      rain: def.env.rain ?? 0, rainTarget: def.env.rain ?? 0, fog: def.env.fog ?? 0, fogTarget: def.env.fog ?? 0, hour: def.env.hour ?? 10,
      rate: { windFrom: 0, windSpeed: 0, seaState: 0, rain: 0, fog: 0 },
    },
    ship: {
      x: 0, y: 0, px: 0, py: 0, heading: h, pheading: h, speed: u, yawRate: 0, rudder: 0, orderedHeading: h, orderedSpeed: u, lights: def.ship.lights ?? 'landing',
      roll: 0, proll: 0, rollRate: 0, pitch: 0, ppitch: 0, pitchRate: 0, heave: 0, pheave: 0, list: 0, trim: 0, swell: [0, 2.1, 4.4],
      wod: { speed: 0, from: 0, cat: { head: 0, cross: 0 }, strip: { head: 0, cross: 0 } }, deckMotion: 0, hull: 1,
    },
    power: {
      reactorMax: 18, available: 18, want, got: zero(), priority: ['life', 'propulsion', 'weapons', 'sensors', 'catapults', 'charging'],
      push: false, heat: 0, scram: 0, capReserve: 0.3, shed: [], capacitor: def.capacitor ?? 1,
    },
    sensors: { radar: 'on', jam: false, signature: 1 },
    deck: {
      rev: 1, seen: '', moves: [], hazards: [], closedSpots: {}, stack: [],
      lifts: (Object.keys(LIFTS) as LiftId[]).map((id) => ({ id, pos: 0, ppos: 0, target: 0, health: 1, claim: null, cause: null })),
      cats: (['C1', 'C2'] as const).map((id) => ({ id, health: 1, phase: 'idle', t: 0 })),
      strip: { health: 1, claim: null, foul: [], touchedAt: -1000, closed: null },
      bots: [],
    },
    drones: [], comps: COMPS.map((c) => ({ id: c.id, fire: 0, smoke: 0, water: 0, heat: 0, breach: 0, health: 1, flooding: false, air: 1, worst: 1, seat: { x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2 }, because: null })),
    doors: DOORS.map((d) => ({ id: d.id, state: 'open', cause: null })), teams: makeTeams(seed),
    damage: { ballast: { port: 0, starboard: 0, fill: 'none' }, pumps: 1, sunk: 0, hits: 0, doom: null, told: {} }, crewAuto: true,
    mounts: MOUNTS.map((m) => ({ id: m.id, kind: m.kind, mode: 'hold', health: 1, ready: 0, reload: 0, heat: 0, aim: m.arc, paim: m.arc, elev: 0, targets: [], burst: null, request: null, firing: false, reloadTeam: null, why: null, cause: null })),
    magazines: [{ id: 'magFwd', stores: {}, flooding: 0, danger: 0 }, { id: 'magAft', stores: {}, flooding: 0, danger: 0 }],
    projectiles: [], clouds: [], buoys: [], actors: [], enemy: { seenAt: null, x: 0, y: 0, vx: 0, vy: 0, err: 0, by: null }, contacts: [], contactTruth: {}, taskings: [],
    rules: [], clashes: [], ruleLoad: { capacity: 12, delay: 0, next: 0 }, ruleLog: [], ruleAsks: [], reports: [], events: [], eventSeq: 0,
  };
  for (const h of BOT_HOMES) s.deck.bots.push({ id: s.nextId++, pose: pose(h.x, h.y, h.level === 1 ? -HANGAR_DROP : 0, h.h), level: h.level, moveId: null, health: 1, path: [], dist: 0 });
  for (const e of def.airgroup) s.drones.push(makeDrone(s.nextId++, e));
  for (const r of def.rules ?? []) s.rules.push(freshRule(s.nextId++, r));
  // Views may look before the first step, so power and wind must already be right.
  s.power.got = allocate(s.power.available, s.power.want, s.power.priority);
  s.ship.wod = steadyWind(s, h, u);
  return s;
}
