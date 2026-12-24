import { describe, expect, test } from 'vitest';
import { applyOrder, hashState, q, step, type Order } from '../src/sim/index.ts';
import { at, calm, deck, idle, moveFor, must, on, order, putOnStrip, refused, run, spotOf } from './deck-kit.ts';
import { createState } from '../src/sim/index.ts';
import { spotDef } from '../src/sim/core/state.ts';
import { AIRFRAMES } from '../src/sim/data/airframes.ts';
import { BULKHEADS, LIFTS } from '../src/sim/data/layout.ts';

const near = (got: number, want: number, off: number): void => { expect(Math.abs(got - want), `${got.toFixed(1)} should be ${want}`).toBeLessThanOrEqual(off); };

describe('charging', () => {
  const full = (type: Parameters<typeof at>[1], rate: 1 | 2, spot = 'A5', wings = false): number => {
    const s = deck([spot, type!, { battery: 0 }]), d = on(s, spot); if (wings) { d.fold = 0; d.foldTarget = 0; }
    step(s); expect(d.charge, 'plugged in by itself').toBe(1); if (rate === 2) must(s, { type: 'charge', drone: d.id, rate: 2 });
    return run(s, 500, () => d.battery >= 1);
  };
  test('takes 180 s slow and 90 s fast, an interceptor 60 s fast', () => { near(full('relay', 1), 180, 1); near(full('relay', 2), 90, 1); near(full('interceptor', 2), 60, 1); near(full('jammer', 2), 90, 1); });
  test('a folded scout charges at half the rate of a spread one', () => { near(full('scout', 1, 'A4', true), 180, 1); near(full('scout', 1, 'A4'), 360, 2); });
  test('the bus is shared in the order of asking: everybody slow first, then the fast ones', () => {
    const s = deck(['A4', 'relay', { battery: 0 }], ['A5', 'relay', { battery: 0 }], ['H1', 'relay', { battery: 0 }], ['H2', 'jammer', { battery: 0 }]);
    const [a, b, c, j] = s.drones as [typeof s.drones[0], typeof s.drones[0], typeof s.drones[0], typeof s.drones[0]]; for (const d of s.drones) d.battery = 0;
    const rates = (n: number): number[] => { s.power.want.charging = n; step(s); step(s); return [a, b, c, j].map((d) => Math.round(d.chargeRate * 1800) / 10); };
    step(s); must(s, { type: 'charge', drone: a.id, rate: 2 }); must(s, { type: 'charge', drone: b.id, rate: 2 }); must(s, { type: 'charge', drone: j.id, rate: 0 });
    expect(rates(0)).toEqual([0, 0, 0, 0]); expect(rates(2)).toEqual([1, 1, 0, 0]); expect(rates(3)).toEqual([1, 1, 1, 0]); expect(rates(4)).toEqual([2, 1, 1, 0]); expect(rates(5)).toEqual([2, 2, 1, 0]);
    must(s, { type: 'charge', drone: j.id, rate: 1 }); expect(rates(4), 'one of two notches is half speed').toEqual([1, 1, 1, 0.6]);
  });
  test('only fast charging wears the airframe', () => {
    const wear = (rate: 1 | 2): number => { const s = deck(['A5', 'relay', { battery: 0 }]), d = on(s, 'A5'); step(s); if (rate === 2) must(s, { type: 'charge', drone: d.id, rate }); run(s, 200, () => d.battery >= 1); return d.wear; };
    expect(wear(1)).toBe(0); expect(wear(2)).toBeCloseTo(0.02, 3);
  });
  test('says when it starts and when it is done', () => {
    const s = deck(['A5', 'relay', { battery: 0.98 }]), d = on(s, 'A5'); run(s, 10); expect(d.charge).toBe(0); expect(d.battery).toBe(1);
    expect(s.events.map((e) => e.kind)).toEqual(expect.arrayContaining(['chargeStart', 'chargeDone'])); expect(s.reports.some((r) => r.text === `${d.tail} charged.`)).toBe(true);
  });
  test('starts on arrival, stays off once the player stops it, and starts again at the next plug', () => {
    const s = deck(['A3', 'relay', { battery: 0.3 }]), d = on(s, 'A3'); step(s); expect(d.charge).toBe(0);
    must(s, { type: 'move', drone: d.id, to: 'A5' }); run(s, 200, () => idle(s)); step(s); expect(spotOf(d)).toBe('A5'); expect(d.charge).toBe(1);
    must(s, { type: 'charge', drone: d.id, rate: 0 }); run(s, 30); expect(d.charge).toBe(0); expect(d.chargeRate).toBe(0);
    must(s, { type: 'move', drone: d.id, to: 'A4' }); run(s, 200, () => idle(s)); expect(d.charge).toBe(1);
  });
  test('stops while it is towed away', () => { const s = deck(['A5', 'relay', { battery: 0.3 }]), d = on(s, 'A5'); must(s, { type: 'move', drone: d.id, to: 'A1' }); run(s, 60, () => d.place.kind === 'tow'); expect(d.charge).toBe(0); const b = d.battery; run(s, 5); expect(d.battery).toBe(b); });
  test('is refused without a plug, naming the nearest one, and with live weapons on a strike drone', () => {
    const s = deck(['A3', 'relay', { battery: 0.3 }], ['A5', 'strike', { battery: 0.3 }]); step(s); const h = hashState(s), r = order(s, { type: 'charge', drone: on(s, 'A3').id, rate: 1 });
    expect(r.ok).toBe(false); if (!r.ok) { expect(r.reason.code).toBe('noPlug'); expect(r.reason.fix).toEqual({ type: 'move', drone: on(s, 'A3').id, to: 'A4' }); }
    expect(on(s, 'A5').charge).toBe(0); expect(refused(s, { type: 'charge', drone: on(s, 'A5').id, rate: 1 })).toBe('armed'); expect(hashState(s)).toBe(h);
  });
});

describe('jobs', () => {
  test('a loadout takes its time in a hangar bay and is there at the end, not before', () => {
    const s = deck(['H3', 'interceptor']), d = on(s, 'H3'); d.stores = { dart: 1 }; must(s, { type: 'loadout', drone: d.id, loadout: 'darts' });
    run(s, 49); expect(d.stores).toEqual({ dart: 1 }); run(s, 2); expect(d.job).toBeNull(); expect(d.stores).toEqual({ dart: 4 }); expect(d.armed).toBe(true); expect(refused(s, { type: 'loadout', drone: d.id, loadout: 'darts' })).toBe('already');
  });
  test('on deck it is refused, and the offered plan does the whole trip', () => {
    const s = deck(['A5', 'interceptor']), d = on(s, 'A5'), r = order(s, { type: 'loadout', drone: d.id, loadout: 'clean' }); if (r.ok) throw new Error('accepted');
    expect(r.reason.code).toBe('noBay'); must(s, r.reason.fix!); run(s, 300, () => d.loadout === 'clean'); expect(d.loadout).toBe('clean'); expect(d.armed).toBe(false); expect(d.level).toBe(1); step(s); expect(d.plan).toEqual([]);
  });
  test('repairs count as they go, and half a repair is worth half', () => {
    const s = deck(['H3', 'relay', { hull: 0.4, wear: 0.2 }]), d = on(s, 'H3'); must(s, { type: 'repair', drone: d.id }); expect(d.job!.need).toBeCloseTo(90); run(s, 45); expect(d.hull).toBeCloseTo(0.7, 2);
    must(s, { type: 'cancelJob', drone: d.id }); run(s, 5); expect(d.hull).toBeCloseTo(0.7, 2); must(s, { type: 'repair', drone: d.id }); run(s, 46); expect(d.hull).toBe(1); expect(d.wear).toBeCloseTo(0.08); expect(refused(s, { type: 'repair', drone: d.id })).toBe('sound');
  });
  test('a tow waits for the work to end and says so', () => {
    const s = deck(['H3', 'relay', { hull: 0.8 }]), d = on(s, 'H3'); must(s, { type: 'repair', drone: d.id }); must(s, { type: 'move', drone: d.id, to: 'H5' }); run(s, 10); expect(moveFor(s, d)!.why!.code).toBe('job'); run(s, 200, () => idle(s)); expect(spotOf(d)).toBe('H5'); expect(d.hull).toBe(1);
  });
  test('lashing takes 20 s, stops a launch, and comes off for a tow', () => {
    const s = deck('A5'), d = on(s, 'A5'); must(s, { type: 'lash', drone: d.id, on: true }); run(s, 19); expect(d.lashed).toBe(false); run(s, 2); expect(d.lashed).toBe(true);
    must(s, { type: 'move', drone: d.id, to: 'A4' }); run(s, 200, () => idle(s)); expect(spotOf(d)).toBe('A4'); expect(d.lashed).toBe(false);
    const c = deck('C1'); expect(refused(c, { type: 'lash', drone: on(c, 'C1').id, on: true })).toBe('noLash');
  });
});

describe('wings', () => {
  test('a scout opens its wings on the catapult by itself and then calls ready', () => {
    const s = deck(['A5', 'scout']), d = on(s, 'A5'); must(s, { type: 'launch', drone: d.id, cat: 'C2' }); run(s, 300, () => d.fold === 0); expect(spotOf(d)).toBe('C2'); step(s);
    expect(d.plan).toEqual([{ do: 'launch' }]); expect(d.phase).toBe('none'); expect(s.reports.some((r) => r.text === `${d.tail} ready on catapult 2.`)).toBe(true); expect(q.launchLane(s, d, 'C2')).toEqual([]);
  });
  test('with something beside it they stay folded, and open when that has gone', () => {
    const s = deck(['C1', 'scout'], 'A5'), d = on(s, 'C1'), n = on(s, 'A5'); const c = spotDef('C1'), y = c.y + AIRFRAMES.scout.span / 2; Object.assign(n.pose, { x: c.x, y, px: c.x, py: y }); n.place = { kind: 'loose' }; run(s, 15); expect(d.fold).toBe(1); expect(refused(s, { type: 'fold', drone: d.id, folded: false })).toBe('noRoom');
    must(s, { type: 'move', drone: n.id, to: 'A3' }); run(s, 120, () => d.fold === 0); expect(d.fold).toBe(0);
  });
  test('wings do not open tip to tip: a relay next door has to be able to turn out, and a folded scout next door is offered the way out', () => {
    const wide = deck(['S1', 'relay'], ['S2', 'scout']); expect(refused(wide, { type: 'fold', drone: on(wide, 'S2').id, folded: false })).toBe('noRoom');
    const s = deck(['S1', 'scout'], ['S2', 'scout']), d = on(s, 'S1'); must(s, { type: 'fold', drone: on(s, 'S2').id, folded: false }); run(s, 10); must(s, { type: 'move', drone: d.id, to: 'C2' }); run(s, 5);
    const why = moveFor(s, d)!.why!; expect(why.code).toBe('blocked'); expect(why.fix).toEqual({ type: 'fold', drone: on(s, 'S2').id, folded: true }); must(s, why.fix!); run(s, 120, () => idle(s)); expect(spotOf(d)).toBe('C2');
  });
  test('two scouts side by side on the catapults: one opens, the other waits for it to go', () => {
    const s = deck(['C1', 'scout'], ['C2', 'scout']), a = on(s, 'C1'), b = on(s, 'C2'); run(s, 30); expect([a.fold, b.fold].sort()).toEqual([0, 1]);
    const [open, shut] = a.fold === 0 ? [a, b] : [b, a]; must(s, { type: 'move', drone: open.id, to: 'A3' }); run(s, 120, () => shut.fold === 0); expect(shut.fold).toBe(0);
  });
  test('folding on the catapult stands it down', () => { const s = deck(['C1', 'scout']), d = on(s, 'C1'); run(s, 12); expect(d.fold).toBe(0); must(s, { type: 'fold', drone: d.id, folded: true }); run(s, 20); expect(d.fold).toBe(1); expect(d.plan).toEqual([]); });
  test('no opening them over a lift, in a bulkhead or into a neighbour', () => { 
    const s = deck(['S1', 'scout'], ['H4', 'scout'], ['A4', 'scout', { spread: true }], ['A5', 'scout']), reach = AIRFRAMES.scout.span / 2;
    // The reasons are really there: lift 1, the aft bulkhead, and the open wing next door.
    expect(spotDef('S1').x - reach).toBeLessThan(LIFTS.L1.x + LIFTS.L1.l / 2); expect(spotDef('H4').x - reach).toBeLessThan(BULKHEADS[0]!.x); expect(spotDef('A5').x - spotDef('A4').x).toBeLessThan(2 * reach);
    for (const x of ['S1', 'H4', 'A5']) expect(refused(s, { type: 'fold', drone: on(s, x).id, folded: false }), x).toBe('noRoom');
  });
  test('on the long deck a scout has room to open beside a folded neighbour', () => { const s = deck(['S2', 'scout'], ['S3', 'strike'], ['A4', 'strike'], ['A5', 'scout']); for (const x of ['S2', 'A5']) must(s, { type: 'fold', drone: on(s, x).id, folded: false }); run(s, 20); for (const x of ['S2', 'A5']) expect(on(s, x).fold, x).toBe(0); });
});

describe('changing your mind on a lift', () => {
  test('called back before it leaves, the lift stays until the airframe is off it, also when that is stopped as well', () => {
    for (const wait of [2, 6, 8, 10, 12]) {
      const s = deck(['S1', 'swarm']), d = on(s, 'S1'), l = s.deck.lifts.find((x) => x.id === 'L1')!; must(s, { type: 'move', drone: d.id, to: 'H8', via: 'L1' }); run(s, 120, () => l.target === 1); expect(l.target).toBe(1);
      must(s, { type: 'move', drone: d.id, to: 'A5' }); run(s, wait); expect(l.pos).toBe(0); order(s, { type: 'cancel', drone: d.id }); run(s, 200, () => idle(s)); expect(d.level).toBe(0); expect(d.place.kind).toBe('spot');
    }
  });
});

describe('plans', () => {
  test('load, go up, stand ready: one order, and it does not launch by itself', () => {
    const s = deck(['H8', 'interceptor', { battery: 0.6 }]), d = on(s, 'H8'); must(s, { type: 'plan', drone: d.id, plan: [{ do: 'load', loadout: 'clean' }, { do: 'charge', until: 0.8 }, { do: 'launch' }] });
    run(s, 700, () => d.plan[0]?.do === 'launch' && d.place.kind === 'spot' && spotOf(d).startsWith('C')); expect(spotOf(d)).toMatch(/^C[12]$/); expect(d.loadout).toBe('clean'); expect(d.battery).toBeGreaterThanOrEqual(0.8); run(s, 30); expect(d.phase).toBe('none');
  });
  test('waits for a taken spot and goes on when it is free', () => {
    const s = deck('A5', 'C1'), d = on(s, 'A5'), x = on(s, 'C1'); must(s, { type: 'plan', drone: d.id, plan: [{ do: 'goto', to: 'C1', via: null }, { do: 'launch' }] }); run(s, 10); expect(q.planWhy(s, d)!.code).toBe('taken');
    must(s, { type: 'move', drone: x.id, to: 'S1' }); run(s, 300, () => spotOf(d) === 'C1'); expect(spotOf(d)).toBe('C1');
  });
  test('cancelling the tow or ordering another one ends the plan', () => {
    const s = deck('A5'), d = on(s, 'A5'); must(s, { type: 'launch', drone: d.id, cat: 'C1' }); run(s, 2); must(s, { type: 'cancel', drone: d.id }); run(s, 60); expect(spotOf(d)).toBe('A5'); expect(d.plan).toEqual([]);
    must(s, { type: 'launch', drone: d.id, cat: 'C1' }); run(s, 1); must(s, { type: 'move', drone: d.id, to: 'A4' }); run(s, 100, () => idle(s)); run(s, 5); expect(spotOf(d)).toBe('A4'); expect(d.plan).toEqual([]);
  });
  test('nonsense is refused and changes nothing', () => {
    const s = deck('A5', ['HV1', 'lifter']), d = on(s, 'A5'), l = on(s, 'HV1'), h = hashState(s), bad = (drone: number, plan: unknown): string => refused(s, { type: 'plan', drone, plan } as Order);
    expect(bad(d.id, [{ do: 'launch' }, { do: 'repair' }])).toBe('badPlan'); expect(bad(d.id, [{ do: 'goto', to: 'Z9', via: null }])).toBe('noSpot'); expect(bad(l.id, [{ do: 'goto', to: 'C1', via: null }])).toBe('tooBig'); expect(bad(d.id, [{ do: 'load', loadout: 'winch' }])).toBe('noLoadout'); expect(bad(d.id, [{ do: 'charge', until: 7 }])).toBe('badPlan'); expect(bad(d.id, 'x')).toBe('badPlan'); expect(hashState(s)).toBe(h);
  });
});

describe('losses and the player', () => {
  test('a wreck fouls the strip for 40 s and is then cleared away', () => {
    const s = deck('A5'), d = putOnStrip(s, on(s, 'A5').id); d.place = { kind: 'wreck', clear: 0 }; run(s, 39); expect(s.deck.strip.foul.length).toBe(1); run(s, 2); expect(d.place.kind).toBe('gone'); expect(s.deck.strip.foul).toEqual([]);
  });
  test('pushing overboard frees the spot at once, costs confidence, and only works on the flight deck', () => {
    const s = createState({ ...calm([at('A5', 'interceptor', { num: 1 }), at('H3', 'interceptor', { num: 2 }), at('A4', 'interceptor', { num: 3 })]), id: 'sandbox' }, 1), d = on(s, 'A5'), was = s.confidence; step(s); expect(refused(s, { type: 'pushOverboard', drone: on(s, 'H3').id })).toBe('below'); must(s, { type: 'move', drone: d.id, to: 'A1' }); run(s, 3);
    must(s, { type: 'pushOverboard', drone: d.id }); expect(d.place.kind).toBe('gone'); expect(idle(s)).toBe(true); run(s, 1); expect(s.confidence).toBe(was - 6); expect(q.previewMove(s, on(s, 'A4').id, 'A5').why).toBeNull();
  });
  test('weapons can be dropped on deck, not below', () => { const s = deck('A5', 'H3'), d = on(s, 'A5'); must(s, { type: 'dropStores', drone: d.id }); expect(d.armed).toBe(false); expect(d.loadout).toBe('clean'); expect(refused(s, { type: 'dropStores', drone: d.id })).toBe('unarmed'); expect(refused(s, { type: 'dropStores', drone: on(s, 'H3').id })).toBe('below'); });
  test('the rules get a drone back 20 s after the player is done with it, or at once when released', () => {
    const s = deck('A5'), d = on(s, 'A5'); must(s, { type: 'move', drone: d.id, to: 'A4' }); expect(d.manual).toBe(true); run(s, 200, () => idle(s)); run(s, 19); expect(d.manual).toBe(true); run(s, 2); expect(d.manual).toBe(false);
    must(s, { type: 'lash', drone: d.id, on: true }); must(s, { type: 'releaseManual', drone: d.id }); expect(d.manual).toBe(false);
    applyOrder(s, { type: 'cancelJob', drone: d.id }, { by: 'rule', ruleId: 3 }); expect(d.manual).toBe(false); expect(d.cause).toEqual({ by: 'rule', ruleId: 3 });
  });
  test('hazards go away when their time is up', () => { const s = deck('A5'); s.deck.hazards.push({ id: s.nextId++, kind: 'exhaust', level: 0, x: spotDef('A5').x, y: spotDef('A5').y - 8, r: 6, until: 5, ref: null }); must(s, { type: 'move', drone: on(s, 'A5').id, to: 'C1' }); run(s, 3); expect(moveFor(s, on(s, 'A5'))!.phase).toBe('waiting'); run(s, 3); expect(s.deck.hazards).toEqual([]); expect(moveFor(s, on(s, 'A5'))!.phase).not.toBe('waiting'); });
  test('every refusal leaves the world as it was', () => {
    const s = createState(calm([at('A5', 'relay', { num: 1 }), at('HV1', 'lifter', { num: 2 }), at('C1', 'scout', { num: 3 })]), 1); run(s, 20); const h = hashState(s);
    for (const d of s.drones) for (const o of [{ type: 'charge', drone: d.id, rate: 2 }, { type: 'loadout', drone: d.id, loadout: 'nope' }, { type: 'repair', drone: d.id }, { type: 'cancelJob', drone: d.id }, { type: 'dropStores', drone: d.id }, { type: 'releaseManual', drone: d.id }, { type: 'lash', drone: d.id, on: false }, { type: 'cancel', drone: d.id }] as Order[]) { const r = order(s, o); expect(r.ok, `${d.tail} ${o.type}`).toBe(false); if (!r.ok) expect(r.reason.text.length).toBeGreaterThan(5); }
    expect(hashState(s)).toBe(h);
  });
});
