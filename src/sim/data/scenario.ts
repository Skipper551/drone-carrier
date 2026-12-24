import type { BusId, CoachLine, DroneTypeId, LoadoutId, Mission, Ref, RuleDef, ShipLights, SpotId } from '../types.ts';

/**
 * A scenario is pure JSON-compatible data, so the built-in ones and the ones made in the editor
 * go through the same code.
 */
export interface AirgroupEntry {
  type: DroneTypeId; num: number;
  /** Parked on a spot, or already flying. */
  spot?: SpotId; air?: { x: number; y: number; z?: number; phase: 'station' | 'return' };
  battery?: number; hull?: number; wear?: number; loadout?: LoadoutId; spread?: boolean;
  mission?: Mission;
}

/** Conditions and actions are named entries handled by systems/director. */
export interface Cond { is: string; [arg: string]: unknown }
export interface Act { do: string; [arg: string]: unknown }
export interface Beat { id: string; when: Cond[]; do: Act[]; repeat?: number }
/** `urgent` lines cut in as soon as their `when` holds, whatever else the coach was teaching. */
export interface CoachStep { id: string; urgent?: boolean; line: string; anchor: Ref | null; to?: Ref; gesture: CoachLine['gesture']; when?: Cond[]; done: Cond[] }

export interface ScenarioDef {
  id: string; name: string; blurb: string;
  minutes: number;
  env: { windFrom: number; windSpeed: number; seaState: number; waveFrom?: number; rain?: number; fog?: number; hour?: number };
  /** Changes to the weather over time. Angles in degrees, speeds in knots, `over` in seconds. */
  weather?: { t: number; over: number; windFrom?: number; windSpeed?: number; seaState?: number; rain?: number; fog?: number }[];
  ship: { heading: number; speed: number; lights?: ShipLights };
  power?: Partial<Record<BusId, number>>;
  capacitor?: number;
  /** What the fleet thinks of you when the watch begins, 100 when left out. */
  confidence?: number;
  airgroup: AirgroupEntry[];
  rules?: RuleDef[];
  beats: Beat[];
  win: { when: Cond[]; title: string };
  /** Other ways to win, tried in order after `win`. */
  wins?: { when: Cond[]; title: string }[];
  lose: { when: Cond[]; title: string }[];
  coach?: CoachStep[];
  vars?: Record<string, number | string | boolean>;
  /** No end but the last one: happenings are drawn as the pressure goes up, see data/endless.ts. */
  endless?: boolean;
}
