import type { Level, SpotId } from '../../sim/index.ts';
import { DECK, SPOTS } from '../../sim/data/layout.ts';

/** Groups of spots with a name. Dropping on the name fills free spots in this order. */
export interface Zone { id: string; name: string; level: Level; spots: SpotId[]; /** Label anchor in ship metres and which side of the point the text sits. */ x: number; y: number; dy: number }
const mid = (ids: string[]): number => { const xs = SPOTS.filter((s) => ids.includes(s.id)).map((s) => s.x); return (Math.min(...xs) + Math.max(...xs)) / 2; };
const zone = (id: string, name: string, spots: SpotId[], y: number, dy: number, level: Level = 0): Zone => ({ id, name, level, spots, x: mid(spots), y, dy });
export const ZONES: Zone[] = [
  // Best charger spots first, then the ones that foul nothing.
  zone('aft', 'AFT PARK', ['A5', 'A4', 'A3', 'A2', 'A1'], 27, 11),
  zone('street', 'THE STREET', ['S3', 'S2', 'S1'], 27, 11),
  zone('bow', 'PORT BOW', ['P2', 'P1'], -27, -7),
  { id: 'hangar', name: 'HANGAR', level: 1, spots: SPOTS.filter((s) => s.level === 1).map((s) => s.id), x: DECK.x0 + 22, y: -1.5, dy: 13 },
];
