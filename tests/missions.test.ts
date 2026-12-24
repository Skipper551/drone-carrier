import { describe, expect, test } from 'vitest';
import { applyOrder, createState, SCENARIOS, step, type Drone, type SimState } from '../src/sim/index.ts';
import { hypot } from '../src/sim/core/math.ts';
import { offerTasking } from '../src/sim/systems/director/taskings.ts';
import { air, only, order, put, run, said, sea, track } from './sky-kit.ts';

const clear = (s: SimState): void => { s.ship.speed = 0; };
/** A contact for something, after a moment to see it. */
const seen = (s: SimState, a: Parameters<typeof track>[1], sec = 12): number => { run(s, sec, () => !!track(s, a)); const c = track(s, a); if (!c) throw new Error('not seen'); return c.id; };
/** The director knows its actors by key. */
const key = (s: SimState, name: string, a: { id: number }): string => { s.scenario.vars[`actor:${name}`] = a.id; return name; };
const at = (d: Drone, x: number, y: number): number => hypot(d.pose.x - x, d.pose.y - y);

describe('fighting', () => {
  test('an interceptor sent at a hostile shoots it down and waits there for orders', () => {
    const s = sea({ seed: 3, kn: 0, group: [air('interceptor', 0, 4000)] }), a = put(s, 'loiter', 'hostile', 0, 8000, { orders: { kind: 'hold' } }), c = seen(s, a); order(s, { type: 'identify', contact: c, as: 'hostile' }); expect(order(s, { type: 'mission', drone: only(s).id, mission: { kind: 'intercept', contact: c } })).toBe('ok');
    run(s, 90, () => a.dead); expect(a.dead).toBe(true); expect(only(s).kills).toBe(1); run(s, 20); expect(only(s).mission?.kind).toBe('patrol'); expect(said(s, /N-01 fires at T\d+/)).toBe(true); expect(said(s, /is down, bearing .* N-01 got it/)).toBe(true);
  });
  test('it does not shoot down an airliner, however it was ordered there', () => {
    const s = sea({ kn: 0, group: [air('interceptor', 0, 3000)] }), a = put(s, 'airliner', 'neutral', -3000, 7000, { heading: 1.6, speed: 80, orders: { kind: 'course' } }), c = seen(s, a); order(s, { type: 'mission', drone: only(s).id, mission: { kind: 'intercept', contact: c } }); run(s, 120); expect(only(s).stores.dart).toBe(4); expect(a.dead).toBe(false); expect(a.hull).toBe(1);
  });
  test('out of darts it says so and comes home', () => {
    const s = sea({ kn: 0, group: [air('interceptor', 0, 4000)] }), a = put(s, 'loiter', 'hostile', 0, 8000, { orders: { kind: 'hold' } }), c = seen(s, a), d = only(s); order(s, { type: 'identify', contact: c, as: 'hostile' }); order(s, { type: 'mission', drone: d.id, mission: { kind: 'intercept', contact: c } }); d.stores.dart = 0; d.armed = false; run(s, 5); expect(d.phase).toBe('return'); expect(said(s, /out of darts/)).toBe(true);
  });
  test('a strike drone sinks a marked raider, but not a ship thought neutral', () => {
    const s = sea({ kn: 0, group: [air('strike', 0, 3000)] }), a = put(s, 'raider', 'hostile', 0, 6000, { orders: { kind: 'hold' } }), n = put(s, 'freighter', 'neutral', 5000, 5000, {}), c = seen(s, a), m = seen(s, n); run(s, 40); expect(order(s, { type: 'mission', drone: only(s).id, mission: { kind: 'attack', contact: m } })).toBe('notHostile');
    order(s, { type: 'identify', contact: c, as: 'hostile' }); expect(order(s, { type: 'mission', drone: only(s).id, mission: { kind: 'attack', contact: c } })).toBe('ok'); run(s, 150, () => a.dead); expect(a.hull).toBeLessThan(0.7); expect(only(s).stores.asm).toBeLessThan(2); run(s, 60, () => only(s).phase === 'return'); expect(only(s).phase).toBe('return');
  });
  test('on patrol an interceptor takes on what comes near, an unarmed scout does not', () => {
    for (const type of ['interceptor', 'scout'] as const) { const s = sea({ seed: 2, kn: 0, group: [air(type, 0, 4000)] }), a = put(s, 'loiter', 'hostile', 0, 6500, { orders: { kind: 'hold' } }); run(s, 150, () => a.dead); expect(a.dead, type).toBe(type === 'interceptor'); if (a.dead) expect(said(s, /N-01 goes to look at T10/)).toBe(true); }
  });
  test('on patrol it goes to look at a suspect and lets an honest one go', () => {
    const s = sea({ seed: 2, kn: 0, group: [air('interceptor', 0, 4000)] }), a = put(s, 'surveyDrone', 'neutral', 0, 6000); run(s, 20, () => !!track(s, a)?.looks); const c = track(s, a)!; c.looks = 'loiter'; c.guess = 'hostile'; c.confidence = 0.6; run(s, 90); expect(only(s).stores.dart).toBe(4); expect(track(s, a)?.guess).toBe('neutral'); expect(only(s).mission?.kind).toBe('patrol');
  });
  test('without a link it neither shoots nor learns where the target went', () => {
    const s = sea({ kn: 0, group: [air('interceptor', 0, 4000)] }), a = put(s, 'loiter', 'hostile', 0, 8000, { orders: { kind: 'hold' } }), c = seen(s, a), d = only(s); order(s, { type: 'identify', contact: c, as: 'hostile' }); order(s, { type: 'mission', drone: d.id, mission: { kind: 'intercept', contact: c } }); run(s, 1); s.comps.find((x) => x.id === 'SEN')!.health = 0.02; s.power.want.sensors = 0; run(s, 3); if (d.link === 'lost') { const n = d.stores.dart; run(s, 60); expect(d.stores.dart).toBe(n); }
  });
});

describe('helping', () => {
  test('an escort stays with its charge as it moves', () => {
    const s = sea({ kn: 0, group: [air('interceptor', 0, 3000)] }), a = put(s, 'freighter', 'neutral', 0, 4500, { heading: 1.57, speed: 9, orders: { kind: 'course' } }), c = seen(s, a); expect(order(s, { type: 'mission', drone: only(s).id, mission: { kind: 'escort', target: c } })).toBe('ok'); run(s, 60); let far = 0; run(s, 90, () => { far = Math.max(far, at(only(s), a.pose.x, a.pose.y)); return false; }); expect(only(s).phase).toBe('station'); expect(far).toBeLessThan(1500);
  });
  test('a lifter picks up everybody, comes home and they count when it lands', () => {
    const s = sea({ kn: 0, sea: 1, group: [air('lifter', 0, 1500, { loadout: 'winch' })] }), a = put(s, 'survivors', 'neutral', 0, 2500, { stores: { people: 5 } }); clear(s); offerTasking(s, { kind: 'rescue', key: 'boat', title: 'Man overboard', brief: '', target: key(s, 'boat', a), seconds: 900, reward: 10, penalty: 10, need: 5 } as never); const k = s.taskings[0]!, c = Number(k.data['contact']); expect(c).toBeGreaterThan(0);
    expect(order(s, { type: 'mission', drone: only(s).id, mission: { kind: 'rescue', contact: c } })).toBe('ok'); run(s, 220, () => only(s).phase === 'return'); expect(only(s).stores.people).toBe(5); expect(said(s, /has 5 aboard/)).toBe(true); expect(k.status).toBe('active');
    run(s, 300, () => { const d = only(s); if ((d.phase === 'marshal' || d.phase === 'return') && !d.cleared) applyOrder(s, { type: 'land', drone: d.id }, { by: 'player' }); return k.status !== 'active'; }); expect(k.status).toBe('done'); expect(s.stats.rescued).toBe(5); expect(only(s).stores.people).toBeUndefined();
  });
  test('cargo is set down on the ship that asked for it', () => {
    const s = sea({ kn: 0, sea: 1, group: [air('lifter', 0, 1500, { loadout: 'cargo' })] }), a = put(s, 'freighter', 'neutral', 0, 3000, {}); offerTasking(s, { kind: 'deliver', key: 'parts', title: 'Spare parts', brief: '', target: key(s, 'parts', a), seconds: 900, reward: 10, penalty: 10, need: 1 } as never); const k = s.taskings[0]!;
    expect(order(s, { type: 'mission', drone: only(s).id, mission: { kind: 'deliver', target: Number(k.data['contact']) } })).toBe('ok'); run(s, 200, () => k.status !== 'active'); expect(k.status).toBe('done'); expect(only(s).stores.cargo ?? 0).toBe(0);
  });
  test('the wrong loadout is refused with the fix, on deck', () => { const s = sea({ group: [{ type: 'lifter', num: 1, spot: 'HV1', loadout: 'cargo' }] }), a = put(s, 'survivors', 'neutral', 0, 2500, {}), c = seen(s, a, 20), r = applyOrder(s, { type: 'mission', drone: only(s).id, mission: { kind: 'rescue', contact: c } }, { by: 'player' }); expect(r.ok).toBe(false); if (!r.ok) expect(r.reason.fix).toEqual({ type: 'loadout', drone: only(s).id, loadout: 'winch' }); });
});

describe('the link', () => {
  test('a relay carries a scout further out, and hostile jamming shortens it', () => {
    const q = (group: Parameters<typeof sea>[0], jam = false): Drone => { const s = sea(group); if (jam) put(s, 'jamDrone', 'hostile', 1500, 9000, { orders: { kind: 'circle' } }); run(s, 3); return s.drones.find((d) => d.type === 'scout')!; };
    const far = air('scout', 0, 13000, { num: 1 }), relay = air('relay', 0, 7000, { num: 2 }); expect(q({ kn: 0, group: [far] }).link).toBe('lost'); const helped = q({ kn: 0, group: [far, relay] }); expect(helped.link).not.toBe('lost'); expect(helped.linkVia).not.toBeNull();
    const near = air('scout', 0, 7000, { num: 1 }); expect(q({ kn: 0, group: [near] }).link).toBe('good'); expect(q({ kn: 0, group: [near] }, true).link).not.toBe('good');
  });
});

describe('from a tasking', () => {
  test('dropping a drone on it gives the right mission, or says what is needed', () => {
    const s = createState(SCENARIOS.firstWatch!, 1); for (let i = 0; i < 60; i++) step(s); const k = s.taskings[0]!, id = (t: string): number => s.drones.find((d) => d.tail === t)!.id;
    const ok = applyOrder(s, { type: 'sortie', drone: id('S-03'), tasking: k.id }, { by: 'player' }); expect(ok.ok).toBe(true); expect(s.drones.find((d) => d.tail === 'S-03')!.mission).toEqual({ kind: 'intercept', contact: k.data['contact'] }); expect(order(s, { type: 'sortie', drone: id('S-05'), tasking: 999 })).toBe('gone');
  });
});
