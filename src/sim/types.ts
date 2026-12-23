/**
 * Shared simulation state. Plain JSON only: no classes, Maps, functions or undefined holes.
 *
 * Units: metres, seconds, m/s, radians. Batteries, health, progress and risk are 0..1.
 * World frame: x east, y north. Compass angles: clockwise from north (0 = north, PI/2 = east).
 * Ship frame:  x forward, y starboard, origin amidships. Deck headings: 0 = towards the bow,
 *              clockwise seen from above (PI/2 = towards starboard).
 */

export interface Vec2 { x: number; y: number }

/** A moving thing. `p*` is the pose at the previous step so views can interpolate. */
export interface Pose {
  x: number; y: number; z: number; h: number;
  px: number; py: number; pz: number; ph: number;
}

// ---------------------------------------------------------------- identity

export type DroneTypeId =
  | 'scout' | 'interceptor' | 'lifter' | 'relay'
  | 'strike' | 'jammer' | 'subhunter' | 'swarm';

export type BusId = 'propulsion' | 'catapults' | 'charging' | 'sensors' | 'weapons' | 'life';

/** 0 = flight deck, 1 = hangar deck, 2 = engineering deck. */
export type Level = 0 | 1 | 2;

/** Anything a drone can be parked on: parking spots, lifts, catapults, the pad, hangar bays. */
export type SpotId = string;

export type RngStream = 'env' | 'flight' | 'combat' | 'damage' | 'crew' | 'director' | 'misc';

export type OrderSource =
  | { by: 'player' }
  | { by: 'rule'; ruleId: number }
  | { by: 'auto'; why: string }
  | { by: 'scenario' };

// ---------------------------------------------------------------- environment and ship

export interface EnvState {
  /** True wind: direction it blows FROM (compass) and speed. */
  windFrom: number; windSpeed: number;
  /** Slow targets the wind drifts towards (set by scenario weather timeline). */
  windFromTarget: number; windSpeedTarget: number; gust: number;
  /** Significant wave height in metres and direction waves come from. */
  seaState: number; seaStateTarget: number; waveFrom: number;
  rain: number; rainTarget: number;
  fog: number; fogTarget: number;
  /** 0..24 local clock, drives light. */
  hour: number;
}

export interface ShipState {
  x: number; y: number; px: number; py: number;
  heading: number; pheading: number;
  speed: number; yawRate: number; rudder: number;
  orderedHeading: number; orderedSpeed: number;
  /** Positive roll = starboard down. Positive pitch = bow up. Radians. */
  roll: number; proll: number; rollRate: number;
  pitch: number; ppitch: number;
  /** Static list and trim from flooding. */
  list: number; trim: number;
  /** Apparent wind in ship axes: velocity of the air over the deck. ahead > 0 = headwind. */
  wod: { ahead: number; cross: number; speed: number; from: number };
  /** Recent peak deck motion 0..1, used by launch and landing limits. */
  deckMotion: number;
  hull: number;
}

// ---------------------------------------------------------------- power

export interface PowerState {
  reactorMax: number;
  /** Notches available now after damage, push and scram. */
  available: number;
  /** Notches the player asked for, per bus. */
  want: Record<BusId, number>;
  /** Notches actually supplied after shedding. */
  got: Record<BusId, number>;
  /** Highest priority first. */
  priority: BusId[];
  push: boolean; heat: number; scram: number;
  /** Catapult and railgun capacitor bank, 0..1. */
  capacitor: number;
}

// ---------------------------------------------------------------- deck

export type LiftId = 'L1' | 'L2';

export interface LiftState {
  id: LiftId;
  /** 0 = flush with flight deck, 1 = flush with hangar deck. Between = moving. */
  pos: number; ppos: number; target: 0 | 1;
  health: number;
  drone: number | null;
}

export interface CatState {
  id: 'C1' | 'C2';
  health: number;
  /** Idle, charging for a waiting drone, firing. */
  phase: 'idle' | 'tension' | 'firing';
  t: number;
  drone: number | null;
}

export interface TowBot {
  id: number; pose: Pose; level: 0 | 1;
  moveId: number | null;
  health: number;
}

/** A tow in progress or waiting. Multi-level trips are split into legs by the deck system. */
export interface Move {
  id: number; drone: number;
  to: SpotId; finalTo: SpotId; via: LiftId | null;
  source: OrderSource;
  phase: 'waiting' | 'botTravel' | 'coupling' | 'towing' | 'uncoupling';
  bot: number | null;
  path: Vec2[]; dist: number; length: number; t: number;
  /** Why it is waiting, for the player. */
  blockedBy: number[]; blockedWhy: string | null;
  priority: number; createdAt: number;
}

export interface StripState {
  health: number;
  /** Drone currently cleared to land or rolling out. */
  user: number | null;
  /** Things fouling the strip right now: drone ids. */
  foul: number[];
  closedWhy: string | null;
}

export interface DeckState {
  lifts: LiftState[]; cats: CatState[]; strip: StripState;
  bots: TowBot[]; moves: Move[];
  /** Spots out of action: id -> reason. */
  closedSpots: Record<SpotId, string>;
  /** Marshal stack, first in line first. Drone ids. */
  stack: number[];
  autoLand: boolean;
}

// ---------------------------------------------------------------- drones

export type DronePlace =
  | { kind: 'spot'; spot: SpotId }
  | { kind: 'tow'; move: number }
  | { kind: 'strip' }
  | { kind: 'air' }
  | { kind: 'gone'; how: string; at: number };

export type FlightPhase =
  | 'none' | 'launch' | 'transit' | 'station' | 'return'
  | 'marshal' | 'final' | 'rollout' | 'lost';

export type LoadoutId = string;

export type Mission =
  | { kind: 'scout'; x: number; y: number; r: number }
  | { kind: 'patrol'; x: number; y: number; r: number }
  | { kind: 'escort'; target: number }
  | { kind: 'intercept'; contact: number }
  | { kind: 'attack'; contact: number }
  | { kind: 'relay'; x: number; y: number }
  | { kind: 'jam'; x: number; y: number }
  | { kind: 'listen'; x: number; y: number; r: number }
  | { kind: 'rescue'; contact: number }
  | { kind: 'deliver'; target: number };

export interface DroneJob {
  /** Hands-on work at a spot that needs people or a charger. */
  kind: 'loadout' | 'repair' | 'reload';
  progress: number; need: number;
  loadout: LoadoutId | null;
}

export interface Drone {
  id: number; type: DroneTypeId; tail: string;
  level: 0 | 1;
  place: DronePlace;
  /** Ship frame while aboard, world frame while place.kind === 'air'. z above the sea or deck. */
  pose: Pose; frame: 'ship' | 'world';
  speed: number;
  battery: number; hull: number; wear: number;
  /** 0 = wings spread, 1 = folded. */
  fold: number; foldTarget: 0 | 1;
  loadout: LoadoutId; stores: Record<string, number>;
  /** Live weapons on board. Dangerous near fire. */
  armed: boolean;
  job: DroneJob | null;
  charging: boolean;
  phase: FlightPhase; phaseT: number;
  mission: Mission | null;
  waypoint: Vec2 | null;
  bolters: number;
  link: 'good' | 'weak' | 'lost'; linkLostAt: number | null;
  lastKnown: { x: number; y: number; z: number; h: number; t: number; battery: number };
  /** Swarm racks: small units still in this group. 1 for ordinary airframes. */
  units: number;
  /** Rule or default currently driving this drone. */
  cause: OrderSource | null;
  sorties: number; hours: number; kills: number;
  history: { t: number; text: string }[];
}

// ---------------------------------------------------------------- compartments and crew

export type SystemId =
  | 'reactor' | 'engines' | 'steering' | 'capacitors' | 'chargers' | 'sensors'
  | 'pumps' | 'life' | 'magFwd' | 'magAft' | 'ops' | 'sickbay' | 'workshop' | 'quarters'
  | 'hangar' | 'deck' | 'stores';

export interface CompState {
  id: string;
  fire: number; smoke: number; water: number; heat: number;
  /** Hole to the sea: water per second at zero list. */
  breach: number;
  /** Health of the system housed here. */
  health: number;
  flooding: boolean;
}

export interface DoorState { id: string; sealed: boolean; }

export type TeamKind = 'deck' | 'repair' | 'engineering' | 'medical' | 'operations';

export type CrewTask =
  | { kind: 'standby' }
  | { kind: 'rest' }
  | { kind: 'handle'; level: 0 | 1 }
  | { kind: 'service'; drone: number }
  | { kind: 'firefight'; comp: string }
  | { kind: 'patch'; comp: string }
  | { kind: 'fix'; comp: string }
  | { kind: 'clear'; drone: number }
  | { kind: 'reload'; mount: string }
  | { kind: 'treat'; comp: string }
  | { kind: 'man'; comp: string };

export interface CrewMember { name: string; state: 'fit' | 'hurt' | 'dead'; hurtAt: number | null }

export interface Team {
  id: number; kind: TeamKind; callsign: string;
  lead: { name: string; skill: number };
  members: CrewMember[];
  fatigue: number;
  comp: string;
  pose: Pose;
  /** Compartments still to walk through. */
  route: string[];
  task: CrewTask; taskSource: OrderSource;
  progress: number;
  trapped: boolean;
}

// ---------------------------------------------------------------- weapons

export type MountId = string;
export type WeaponKind = 'gun' | 'laser' | 'sam' | 'swarm' | 'rail' | 'decoy';
export type FireMode = 'hold' | 'ask' | 'free';

export interface MountState {
  id: MountId; kind: WeaponKind;
  mode: FireMode;
  health: number; ready: number; reload: number;
  heat: number;
  /** Where it points now, ship frame. */
  aim: number;
  target: number | null;
  /** Set when mode is 'ask' and the mount wants permission. */
  request: { contact: number; since: number } | null;
  firing: boolean;
  why: string | null;
}

export type ProjectileKind = 'round' | 'sam' | 'seeker' | 'slug' | 'torpedo' | 'decoy' | 'missile' | 'bomb';

export interface Projectile {
  id: number; kind: ProjectileKind; side: 'own' | 'hostile';
  pose: Pose; vx: number; vy: number; vz: number;
  /** Truth id this seeker is chasing: actor id, drone id, or 0 for the ship. */
  target: number | null; targetKind: 'actor' | 'drone' | 'ship' | 'decoy' | 'none';
  salvo: number; seed: number; age: number; life: number; damage: number;
}

// ---------------------------------------------------------------- other vessels, aircraft and the picture

export type ActorKind =
  | 'freighter' | 'trawler' | 'liner' | 'yacht'            // neutral or to be protected
  | 'airliner' | 'surveyDrone'
  | 'recon' | 'loiter' | 'bomber' | 'raider' | 'corvette' | 'jamDrone' | 'submarine'
  | 'survivors' | 'wreck';

export interface Actor {
  id: number; kind: ActorKind; side: 'neutral' | 'friendly' | 'hostile';
  name: string;
  pose: Pose; speed: number; hull: number;
  orders: { kind: string; x: number; y: number; target: number | null };
  stores: Record<string, number>; t: number; dead: boolean;
}

export interface Contact {
  id: number;
  /** Truth behind it. Views and rules must not read this; null for false echoes. */
  truth: { kind: 'actor' | 'drone' | 'projectile' | 'none'; id: number };
  domain: 'air' | 'surface' | 'sub' | 'missile';
  x: number; y: number; z: number; vx: number; vy: number;
  err: number;
  guess: 'unknown' | 'friendly' | 'neutral' | 'hostile'; confidence: number;
  label: string; playerId: 'friendly' | 'neutral' | 'hostile' | null;
  seenAt: number; firstSeen: number;
  jammed: boolean;
}

// ---------------------------------------------------------------- taskings, rules, reports

export interface Tasking {
  id: number; kind: string; title: string; brief: string;
  status: 'offered' | 'active' | 'done' | 'failed' | 'declined';
  issuedAt: number; deadline: number | null;
  area: { x: number; y: number; r: number } | null;
  target: number | null;
  progress: number; need: number;
  reward: number; penalty: number;
  data: Record<string, number | string | boolean>;
}

export interface RuleChip { kind: string; op?: '<' | '>' | 'is' | 'not'; value?: number | string }

export interface Rule {
  id: number; name: string; enabled: boolean;
  /** Which drones or things it speaks about. */
  scope: RuleChip;
  when: RuleChip; ifs: RuleChip[];
  then: RuleChip; else: RuleChip | null;
  fired: number; lastFired: number | null; overridden: number;
}

export interface Report {
  id: number; t: number;
  level: 'info' | 'good' | 'warn' | 'bad';
  from: string; text: string;
  cause: OrderSource | null;
  ref: { kind: 'drone' | 'contact' | 'comp' | 'tasking' | 'mount' | 'team' | 'lift'; id: number | string } | null;
}

export interface Outcome { won: boolean; title: string; why: string[]; score: number; t: number }

export interface SimState {
  version: number; seed: number; tick: number; time: number; nextId: number;
  rng: Record<RngStream, number>;
  scenario: { id: string; vars: Record<string, number | string | boolean>; fired: string[]; coach: string | null };
  outcome: Outcome | null;
  confidence: number; score: number;
  env: EnvState; ship: ShipState; power: PowerState; deck: DeckState;
  drones: Drone[];
  comps: CompState[]; doors: DoorState[]; teams: Team[];
  mounts: MountState[]; magazines: { id: 'magFwd' | 'magAft'; stores: Record<string, number>; flooded: boolean; danger: number }[];
  projectiles: Projectile[]; actors: Actor[]; contacts: Contact[];
  taskings: Tasking[]; rules: Rule[]; reports: Report[];
}

// ---------------------------------------------------------------- orders

export type Order =
  | { type: 'move'; drone: number; to: SpotId; via?: LiftId }
  | { type: 'cancelMove'; drone: number }
  | { type: 'launch'; drone: number }
  | { type: 'abortLaunch'; drone: number }
  | { type: 'mission'; drone: number; mission: Mission | null }
  | { type: 'recall'; drone: number }
  | { type: 'land'; drone: number }
  | { type: 'waveOff'; drone: number }
  | { type: 'stack'; drone: number; index: number }
  | { type: 'autoLand'; on: boolean }
  | { type: 'charge'; drone: number; on: boolean }
  | { type: 'loadout'; drone: number; loadout: LoadoutId }
  | { type: 'repair'; drone: number }
  | { type: 'fold'; drone: number; folded: boolean }
  | { type: 'jettison'; drone: number }
  | { type: 'abandon'; drone: number }
  | { type: 'liftSend'; lift: LiftId; level: 0 | 1 }
  | { type: 'helm'; heading?: number; speed?: number }
  | { type: 'power'; bus: BusId; notches: number }
  | { type: 'powerPriority'; priority: BusId[] }
  | { type: 'push'; on: boolean }
  | { type: 'team'; team: number; task: CrewTask }
  | { type: 'door'; door: string; sealed: boolean }
  | { type: 'floodMag'; magazine: 'magFwd' | 'magAft' }
  | { type: 'fireMode'; mount: MountId; mode: FireMode }
  | { type: 'target'; mount: MountId; contact: number | null }
  | { type: 'salvo'; mount: MountId; split: { contact: number; count: number }[] }
  | { type: 'answer'; mount: MountId; yes: boolean }
  | { type: 'decoy'; mount: MountId }
  | { type: 'identify'; contact: number; as: 'friendly' | 'neutral' | 'hostile' | null }
  | { type: 'tasking'; tasking: number; accept: boolean }
  | { type: 'ruleSet'; rule: Rule }
  | { type: 'ruleDelete'; rule: number }
  | { type: 'ruleOrder'; ids: number[] };

export type OrderResult = { ok: true } | { ok: false; reason: string };
