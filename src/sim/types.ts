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

/** Points at one thing in the game. Used by reports, reasons, events, selection and picking. */
export interface Ref {
  kind: 'drone' | 'contact' | 'comp' | 'door' | 'tasking' | 'mount' | 'team' | 'lift' | 'spot' | 'strip'
    | 'cat' | 'bus' | 'move' | 'ship' | 'rule' | 'magazine' | 'env';
  id: number | string;
}

/** Why something cannot be done, or is risky. The interface points at `refs` and offers `fix`. */
export interface Reason {
  code: string; text: string; refs: Ref[];
  actual?: number; limit?: number; fix?: Order;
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
  /** How fast each value moves to its target, per second. Set by setWeather. */
  rate: { windFrom: number; windSpeed: number; seaState: number; rain: number; fog: number };
}

export type ShipLights = 'dark' | 'landing' | 'flood';
export interface ShipState {
  x: number; y: number; px: number; py: number;
  heading: number; pheading: number;
  speed: number; yawRate: number; rudder: number;
  orderedHeading: number; orderedSpeed: number;
  /** Positive roll = starboard down. Positive pitch = bow up. Radians. */
  roll: number; proll: number; rollRate: number;
  pitch: number; ppitch: number; pitchRate: number;
  heave: number; pheave: number;
  /** Static list and trim from flooding. */
  list: number; trim: number;
  /** Phases of the three swells the ship is riding, radians, as she meets them. */
  swell: number[];
  /**
   * Wind over the deck, m/s. `head` > 0 blows from ahead, `cross` > 0 blows from starboard.
   * `from` is the angle it comes from relative to the bow, clockwise.
   * The strip is angled about 10 degrees to port, so it feels a different wind from the catapults.
   */
  wod: { speed: number; from: number; cat: { head: number; cross: number }; strip: { head: number; cross: number } };
  /** Recent peak deck motion 0..1, used by launch and landing limits. */
  deckMotion: number;
  hull: number;
  /** Dark, only the lamps for landing, or the whole deck lit. See LIGHTS. */
  lights: ShipLights;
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
  /** Least capacitor charge the railgun must leave for the catapults, 0..1. */
  capReserve: number;
  /** Set while notches are being shed, with what was cut. */
  shed: { bus: BusId; cause: OrderSource }[];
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
  /** The move that owns the lift from grant until its drone is off the platform. */
  claim: number | null;
  cause: OrderSource | null;
}

export interface CatState {
  id: 'C1' | 'C2';
  health: number;
  /** Idle, charging for a waiting drone, firing. */
  phase: 'idle' | 'tension' | 'firing' | 'reset';
  t: number;
  /** Beyond what the crew can mend at sea. */
  wrecked?: boolean;
}

export interface TowBot {
  id: number; pose: Pose; level: 0 | 1;
  moveId: number | null;
  health: number;
  /** Where it is driving, and how far along. Empty when standing or coupled. */
  path: Vec2[]; dist: number;
}

/** One leg of a trip, on one level. */
export interface MoveLeg { level: 0 | 1; to: SpotId; path: Vec2[]; length: number }

/**
 * A drone's trip across the deck. A waiting move holds nothing. When granted it gets its robot,
 * corridor, destination, lift and strip token together, and then it always finishes.
 */
export interface Move {
  id: number; drone: number; from: SpotId | null; to: SpotId; via: LiftId | null;
  source: OrderSource;
  phase: 'waiting' | 'botTravel' | 'coupling' | 'towing' | 'uncoupling' | 'liftWait' | 'liftRide';
  bot: number | null;
  legs: MoveLeg[]; leg: number;
  /** Distance travelled along the current leg. */
  dist: number; t: number;
  radius: number;
  blockers: Ref[]; why: Reason | null;
  priority: number; createdAt: number; waited: number;
  /** Deck revision at the last look for a way through, so it only looks again when something changed. */
  tried: number;
  /** Goes on to here afterwards: an order given mid-tow, or the real destination after stepping aside for a swap. */
  onward: SpotId | null;
}

export interface StripState {
  health: number;
  /** One owner at a time: a drone cleared to land, or a tow crossing it. */
  claim: { by: 'land' | 'tow'; id: number } | null;
  /** Things fouling the strip right now. */
  foul: Ref[];
  /** When something last came down on it. */
  touchedAt: number;
  closed: Reason | null;
}

/** Patches of deck that are unsafe for a while: missile exhaust, downwash, debris. */
export interface Hazard { id: number; kind: 'exhaust' | 'downwash' | 'debris' | 'net'; level: 0 | 1; x: number; y: number; r: number; until: number; ref: Ref | null }

export interface DeckState {
  /** Goes up whenever occupancy changes, so waiting moves know when to look again. */
  rev: number;
  /** Doors, hazards and launches as last seen, to notice changes made by other systems. */
  seen: string;
  lifts: LiftState[]; cats: CatState[]; strip: StripState;
  bots: TowBot[]; moves: Move[]; hazards: Hazard[];
  /** Spots out of action. */
  closedSpots: Record<SpotId, Reason>;
  /** Marshal stack, next to land first. Drone ids. */
  stack: number[];
}

// ---------------------------------------------------------------- drones

export type DronePlace =
  | { kind: 'spot'; spot: SpotId }
  | { kind: 'tow'; move: number }
  | { kind: 'strip' }
  /** Stranded away from any spot. An obstacle that can be towed. */
  | { kind: 'loose' }
  /** Cannot be towed. A deck team has to clear it. */
  | { kind: 'wreck'; clear: number }
  | { kind: 'air' }
  | { kind: 'gone'; how: string; at: number };

export type FlightPhase =
  | 'none' | 'launch' | 'transit' | 'station' | 'return'
  | 'marshal' | 'final' | 'rollout' | 'bolter' | 'waveOff' | 'hover';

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

/** Queued intentions, shown as chips under the tail number. */
export type PlanStep =
  | { do: 'load'; loadout: LoadoutId }
  | { do: 'repair' }
  | { do: 'charge'; until: number }
  | { do: 'goto'; to: SpotId; via: LiftId | null }
  | { do: 'launch' };

export interface DroneJob {
  /** Hands-on work at a spot that needs people or a charger. */
  kind: 'loadout' | 'repair' | 'reload' | 'lash';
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
  /** Charging request: 0 off, 1 slow, 2 fast. `chargeRate` is what it really gets, battery per second. */
  charge: 0 | 1 | 2; chargeRate: number;
  /** When charging was asked for. Earlier requests are served first. */
  chargeAt: number;
  phase: FlightPhase; phaseT: number;
  /** Stage within the phase, see systems/flight/index.ts. `phaseT` counts seconds in the stage. */
  leg: number;
  /** Cleared to land: leaves the stack by itself as soon as there is room behind the one ahead. */
  cleared: boolean;
  /** On its way from the stack to the wires: its place in the line, lower lands first, and how many metres further out it flies to keep its distance. */
  approach: { turn: number; out: number } | null;
  /** Since when it has been waiting near the ship to land, whatever it did in between. Null once it is down or sent off again. */
  waiting: number | null;
  /** Low battery calls made on this flight: 0 none, 1 low, 2 heading home, 3 last call. */
  calls: number;
  mission: Mission | null;
  /** Orders given while out of link, delivered when contact returns. */
  pendingMission: Mission | 'recall' | null;
  plan: PlanStep[];
  /** Spot promised for after the trap, so the strip clears at once. */
  recoverTo: SpotId | null;
  /** True after a direct player order: rules leave this drone alone until it is done or released. */
  manual: boolean;
  /** When the rules get it back: 0 while the order is being carried out, -1 only when the player lets go. */
  manualUntil: number;
  lashed: boolean;
  /** Seconds left before live weapons cook off, null when safe. */
  cookoff: number | null;
  hotUntil: number;
  /** Last or current recovery. */
  landing: { odds: Odds; wire: number; offset: number; factors: Reason[]; hard: boolean } | null;
  waypoint: Vec2 | null;
  bolters: number;
  link: 'good' | 'weak' | 'lost'; linkLostAt: number | null;
  /** Relay carrying the link, or null when direct. */
  linkVia: number | null;
  lastKnown: { x: number; y: number; z: number; h: number; t: number; battery: number };
  /** Swarm racks: small units still in this group. 1 for ordinary airframes. */
  units: number; unitsHome: number;
  /** Rule or default currently driving this drone. */
  cause: OrderSource | null;
  sorties: number; hours: number; kills: number;
  /** Time from which it may fire again. */
  nextShot: number;
  history: { t: number; text: string }[];
}

/** Outcome chances for one recovery or launch. They add up to 1. */
export interface Odds { good: number; bolter: number; hard: number; crash: number }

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
  /** Flooded on purpose: a magazine with its valves open. */
  flooding: boolean;
  /** Breathable air left, 1 is fresh. Fire and people use it up, a sealed room gets no new air. */
  air: number;
  /** Lowest health so far. What has burnt out can be patched up again, never made new. */
  worst: number;
  /** Where it was hit and burns, ship frame. */
  seat: Vec2;
  /** Report that began the present trouble here, for the chain of causes. */
  because: number | null;
}

export interface DoorState { id: string; state: 'open' | 'shut' | 'sealed'; cause: OrderSource | null }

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
  | { kind: 'man'; comp: string }
  /** Drop everything and get out to somewhere safe. */
  | { kind: 'abandon' };

export interface CrewMember {
  name: string; state: 'fit' | 'hurt' | 'dead'; hurtAt: number | null;
  /** Seconds a wounded one lives without help. Null when fit or dead. */
  left: number | null;
  /** Where the wounded are: with their team, in a bed, or carried by the team with this id. */
  care: 'team' | 'bed' | number;
  /** Room where their own team laid them down to go on working. Missing or null: beside the team. */
  at?: string | null;
}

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
  /** No way from here to the open deck. */
  trapped: boolean;
  /** Seconds left at a ladder or a shut door before walking on. */
  pause: number;
  /** Bringing their own wounded out of danger first. The task waits, and they go back to it. */
  pulling?: boolean;
}

/** What the whole ship suffers: ballast, pumps, and the last seconds of a ship that is lost. */
export interface DamageState {
  /** Counter-flooding tanks along each side, 0..1, and which one is being filled. */
  ballast: { port: number; starboard: number; fill: 'port' | 'starboard' | 'none' };
  /** Share of full pumping power there is now. */
  pumps: number;
  /** Share of the space below the waterline that is under water. */
  sunk: number;
  /** Hits taken, also the counter behind their dice. */
  hits: number;
  /** The ship is lost and this is how it ends. */
  doom: { at: number; title: string; because: number | null } | null;
  /** When each warning was last given, so nobody says the same thing twice. */
  told: Record<string, number>;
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
  aim: number; paim: number; elev: number;
  /** Contacts in priority order. `pinned` ones were chosen by the player. */
  targets: { contact: number; pinned: boolean }[];
  /** A salvo or burst in progress: rounds left per contact. */
  burst: { left: number; next: number; split: { contact: number; count: number }[] } | null;
  /** Set when mode is 'ask' and the mount wants permission. */
  request: { contact: number; since: number; expires: number } | null;
  firing: boolean;
  reloadTeam: number | null;
  /** Why it is not firing, for the player. */
  why: Reason | null;
  cause: OrderSource | null;
}

export type ProjectileKind = 'round' | 'sam' | 'seeker' | 'slug' | 'torpedo' | 'decoy' | 'missile' | 'bomb';

export interface Projectile {
  id: number; kind: ProjectileKind; side: 'own' | 'hostile';
  pose: Pose; vx: number; vy: number; vz: number;
  /** Truth id this seeker is chasing: actor, drone or projectile id, or 0 for the ship. */
  target: number | null; targetKind: 'actor' | 'drone' | 'ship' | 'projectile' | 'decoy' | 'none';
  salvo: number; seed: number; age: number; life: number; damage: number;
  mount: MountId | null; shooter: Ref | null;
  /** Row in data/projectiles.ts: speed, turn limit, seeker cone, fuse. */
  round: string;
  /** Seeker sees its target. Without a lock it flies on to `aim`, the last place it knew. */
  lock: boolean; aim: { x: number; y: number; z: number };
  /** Contact it was fired at, 0 when none: what the table draws it chasing. */
  contact: number;
}

/** Decoy, jamming and smoke clouds, and listening buoys. World frame. */
export interface Cloud { id: number; kind: 'decoy' | 'jam' | 'smoke'; x: number; y: number; z: number; r: number; until: number; side: 'own' | 'hostile' }
export interface Buoy { id: number; x: number; y: number; until: number; drone: number }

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
  /** Points still to visit under the 'route' order. */
  route: Vec2[];
  stores: Record<string, number>; t: number; dead: boolean;
}

/** What a contact seems to be. `own` = one of our airframes, recognised. */
export type Looks = ActorKind | 'missile' | 'seeker' | 'torpedo' | 'own';

/** What the other side knows about the ship. Raids go where she was last seen, on her last course. */
export interface EnemyPicture { seenAt: number | null; x: number; y: number; vx: number; vy: number; err: number; by: number | null }

export interface Contact {
  id: number;
  domain: 'air' | 'surface' | 'sub' | 'missile';
  x: number; y: number; z: number; px: number; py: number; vx: number; vy: number;
  err: number;
  guess: 'unknown' | 'friendly' | 'neutral' | 'hostile'; confidence: number;
  label: string; playerId: 'friendly' | 'neutral' | 'hostile' | null;
  seenAt: number; firstSeen: number;
  jammed: boolean;
  /** Best guess at the kind of thing, null until there is one. May be wrong while confidence is low. */
  looks: Looks | null;
  /** Who sees it best, or saw it last, and with what: the ship or one of our drones. Null when the fleet told us. */
  by: Ref | null; how: 'radar' | 'eyes' | 'camera' | 'droneRadar' | 'sonar' | 'radio' | 'fleet';
  /** What the crew has already said about it on the radio. */
  told: { seen: boolean; as: Looks | null; lost: boolean };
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

/** One dropdown chip in a rule. The vocabulary lives in systems/rules. */
export interface RuleChip { kind: string; not?: boolean; args: Record<string, number | string> }

/** What the player writes. */
export interface RuleDef {
  name: string; enabled: boolean;
  scope: RuleChip; when: RuleChip; ifs: RuleChip[];
  /** Tried in order until one is accepted. "send to the nearest free charger, else park aft". */
  then: RuleChip[];
  /** Seconds before it acts on the same thing again. */
  cooldown: number;
  /** Ask the player before every action. */
  ask?: boolean;
}
/** Something that set the rule off and is not settled yet. */
export interface RuleTask {
  key: string; since: number; tries: number; next: number;
  /** open: still to be done. kept: done, and held as long as the reason lasts. asked: waits for the player. allowed: the player said yes. yielded: the player decided otherwise. */
  state: 'open' | 'kept' | 'asked' | 'allowed' | 'yielded';
  /** Which entry of `then` was accepted, null while none was. */
  act: number | null;
  /** What stopped it last time, null when nothing did. */
  why: Reason | null; waiting: boolean;
  /** Who got what it wanted. */
  over: { by: number | 'player'; since: number } | null;
}
/** Something the rule has in its hands, by resource: "bus:charging", "go:12", "spot:A5". */
export interface RuleHold {
  key: string; value: string; until: RuleUntil; task: string; since: number;
  /** What the thing was set to right after the order, to notice the player changing it. And before, to put it back. Empty when neither applies. */
  world: string; was: string;
}
export type RuleUntil = 'reason' | 'home' | 'trip' | 'charge' | 'job' | 'wings' | 'launch' | 'land' | 'lift' | 'team';
export interface Rule extends RuleDef {
  id: number;
  fired: number; lastFired: number | null; overridden: number;
  /** Things the trigger is currently true for, so it fires once per event. */
  latched: string[];
  /** False until its first look round, so an event rule does not react to what was already so. */
  primed: boolean;
  tasks: RuleTask[]; holds: RuleHold[];
  /** Stood down until then, because it kept repeating itself or fought another rule. */
  restUntil: number; rests: number; restWhy: Reason | null;
}
/** What rules did lately, newest last. */
export interface RuleAct { t: number; rule: number; key: string; value: string; on: string; text: string; ref: Ref | null }
/** A rule that wants the player's word first. */
export interface RuleAsk { id: number; rule: number; task: string; text: string; ref: Ref | null; until: number }
/** Two rules, or a rule and the player, wanted the same thing. */
export interface RuleClash { t: number; winner: number | 'player'; loser: number; ref: Ref; text: string }

export interface Report {
  id: number; t: number;
  level: 'info' | 'good' | 'warn' | 'bad';
  from: string; text: string;
  cause: OrderSource | null;
  /** The earlier report that led to this one. The loss screen walks this chain. */
  because: number | null;
  ref: Ref | null;
}

/** Things that just happened, for sound, shake and flashes. Ring of the last 256. */
export type EventKind =
  | 'order' | 'refused' | 'couple' | 'uncouple' | 'liftStart' | 'liftStop' | 'fold'
  | 'catTension' | 'catFire' | 'catEnd' | 'airborne' | 'ball' | 'touch' | 'wire' | 'stopped' | 'bolter' | 'waveOff' | 'hardLanding' | 'crash' | 'ditch' | 'buoy'
  | 'chargeStart' | 'chargeDone' | 'jobDone' | 'power' | 'scram'
  | 'gun' | 'laser' | 'launchSam' | 'salvo' | 'seeker' | 'rail' | 'decoy' | 'hit' | 'kill' | 'intercept' | 'shipHit' | 'explosion'
  | 'fire' | 'fireOut' | 'flood' | 'door' | 'hurt' | 'death'
  | 'contact' | 'identified' | 'tasking' | 'taskDone' | 'taskFail' | 'rule' | 'clash' | 'coach' | 'outcome';
export interface SimEvent { n: number; tick: number; kind: EventKind; ref: Ref | null; mag: number; x: number; y: number; z: number; frame: 'ship' | 'world' }

export interface CoachLine { id: string; line: string; anchor: Ref | null; gesture: 'click' | 'drag' | 'hold' | 'none'; to: Ref | null }

/** One wish out of a few, open for a while. The first one is taken when nobody answers. */
export interface FleetOffer { id: number; title: string; text: string; until: number; options: { id: string; label: string; note: string }[] }
export interface Outcome { won: boolean; title: string; why: string[]; score: number; t: number }

export interface SimState {
  version: number; seed: number;
  /** `time` is always tick * DT, never accumulated. Ids start at 1; 0 means the ship. */
  tick: number; time: number; nextId: number;
  rng: Record<RngStream, number>;
  scenario: { id: string; vars: Record<string, number | string | boolean>; fired: string[]; coach: CoachLine | null; offer?: FleetOffer | null };
  outcome: Outcome | null;
  confidence: number; confidenceLog: { t: number; delta: number; text: string }[]; score: number;
  stats: Record<string, number>;
  env: EnvState; ship: ShipState; power: PowerState;
  sensors: { radar: 'on' | 'silent'; jam: boolean; signature: number };
  deck: DeckState;
  drones: Drone[];
  comps: CompState[]; doors: DoorState[]; teams: Team[];
  damage: DamageState;
  /** Teams find their own work. Off: they do only what they are told. */
  crewAuto: boolean;
  mounts: MountState[];
  magazines: { id: 'magFwd' | 'magAft'; stores: Record<string, number>; flooding: number; danger: number }[];
  projectiles: Projectile[]; clouds: Cloud[]; buoys: Buoy[];
  /** Truth. Only the simulation, the window view and the tests may read it. */
  actors: Actor[];
  /** What the hostile side knows about us. Truth: not for the table or the rules. */
  enemy: EnemyPicture;
  /** The picture. Everything the player and the rules know. */
  contacts: Contact[];
  /** Which truth is behind each contact. Same readers as `actors`. */
  contactTruth: Record<number, { kind: 'actor' | 'drone' | 'projectile' | 'none'; id: number }>;
  taskings: Tasking[];
  rules: Rule[]; clashes: RuleClash[]; ruleLoad: { capacity: number; delay: number; next: number }; ruleLog: RuleAct[]; ruleAsks: RuleAsk[];
  reports: Report[]; events: SimEvent[]; eventSeq: number;
}

// ---------------------------------------------------------------- orders

export type Order =
  // Airframes. `move` replaces any trip in progress; to an occupied spot it queues.
  | { type: 'move'; drone: number; to: SpotId; via?: LiftId }
  | { type: 'cancel'; drone: number }
  | { type: 'plan'; drone: number; plan: PlanStep[] }
  /** On a catapult or pad: launch. Elsewhere: plan the trip to a catapult and stop there ready. */
  | { type: 'launch'; drone: number; cat?: 'C1' | 'C2' | 'PAD'; force?: boolean }
  | { type: 'abortLaunch'; drone: number }
  | { type: 'mission'; drone: number; mission: Mission | null }
  /** Drop a drone on a tasking: mission, loadout and trip to a catapult in one order. */
  | { type: 'sortie'; drone: number; tasking: number }
  | { type: 'recall'; drone: number }
  | { type: 'land'; drone: number; force?: boolean }
  | { type: 'waveOff'; drone: number }
  | { type: 'recoverTo'; drone: number; to: SpotId | null }
  | { type: 'stack'; drone: number; index: number }
  | { type: 'charge'; drone: number; rate: 0 | 1 | 2 }
  | { type: 'loadout'; drone: number; loadout: LoadoutId }
  | { type: 'cancelJob'; drone: number }
  | { type: 'repair'; drone: number }
  | { type: 'fold'; drone: number; folded: boolean }
  | { type: 'lash'; drone: number; on: boolean }
  | { type: 'dropStores'; drone: number }
  | { type: 'pushOverboard'; drone: number }
  | { type: 'abandon'; drone: number; units?: number }
  | { type: 'releaseManual'; drone: number }
  | { type: 'liftSend'; lift: LiftId; level: 0 | 1 }
  // Ship
  | { type: 'helm'; heading?: number; speed?: number }
  | { type: 'power'; bus: BusId; notches: number }
  | { type: 'powerPriority'; priority: BusId[] }
  | { type: 'capReserve'; level: number }
  | { type: 'push'; on: boolean }
  | { type: 'radar'; mode: 'on' | 'silent' }
  | { type: 'jam'; on: boolean }
  | { type: 'lights'; to: ShipLights }
  // People and compartments
  | { type: 'team'; team: number; task: CrewTask }
  | { type: 'door'; door: string; state: 'open' | 'shut' | 'sealed' }
  | { type: 'floodMag'; magazine: 'magFwd' | 'magAft'; on: boolean }
  /** Let the sea into the tanks on one side to bring the ship upright, or pump them out. */
  | { type: 'counterFlood'; side: 'port' | 'starboard' | 'none' }
  /** Give a team back to its own judgement, or all of them. */
  | { type: 'teamAuto'; team: number }
  | { type: 'crewAuto'; on: boolean }
  // Weapons
  | { type: 'fireMode'; mount: MountId; mode: FireMode }
  | { type: 'target'; mount: MountId; contact: number; on: boolean }
  | { type: 'salvo'; mount: MountId; split: { contact: number; count: number }[]; force?: boolean }
  | { type: 'answer'; mount: MountId; contact: number; yes: boolean }
  | { type: 'decoy' }
  | { type: 'identify'; contact: number; as: 'friendly' | 'neutral' | 'hostile' | null }
  // Taskings and rules
  | { type: 'tasking'; tasking: number; accept: boolean }
  | { type: 'choose'; option: string }
  /** The interface tells the scenario something it cannot see, for example that the player looked up. */
  | { type: 'note'; what: string }
  | { type: 'ruleAdd'; def: RuleDef; index?: number }
  | { type: 'ruleEdit'; rule: number; def: RuleDef }
  | { type: 'ruleDelete'; rule: number }
  | { type: 'ruleOrder'; ids: number[] }
  | { type: 'ruleSwitch'; rule: number; on: boolean }
  | { type: 'ruleAnswer'; ask: number; yes: boolean }
  /** Take a thing out of the hands of the rule that drives it. It stays as it is, and the rule leaves it alone. */
  | { type: 'ruleTake'; ref: Ref };

export type OrderOf<K extends Order['type']> = Extract<Order, { type: K }>;
export type OrderResult = { ok: true } | { ok: false; reason: Reason };
