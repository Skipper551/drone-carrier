import type { BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import type { ActorKind } from '../src/sim/types.ts';
import { airframeGeometry, DRONE_TYPES, towRobot } from '../src/view/models/airframes.ts';
import { vesselGeometry } from '../src/view/models/vessels.ts';

const KINDS: ActorKind[] = ['freighter', 'trawler', 'liner', 'yacht', 'corvette', 'survivors', 'submarine', 'recon', 'loiter', 'bomber', 'raider', 'jamDrone', 'surveyDrone', 'airliner'];
const all: [string, () => BufferGeometry, number][] = [...DRONE_TYPES.map((t): [string, () => BufferGeometry, number] => [t, () => airframeGeometry(t), 4000]), ...KINDS.map((k): [string, () => BufferGeometry, number] => [k, () => vesselGeometry(k), 3000]), ['tow robot', towRobot, 1500]];

describe('procedural models', () => {
  it.each(all)('%s has no broken points and stays light', (_name, make, most) => {
    const g = make(); for (const a of ['position', 'normal', 'color']) { const bad = [...g.getAttribute(a).array].findIndex((v) => !Number.isFinite(v)); expect(`${a} ${bad}`).toBe(`${a} -1`); }
    expect(g.getAttribute('position').count / 3).toBeGreaterThan(20); expect((g.index?.count ?? g.getAttribute('position').count) / 3).toBeLessThan(most);
  });
});
