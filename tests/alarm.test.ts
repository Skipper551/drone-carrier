import { describe, expect, it } from 'vitest';
import { Alarm, BELL } from '../src/game/alarm.ts';
import { createState, SCENARIOS, step, type SimState } from '../src/sim/index.ts';
import { strikeShip } from '../src/sim/systems/damage/api.ts';

const fresh = (): SimState => createState(SCENARIOS['sandbox']!, 1);
const hit = (s: SimState, x: number, y: number, level: 0 | 1 | 2): void => { strikeShip(s, { x, y, level, energy: 1, kind: 'missile', because: null }); };
const run = (a: Alarm, s: SimState, seconds: number): number => { let rang = 0; for (let i = 0; i < seconds * 10; i++) { step(s); a.update(s, 0.1); if (a.ringing) rang += 0.1; } return rang; };

describe('bridge alarm', () => {
  it('is silent and dark on a sound ship', () => { const a = new Alarm(), s = fresh(); expect(run(a, s, 60)).toBe(0); expect(Object.values(a.lamps).every((l) => l === 0)).toBe(true); });
  it('rings a few seconds for a new fire, says where, then only shows it', () => {
    const a = new Alarm(), s = fresh(); a.update(s, 0.1); hit(s, -20, 4, 0); a.update(s, 0.1); expect(a.ringing).toBe(true); expect(a.text).toBe('Fire, deck midships'); expect(a.lamps.fire).toBe(2);
    expect(run(a, s, 30)).toBeLessThan(BELL.rings + 0.5); expect(a.ringing).toBe(false); expect(a.lamps.fire).toBeGreaterThan(0);
  });
  it('stops at once when silenced, keeps the lamp lit, and does not ring again for the same fire', () => {
    const a = new Alarm(), s = fresh(); a.update(s, 0.1); hit(s, -20, 4, 0); a.update(s, 0.1); a.hush(); expect(a.ringing).toBe(false); expect(a.lamps.fire).toBe(1); expect(run(a, s, 40)).toBe(0);
  });
  it('takes an order about the damage as an answer, and any other order not', () => {
    const a = new Alarm(), s = fresh(); a.update(s, 0.1); hit(s, -20, 4, 0); a.update(s, 0.1); a.heard({ type: 'helm', heading: 1, speed: 5 }); expect(a.ringing).toBe(true); a.heard({ type: 'team', team: 5, task: { kind: 'firefight', comp: 'FD2' } }); expect(a.ringing).toBe(false);
  });
  it('never becomes one long bell when a bad fire spreads', () => { const a = new Alarm(), s = fresh(); s.crewAuto = false; a.update(s, 0.1); hit(s, -42, -16, 2); hit(s, -70, 5, 2); const rang = run(a, s, 240); expect(rang).toBeGreaterThan(3); expect(rang).toBeLessThan(90); });
  it('says nothing about old news after a jump in time', () => { const a = new Alarm(), s = fresh(); hit(s, -20, 4, 0); for (let i = 0; i < 200; i++) step(s); a.update(s, 0.1); expect(a.ringing).toBe(false); expect(a.lamps.fire).toBe(1); });
});
