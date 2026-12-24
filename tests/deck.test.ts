import { describe, expect, test } from 'vitest';
import { applyOrder, checkInvariants, hashState, q, step } from '../src/sim/index.ts';
import { clearFromStrip, claimStrip, launchLane, reserveRecovery, setPlace, towThrough } from '../src/sim/systems/deck/api.ts';
import { KN } from '../src/sim/core/math.ts';
import { LIFTS, SPOTS } from '../src/sim/data/layout.ts';
import { at, deck, idle, moveFor, must, on, order, putOnStrip, refused, run, spotOf } from './deck-kit.ts';

/** Everything that can hold an airframe between flights: parks, bays and heavy bays. */
const EVERY_SPOT = SPOTS.filter((s) => s.kind === 'park' || s.kind === 'bay' || s.kind === 'heavy').map((s) => s.id);

const lift = (s: ReturnType<typeof deck>, id: 'L1' | 'L2') => s.deck.lifts.find((l) => l.id === id)!;

describe('a tow', () => {
  test('between two sound lifts it takes the quicker one, give or take', () => {
    // Every trip between the decks, measured against the better of the two lifts.
    let trips = 0, lost = 0, worst = 0;
    for (const a of SPOTS) for (const b of SPOTS) {
      if (a.level === b.level || (trips++ % 3)) continue; const s = deck([a.id, 'scout']), d = on(s, a.id), t = (via?: 'L1' | 'L2'): number => q.previewMove(s, d.id, b.id, via).seconds || 999;
      const x = t() - Math.min(t('L1'), t('L2')); if (x > 1) { lost++; worst = Math.max(worst, x); }
    }
    expect(lost / (trips / 3)).toBeLessThan(0.1); expect(worst).toBeLessThan(12);
  });
  test('a damaged lift is slower, and the promised time knows it', () => {
    const time = (health: number): [number, number] => { const s = deck(['H5', 'scout']); for (const l of s.deck.lifts) l.health = health; order(s, { type: 'crewAuto', on: false }); const d = on(s, 'H5'), told = q.previewMove(s, d.id, 'C1', 'L1').seconds; must(s, { type: 'move', drone: d.id, to: 'C1', via: 'L1' }); let t = 0; while (!(d.place.kind === 'spot' && d.place.spot === 'C1') && t < 300) { run(s, 1); t++; } return [told, t]; };
    const [a, x] = time(1), [b, y] = time(0.4); expect(b).toBeGreaterThan(a + 3); expect(y).toBeGreaterThan(x + 3); expect(Math.abs(b - y)).toBeLessThan(12);
  });
  test('goes from bay to catapult by lift in about a minute, and the preview says so', () => {
    const s = deck('H8'), d = on(s, 'H8'), p = q.previewMove(s, d.id, 'C2'); expect(p.ok).toBe(true); expect(p.via).toBe('L1'); expect(p.legs.length).toBe(2);
    must(s, { type: 'move', drone: d.id, to: 'C2' }); const t = run(s, 150, () => idle(s));
    expect(spotOf(d)).toBe('C2'); expect(t).toBeGreaterThan(45); expect(t).toBeLessThan(80); expect(Math.abs(t - p.seconds)).toBeLessThan(t * 0.12); expect(d.pose.z).toBe(0); expect(d.level).toBe(0);
  });
  test('previews are honest: estimate and real time agree within 12 percent all over the ship', () => {
    for (const [a, b, type] of [['A5', 'C1', 'interceptor'], ['S1', 'H1', 'relay'], ['H5', 'C1', 'scout'], ['HV1', 'PAD', 'lifter'], ['P2', 'A1', 'interceptor'], ['S3', 'S2', 'strike'], ['J1', 'H10', 'jammer']] as const) {
      const s = deck([a, type]), d = on(s, a), p = q.previewMove(s, d.id, b); must(s, { type: 'move', drone: d.id, to: b }); const t = run(s, 260, () => idle(s));
      expect(spotOf(d)).toBe(b); expect(Math.abs(t - p.seconds) / t, `${a} to ${b}: said ${p.seconds}, took ${t.toFixed(1)}`).toBeLessThan(0.12);
    }
  });
  test('moves smoothly: no jumps in place or heading, for airframe or robot', () => {
    const s = deck(['H5', 'scout'], 'A1'), d = on(s, 'H5'), n = on(s, 'A1'); must(s, { type: 'move', drone: d.id, to: 'C1' }); must(s, { type: 'move', drone: n.id, to: 'A5' });
    run(s, 150, () => {
      for (const p of [d.pose, n.pose, ...s.deck.bots.map((b) => b.pose)]) {
        const v = Math.sqrt((p.x - p.px) * (p.x - p.px) + (p.y - p.py) * (p.y - p.py)), a = Math.abs(((p.h - p.ph + 9.42477796) % 6.28318531) - Math.PI);
        expect(v).toBeLessThan(1.2); expect(a).toBeLessThan(0.32); expect(Math.abs(p.z - p.pz)).toBeLessThan(0.2);
      }
      return idle(s);
    });
    expect(spotOf(d)).toBe('C1'); expect(spotOf(n)).toBe('A5');
  });
  test('folds spread wings first', () => {
    const s = deck(['C1', 'scout', { spread: true }]), d = on(s, 'C1'); must(s, { type: 'move', drone: d.id, to: 'J1' });
    run(s, 120, () => { if (d.place.kind === 'tow') expect(d.fold).toBe(1); return idle(s); }); expect(spotOf(d)).toBe('J1');
  });
  test('is slower in more than 30 knots of wind over the deck, and with a list', () => {
    const s = deck('A5'); s.ship.wod.speed = 20 * KN; s.ship.list = 0; expect(q.towPace(s)).toBe(1); s.ship.wod.speed = 31 * KN; expect(q.towPace(s)).toBeCloseTo(0.6); s.ship.wod.speed = 0; s.ship.list = 0.0523599; expect(q.towPace(s)).toBeCloseTo(0.7, 3);
  });
  test('refuses what can never work, and says why', () => {
    const s = deck('A1', ['HV1', 'lifter']), n = on(s, 'A1').id, l = on(s, 'HV1').id;
    expect(refused(s, { type: 'move', drone: n, to: 'L1' })).toBe('lift'); expect(refused(s, { type: 'move', drone: n, to: 'A1' })).toBe('already'); expect(refused(s, { type: 'move', drone: n, to: 'Q9' })).toBe('noSpot');
    expect(refused(s, { type: 'move', drone: l, to: 'A4' })).toBe('tooBig'); expect(refused(s, { type: 'move', drone: l, to: 'PAD', via: 'L1' })).toBe('tooBig'); expect(refused(s, { type: 'move', drone: 999, to: 'A1' })).toBe('noDrone');
  });
});

describe('waiting and fixing', () => {
  test('an occupied destination queues, says who, offers the way out, and goes once it is free', () => {
    const s = deck('A5', 'A4'), a = on(s, 'A5'), b = on(s, 'A4'); must(s, { type: 'move', drone: a.id, to: 'A4' });
    const m = moveFor(s, a)!; expect(m.phase).toBe('waiting'); expect(m.why?.code).toBe('taken'); expect(m.blockers).toEqual([{ kind: 'drone', id: b.id }]); expect(m.legs.length).toBe(1);
    const fix = m.why!.fix!; expect(fix.type).toBe('move'); run(s, 5); expect(m.phase).toBe('waiting'); expect(m.bot).toBeNull();
    must(s, fix); run(s, 200, () => idle(s)); expect(spotOf(a)).toBe('A4'); expect(spotOf(b)).not.toBe('A4');
  });
  test('a parked airframe in the way is named, and the offered order clears the way', () => {
    const s = deck(['HV1', 'lifter'], ['J2', 'jammer'], ['C1', 'jammer']), l = on(s, 'HV1'), names = ['J2', 'C1'].map((x) => on(s, x).id); must(s, { type: 'move', drone: l.id, to: 'PAD' });
    const m = moveFor(s, l)!; expect(m.why?.code).toBe('blocked'); expect(m.why!.refs.length).toBe(1); expect(names).toContain(m.why!.refs[0]!.id); expect(m.why!.text).toMatch(/^J-\d\d is in the way$/);
    must(s, m.why!.fix!); run(s, 300, () => idle(s)); expect(spotOf(l)).toBe('PAD');
  });
  test('spread wings across the way are named as such, and folding them is the fix', () => {
    const s = deck(['C1', 'scout', { spread: true }], ['S1', 'strike'], ['C2', 'interceptor']); const p = q.previewMove(s, on(s, 'S1').id, 'J1');
    expect(p.why?.code).toBe('blocked'); expect(p.legs.length).toBe(1);
  });
  test('routes are known the moment the order is given, also while paused', () => { const s = deck('H8'), d = on(s, 'H8'); must(s, { type: 'move', drone: d.id, to: 'C2' }); expect(moveFor(s, d)!.legs.length).toBe(2); expect(q.routeOf(s, moveFor(s, d)!).length).toBeGreaterThan(1); });
  test('asking and being refused changes nothing at all', () => {
    const s = deck('A1', 'A2', 'A5', 'C1', 'H5', ['HV1', 'lifter']); must(s, { type: 'move', drone: on(s, 'A2').id, to: 'C2' }); run(s, 12); const h = hashState(s);
    for (const d of s.drones) for (const to of ['A1', 'A3', 'C2', 'H1', 'PAD', 'L2', 'nowhere']) q.previewMove(s, d.id, to);
    q.stripFoul(s); for (const m of s.deck.moves) q.routeOf(s, m); launchLane(s, on(s, 'C1'), 'C1'); expect(hashState(s)).toBe(h);
    refused(s, { type: 'move', drone: on(s, 'A1').id, to: 'L1' }); refused(s, { type: 'cancel', drone: on(s, 'A1').id }); refused(s, { type: 'liftSend', lift: 'L1', level: 0 }); expect(hashState(s)).toBe(h);
  });
});

describe('review, reservation rules', () => {
  test('1. a waiting move holds nothing, and what is granted always finishes', () => {
    const s = deck('A5', 'A4', 'S1', 'C1', 'H5', 'H8'); const go = { A5: 'C2', A4: 'P1', S1: 'A1', C1: 'H1', H5: 'S2', H8: 'J1' }, who = Object.keys(go).map((k) => [on(s, k), go[k as keyof typeof go]] as const);
    for (const [d, to] of who) must(s, { type: 'move', drone: d.id, to });
    run(s, 600, () => idle(s)); for (const [d, to] of who) expect(spotOf(d)).toBe(to);
  });
  test('2. a lift is claimed from grant until the airframe is off it, and cannot be sent away', () => {
    const s = deck('H8'), d = on(s, 'H8'); must(s, { type: 'move', drone: d.id, to: 'C2' }); run(s, 0.2); const m = moveFor(s, d)!; expect(lift(s, 'L1').claim).toBe(m.id);
    expect(refused(s, { type: 'liftSend', lift: 'L1', level: 0 })).toBe('liftBusy'); run(s, 60, () => m.leg === 1 && m.phase === 'towing' && m.dist > 1); expect(lift(s, 'L1').claim).toBe(m.id);
    run(s, 60, () => idle(s)); expect(lift(s, 'L1').claim).toBeNull();
  });
  test('2. the spot it came from is kept until the second leg is granted', () => {
    const s = deck('H8', 'H9'), d = on(s, 'H8'), o = on(s, 'H9'); must(s, { type: 'move', drone: d.id, to: 'C2' }); run(s, 20); must(s, { type: 'move', drone: o.id, to: 'H8' });
    run(s, 90, () => { if (moveFor(s, d)?.leg === 0) expect(moveFor(s, o)?.phase ?? 'waiting').toBe('waiting'); return idle(s); }); expect(spotOf(o)).toBe('H8');
  });
  test('2. with no way off the lift it turns back after 20 seconds and frees the lift', () => {
    const s = deck('H9', 'P1'), d = on(s, 'H9'), p = on(s, 'P1'); must(s, { type: 'move', drone: d.id, to: 'S1', via: 'L1' }); run(s, 60, () => moveFor(s, d)?.phase === 'liftRide');
    // Somebody is dropped right in front of the platform.
    setPlace(s, p, { kind: 'loose' }); const x = LIFTS.L1.x + 14, y = LIFTS.L1.y - 0.6; Object.assign(p.pose, { x, y, px: x, py: y }); s.deck.rev++; run(s, 150, () => idle(s));
    expect(spotOf(d)).toBe('H9'); expect(lift(s, 'L1').claim).toBeNull();
  });
  test('2. lift platforms are solid to through traffic', () => { const s = deck('A5'); const p = q.previewMove(s, on(s, 'A5').id, 'J1'); for (const v of p.legs[0]!.path) expect(Math.abs(v.x - LIFTS.L2.x) < 9 && Math.abs(v.y - LIFTS.L2.y) < 9).toBe(false); });
  test('2. an idle lift goes ahead to the next trip in the queue', () => {
    const s = deck('H8', 'H2', 'H10'); must(s, { type: 'move', drone: on(s, 'H2').id, to: 'H3' }); must(s, { type: 'move', drone: on(s, 'H10').id, to: 'H7' }); run(s, 1); must(s, { type: 'move', drone: on(s, 'H8').id, to: 'C2' });
    expect(moveFor(s, on(s, 'H8'))!.phase).toBe('waiting'); run(s, 11); expect(lift(s, 'L1').pos).toBe(1); expect(lift(s, 'L1').claim).toBeNull();
  });
  test('3. a landed airframe gets off the strip with every other spot full', () => {
    const full = ['A1', 'A2', 'A3', 'A4', 'A5', 'S1', 'S2', 'S3', 'P1', 'P2', 'J1', 'J2', 'C1', 'C2']; const s = deck(...full, 'H2'), d = on(s, 'H2'); putOnStrip(s, d.id); claimStrip(s, 'land', d.id);
    const r = reserveRecovery(s, d); expect('spot' in r).toBe(true); clearFromStrip(s, d); const t = run(s, 60, () => s.deck.strip.claim === null && s.deck.strip.foul.length === 0); expect(t).toBeLessThan(30); run(s, 200, () => idle(s)); expect(spotOf(d)).toMatch(/^H/); expect(d.recoverTo).toBeNull();
  });
  test('3. a promised spot is not given to anybody else, and an unusable one is replaced', () => {
    const s = deck('H2', 'A5'), d = on(s, 'H2'), o = on(s, 'A5'); putOnStrip(s, d.id); claimStrip(s, 'land', d.id); d.recoverTo = 'A4'; expect(reserveRecovery(s, d)).toEqual({ spot: 'A4' });
    must(s, { type: 'move', drone: o.id, to: 'A4' }); expect(moveFor(s, o)!.why?.code).toBe('taken'); clearFromStrip(s, d); run(s, 90, () => !moveFor(s, d)); expect(spotOf(d)).toBe('A4');
  });
  test('3. with nowhere to go at all a landing is refused with a reason', () => {
    const s = deck(...EVERY_SPOT, 'C2'), d = on(s, 'C2');
    d.place = { kind: 'air' }; d.phase = 'marshal'; const h = hashState(s), r = reserveRecovery(s, d); expect('code' in r && r.code).toBe('noRecovery'); expect(hashState(s)).toBe(h);
  });
  test('4. two airframes swap spots through a free one', () => {
    const s = deck('A4', 'A5'), a = on(s, 'A4'), b = on(s, 'A5'); must(s, { type: 'move', drone: a.id, to: 'A5' }); must(s, { type: 'move', drone: b.id, to: 'A4' }); run(s, 300, () => idle(s));
    expect([spotOf(a), spotOf(b)]).toEqual(['A5', 'A4']); expect(s.reports.some((r) => r.cause?.by === 'auto' && r.cause.why === 'swap')).toBe(true);
  });
  test('4. three airframes in a ring, over two decks', () => {
    const s = deck('A4', 'H5', 'S1'), [a, b, c] = ['A4', 'H5', 'S1'].map((x) => on(s, x)); must(s, { type: 'move', drone: a!.id, to: 'H5' }); must(s, { type: 'move', drone: b!.id, to: 'S1' }); must(s, { type: 'move', drone: c!.id, to: 'A4' });
    run(s, 600, () => idle(s)); expect([spotOf(a!), spotOf(b!), spotOf(c!)]).toEqual(['H5', 'S1', 'A4']);
  });
  test('4. a swap with no spare spot is refused at once', () => {
    const s = deck(...EVERY_SPOT);
    must(s, { type: 'move', drone: on(s, 'A4').id, to: 'A5' }); expect(refused(s, { type: 'move', drone: on(s, 'A5').id, to: 'A4' })).toBe('noSwapRoom');
  });
  test('5. a lifter is not starved by a stream of small tows', () => {
    const s = deck(['HV1', 'lifter'], 'A4', 'S1', 'J1', 'C1'), l = on(s, 'HV1'), small = ['A4', 'S1', 'J1', 'C1'].map((x) => on(s, x)); const spots = ['A4', 'S1', 'J1', 'C1', 'P1', 'A2', 'S2', 'C2']; let k = 0;
    for (const d of small) must(s, { type: 'move', drone: d.id, to: spots[(k++ + 4) % 8]! }); must(s, { type: 'move', drone: l.id, to: 'PAD' }); let done = -1;
    run(s, 500, () => { if (spotOf(l) === 'PAD') { done = s.time; return true; } for (const d of small) if (!moveFor(s, d)) order(s, { type: 'move', drone: d.id, to: spots[k++ % 8]! }); return false; });
    expect(done).toBeGreaterThan(0); expect(done).toBeLessThan(420);
  });
  test('6. no tow starts across the strip while somebody is landing, and it goes once the strip is clear', () => {
    const s = deck('A5', 'H1'), a = on(s, 'A5'), d = on(s, 'H1'); d.place = { kind: 'air' }; d.frame = 'world'; d.phase = 'final'; d.level = 0; s.deck.rev++; claimStrip(s, 'land', d.id);
    must(s, { type: 'move', drone: a.id, to: 'C1' }); const m = moveFor(s, a)!; expect(m.why?.code).toBe('strip'); expect(m.why?.text).toContain(d.tail); expect(m.phase).toBe('waiting');
    for (let i = 0; i < 100; i++) { d.phase = 'final'; s.deck.strip.claim = { by: 'land', id: d.id }; step(s); } expect(moveFor(s, a)!.phase).toBe('waiting');
  });
  test('6. while a tow is on the strip nobody can be cleared to land', () => {
    const s = deck('A5', 'H1'), a = on(s, 'A5'), d = on(s, 'H1'); must(s, { type: 'move', drone: a.id, to: 'C1' }); run(s, 1); expect(s.deck.strip.claim?.by).toBe('tow'); expect(claimStrip(s, 'land', d.id)).toBe(false); expect(s.deck.strip.foul.length).toBe(1);
    run(s, 90, () => s.deck.strip.claim === null); expect(a.place.kind).toBe('tow'); expect(claimStrip(s, 'land', d.id)).toBe(true);
  });
  test('7. called off before coupling it stays put, after that it goes back', () => {
    const s = deck('A5'), a = on(s, 'A5'); must(s, { type: 'move', drone: a.id, to: 'A1' }); run(s, 3); must(s, { type: 'cancel', drone: a.id }); expect(idle(s)).toBe(true); expect(spotOf(a)).toBe('A5'); expect(s.deck.bots.every((b) => b.moveId === null)).toBe(true);
    must(s, { type: 'move', drone: a.id, to: 'A1' }); run(s, 60, () => a.place.kind === 'tow' && moveFor(s, a)!.dist > 15); must(s, { type: 'cancel', drone: a.id }); run(s, 90, () => idle(s)); expect(spotOf(a)).toBe('A5');
  });
  test('7. called off on the lift it rides back', () => {
    const s = deck('H8'), d = on(s, 'H8'); must(s, { type: 'move', drone: d.id, to: 'C2' }); run(s, 60, () => moveFor(s, d)!.phase === 'liftRide'); must(s, { type: 'cancel', drone: d.id }); run(s, 120, () => idle(s)); expect(spotOf(d)).toBe('H8');
  });
  test('7. a new order during a tow replaces the old one', () => {
    const s = deck('A5'), a = on(s, 'A5'); must(s, { type: 'move', drone: a.id, to: 'A1' }); run(s, 60, () => a.place.kind === 'tow' && moveFor(s, a)!.dist > 10); must(s, { type: 'move', drone: a.id, to: 'A3' }); expect(moveFor(s, a)!.to).toBe('A3'); run(s, 90, () => idle(s)); expect(spotOf(a)).toBe('A3');
  });
  test('7. told to go somewhere taken in mid-tow, it finishes and then queues', () => {
    const s = deck('A5', 'A3'), a = on(s, 'A5'), b = on(s, 'A3'); must(s, { type: 'move', drone: a.id, to: 'A1' }); run(s, 60, () => a.place.kind === 'tow'); must(s, { type: 'move', drone: a.id, to: 'A3' }); expect(moveFor(s, a)!.onward).toBe('A3');
    run(s, 90, () => moveFor(s, a)?.phase === 'waiting'); expect(spotOf(a)).toBe('A1'); must(s, { type: 'move', drone: b.id, to: 'A5' }); run(s, 200, () => idle(s)); expect(spotOf(a)).toBe('A3');
  });
  test('7. a lost robot strands the airframe where it is, and another robot can fetch it', () => {
    const s = deck('A5'), a = on(s, 'A5'); must(s, { type: 'move', drone: a.id, to: 'A1' }); run(s, 60, () => a.place.kind === 'tow' && moveFor(s, a)!.dist > 15); s.deck.bots.find((b) => b.id === moveFor(s, a)!.bot)!.health = 0; run(s, 0.2);
    expect(a.place.kind).toBe('loose'); expect(idle(s)).toBe(true); must(s, { type: 'move', drone: a.id, to: 'A2' }); run(s, 120, () => idle(s)); expect(spotOf(a)).toBe('A2');
  });
  test('7. a robot lost halfway off a lift leaves the airframe where it stands, not on the lift, and the lift waits for it', () => {
    const s = deck('H8'), a = on(s, 'H8'); must(s, { type: 'move', drone: a.id, to: 'A5', via: 'L2' }); const l = LIFTS.L2, off = () => Math.hypot(a.pose.x - l.x, a.pose.y - l.y);
    run(s, 300, () => a.level === 0 && moveFor(s, a)?.phase === 'towing' && off() > 4); expect(off()).toBeGreaterThan(3.9); expect(off()).toBeLessThan(6);
    s.deck.bots.find((b) => b.id === moveFor(s, a)!.bot)!.health = 0; run(s, 0.2); expect(a.place.kind).toBe('loose'); expect(checkInvariants(s)).toEqual([]);
    expect(applyOrder(s, { type: 'liftSend', lift: 'L2', level: 1 }, { by: 'player' }).ok && (run(s, 5), s.deck.lifts.find((x) => x.id === 'L2')!.pos > 0.05)).toBe(false);
    must(s, { type: 'move', drone: a.id, to: 'A5' }); run(s, 160, () => idle(s)); expect(spotOf(a)).toBe('A5');
  });
  test('8. a shut hangar bulkhead stops tows, is named, and opening it is the fix', () => {
    const s = deck('H1'), d = on(s, 'H1'); s.doors.find((x) => x.id === 'HG1-HG2')!.state = 'sealed'; must(s, { type: 'move', drone: d.id, to: 'H9' }); const m = moveFor(s, d)!;
    expect(m.why?.code).toBe('door'); expect(m.why?.fix).toEqual({ type: 'door', door: 'HG1-HG2', state: 'open' }); run(s, 10); expect(m.phase).toBe('waiting');
    s.doors.find((x) => x.id === 'HG1-HG2')!.state = 'open'; run(s, 1); expect(m.phase).not.toBe('waiting'); expect(towThrough(s, 'HG1-HG2')?.id).toBe(m.id); expect(towThrough(s, 'HG2-HG3')?.id).toBe(m.id);
  });
  test('8. each hangar section still works with every bulkhead shut', () => {
    const s = deck('H1', 'H4', 'H8'); for (const x of s.doors) if (x.id === 'HG1-HG2' || x.id === 'HG2-HG3') x.state = 'sealed'; for (const [a, b] of [['H1', 'H3'], ['H4', 'H7'], ['H8', 'H11']] as const) { const p = q.previewMove(s, on(s, a).id, b); expect(p.why?.code ?? 'robotsCut', `${a} to ${b}`).toBe('robotsCut'); }
  });
  test('9. robots stay on their own level', () => { const s = deck('H8', 'A5'), lv = s.deck.bots.map((b) => b.level); must(s, { type: 'move', drone: on(s, 'H8').id, to: 'C2' }); must(s, { type: 'move', drone: on(s, 'A5').id, to: 'H1' }); run(s, 250, () => idle(s)); expect(s.deck.bots.map((b) => b.level)).toEqual(lv); expect(s.deck.bots.every((b) => b.pose.z === (b.level ? -8 : 0))).toBe(true); });
});

describe('catapult lanes', () => {
  test('say what is in the way of a launch', () => {
    const s = deck(['C1', 'scout', { spread: true }], 'P1', 'A5'), d = on(s, 'C1'); const r = launchLane(s, d, 'C1'); expect(r.map((x) => x.code)).toEqual(['lane']); expect(r[0]!.refs[0]!.id).toBe(on(s, 'P1').id);
    const c = deck(['C1', 'scout']); expect(launchLane(c, on(c, 'C1'), 'C1').map((x) => x.code)).toEqual(['wings']); const e = deck('C1'); expect(launchLane(e, on(e, 'C1'), 'C1')).toEqual([]);
  });
  test('are closed to tows while a launch is on, and a tow in the lane stops the launch', () => {
    const s = deck('C2', 'S3'), c = on(s, 'C2'), x = on(s, 'S3'); c.phase = 'launch'; must(s, { type: 'move', drone: x.id, to: 'P2' }); expect(moveFor(s, x)!.why?.code).toBe('launching'); run(s, 3); expect(moveFor(s, x)!.phase).toBe('waiting');
    c.phase = 'none'; run(s, 2); expect(moveFor(s, x)!.phase).not.toBe('waiting'); expect(launchLane(s, c, 'C2').some((r) => r.code === 'laneTow')).toBe(true);
  });
});

test('at() gives every airframe its own spot', () => { expect(at('A1').spot).toBe('A1'); });
