import { describe, expect, test } from 'vitest';
import { convexOverlap, distPointPoly, placePoly, pointInPoly, polyRadius } from '../src/sim/core/geom.ts';
import { compAt, spotDef } from '../src/sim/core/state.ts';
import { AIRFRAMES } from '../src/sim/data/airframes.ts';
import { TOW } from '../src/sim/data/deck.ts';
import { BOT_HOMES, BULKHEADS, DOORS, LIFTS, SPOTS, STRIP, type SpotDef } from '../src/sim/data/layout.ts';
import { DECK_POLY, HANGAR_POLY, ISLAND_POLY, liftPoly, nearestEdge } from '../src/sim/systems/deck/grid.ts';
import { lanePoly } from '../src/sim/systems/deck/obstacles.ts';
import { q, type DroneTypeId, type LiftId } from '../src/sim/index.ts';
import { at, deck, on, putOnStrip } from './deck-kit.ts';

const TYPES = Object.keys(AIRFRAMES) as DroneTypeId[], SMALL = TYPES.filter((t) => !AIRFRAMES[t].big);
const LIFT_IDS = Object.keys(LIFTS) as LiftId[];
const fits = (sp: SpotDef): DroneTypeId[] => (sp.kind === 'heavy' || sp.kind === 'pad' ? TYPES : sp.kind === 'lift' ? [] : SMALL);
const poly = (sp: SpotDef, t: DroneTypeId, spread = false) => placePoly(spread ? AIRFRAMES[t].spread : AIRFRAMES[t].parked, sp.x, sp.y, sp.h);
const level = (l: 0 | 1): SpotDef[] => SPOTS.filter((s) => s.level === l);
const DECK_SPOTS = level(0).filter((s) => s.kind !== 'lift').map((s) => s.id), PARKS = level(0).filter((s) => s.kind === 'park').map((s) => s.id), BAYS = level(1).map((s) => s.id);
/** Widest ordinary airframe, so what passes here passes for all of them. */
const WIDEST: DroneTypeId = SMALL.reduce((a, b) => (polyRadius(AIRFRAMES[b].parked) > polyRadius(AIRFRAMES[a].parked) ? b : a));

/** Fill spots with the widest type that belongs there, and ask for one trip. */
function ask(from: string, to: string, full: string[], type: DroneTypeId = WIDEST) {
  const s = deck(...full.filter((x) => x !== from && x !== to).map((x) => at(x, x.startsWith('HV') || x === 'PAD' ? 'lifter' : WIDEST)), at(from, type));
  const p = q.previewMove(s, on(s, from).id, to);
  return { ...p, way: !p.why, names: p.blockers.map((b) => s.drones.find((d) => d.id === b.id)).map((d) => (d?.place.kind === 'spot' ? d.place.spot : '?')) };
}

describe('every spot fits what may stand on it', () => {
  test('parked airframes stay inside the outline, the walls and clear of the island', () => {
    for (const sp of SPOTS) for (const t of fits(sp)) {
      const edge = sp.level === 0 ? DECK_POLY : HANGAR_POLY;
      for (const v of poly(sp, t)) expect(pointInPoly(v.x, v.y, edge), `${t} on ${sp.id}`).toBe(true);
      if (sp.level === 0) expect(convexOverlap(poly(sp, t), ISLAND_POLY, 0.3), `${t} on ${sp.id} against the island`).toBe(false);
    }
  });
  test('the tow sweep fits at both ends of every trip', () => {
    for (const sp of SPOTS) for (const t of fits(sp)) {
      const need = polyRadius(AIRFRAMES[t].parked) + TOW.endClearance, room = nearestEdgeInside(sp);
      expect(room, `${t} needs ${need.toFixed(2)} at ${sp.id}`).toBeGreaterThanOrEqual(need);
      if (sp.level === 0) expect(distPointPoly(sp.x, sp.y, ISLAND_POLY)).toBeGreaterThanOrEqual(need);
      for (const l of LIFT_IDS) expect(distPointPoly(sp.x, sp.y, liftPoly(l)), `${t} at ${sp.id} beside ${l}`).toBeGreaterThanOrEqual(need);
    }
  });
  test('no two parked airframes touch, with any mix of types and every spot full', () => {
    for (const a of SPOTS) for (const b of SPOTS) if (a.id < b.id && a.level === b.level) for (const t of fits(a)) for (const u of fits(b)) expect(convexOverlap(poly(a, t), poly(b, u), 0.4), `${t} on ${a.id} and ${u} on ${b.id}`).toBe(false);
  });
  test('a parked neighbour never stops an airframe from turning on its own spot', () => {
    for (const a of SPOTS) for (const b of SPOTS) if (a.id !== b.id && a.level === b.level) for (const t of fits(a)) for (const u of fits(b)) {
      expect(distPointPoly(a.x, a.y, poly(b, u)), `${t} on ${a.id} beside ${u} on ${b.id}`).toBeGreaterThanOrEqual(polyRadius(AIRFRAMES[t].parked) + TOW.endClearance);
    }
  });
  test('hangar bays stand clear of the bulkheads, so each section works with its doors shut', () => {
    for (const sp of level(1)) if (sp.kind !== 'lift') for (const b of BULKHEADS) for (const t of fits(sp)) expect(Math.abs(sp.x - b.x), `${t} on ${sp.id}`).toBeGreaterThanOrEqual(polyRadius(AIRFRAMES[t].parked) + TOW.endClearance);
    for (const b of BULKHEADS) expect(DOORS.find((d) => d.id === b.door)?.x).toBe(b.x);
  });
  test('ladders and robot homes are not under parked airframes or lifts', () => {
    const spots = [...DOORS.filter((d) => d.ladder).flatMap((d) => ([0, 1] as const).filter((l) => [d.a, d.b].some((c) => c.startsWith(l === 0 ? 'FD' : 'HG'))).map((l) => ({ what: d.id, l, x: d.x, y: d.y }))), ...BOT_HOMES.map((h) => ({ what: 'robot home', l: h.level, x: h.x, y: h.y }))];
    for (const p of spots) {
      for (const sp of level(p.l)) for (const t of fits(sp)) expect(distPointPoly(p.x, p.y, poly(sp, t)), `${p.what} under ${t} on ${sp.id}`).toBeGreaterThan(0.6);
      for (const l of LIFT_IDS) expect(distPointPoly(p.x, p.y, liftPoly(l)), `${p.what} on ${l}`).toBeGreaterThan(0.6);
      expect(nearestEdge(p.x, p.y, p.l === 0 ? DECK_POLY : HANGAR_POLY)).toBe(0);
    }
    for (const h of BOT_HOMES) expect(compAt(h.level, h.x, h.y)).not.toBeNull();
  });
});
function nearestEdgeInside(sp: SpotDef): number {
  const p = sp.level === 0 ? DECK_POLY : HANGAR_POLY; let d = Infinity;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) d = Math.min(d, distPointPoly(sp.x, sp.y, [p[j]!, p[i]!]));
  return d;
}

describe('the trouble in the layout is the trouble we meant', () => {
  test('nothing parked on any spot fouls the strip', () => {
    const s = deck(...DECK_SPOTS.map((x) => at(x, x === 'PAD' ? 'lifter' : WIDEST))); expect(q.stripFoul(s)).toEqual([]);
  });
  test('A1 to A3 reach lift 2 clear of the strip only while the row ahead is empty', () => {
    for (const a of ['A1', 'A2', 'A3']) { expect(ask(a, 'H10', []).foulsStrip, `${a} alone`).toBe(false); expect(ask(a, 'H10', ['A1', 'A2', 'A3', 'A4', 'A5']).foulsStrip, `${a} behind a full row`).toBe(true); }
  });
  test('A4 stays clear of the strip on the way to lift 2 either way', () => { expect(ask('A4', 'H10', []).foulsStrip).toBe(false); expect(ask('A4', 'H10', PARKS).foulsStrip).toBe(false); });
  test('from the aft park to the catapults the strip is always in the way, because lift 2 is solid', () => { for (const c of ['C1', 'C2']) { const p = ask('A5', c, []); expect(p.way).toBe(true); expect(p.foulsStrip).toBe(true); } });
  test('J1 and J2 push traffic from lift 2 to the bow over the strip, but do not stop it', () => {
    const free = ask('H4', 'C2', []), jam = ask('H4', 'C2', ['J1', 'J2']); expect(free.foulsStrip).toBe(false); expect(jam.way).toBe(true);
    const via = (full: string[]) => { const s = deck(...full.map((x) => at(x, WIDEST)), at('H4', WIDEST)); return q.previewMove(s, on(s, 'H4').id, 'C2', 'L2'); };
    expect(via([]).foulsStrip).toBe(false); expect(via(['J1', 'J2']).why).toBeNull(); expect(via(['J1', 'J2']).foulsStrip).toBe(true);
  });
  test('S1 is reached from lift 1 without touching catapult 2, S2 and S3 only across it once S1 is full', () => {
    const lane = lanePoly('C2', 9), r = polyRadius(AIRFRAMES[WIDEST].parked);
    const crosses = (p: ReturnType<typeof ask>): boolean => p.legs[1]!.path.some((v) => distPointPoly(v.x, v.y, lane) < r - 1.5);
    const s1 = ask('H9', 'S1', []); expect(s1.via).toBe('L1'); expect(crosses(s1)).toBe(false);
    for (const x of ['S2', 'S3']) { const p = ask('H9', x, ['S1']); expect(p.way).toBe(true); expect(crosses(p), x).toBe(true); }
  });
  test('S1 taken and catapult 2 loaded cuts lift 1 off', () => { const p = ask('H9', 'C1', ['S1', 'C2']); expect(p.via).toBe('L2'); const s = deck(at('S1', WIDEST), at('C2', WIDEST), at('H9', WIDEST)); expect(q.previewMove(s, on(s, 'H9').id, 'C1', 'L1').why?.code).toBe('blocked'); });
  test('both catapults loaded cuts lift 1 off from lift 2', () => { const p = ask('S1', 'J1', ['C1', 'C2']); expect(p.way).toBe(false); expect(p.names.length).toBeGreaterThan(0); expect(['C1', 'C2']).toContain(p.names[0]); });
  test('P spots are reached from aft only across the strip end or catapult 1', () => {
    const lane = lanePoly('C1', 9), r = polyRadius(AIRFRAMES[WIDEST].parked);
    for (const p of ['P1', 'P2']) { const x = ask('J1', p, []); expect(x.way).toBe(true); expect(x.foulsStrip || x.legs[0]!.path.some((v) => distPointPoly(v.x, v.y, lane) < r), p).toBe(true); }
  });
  test('a lifter goes from lift 2 to the pad on an empty deck and past full parks, then over the strip', () => {
    expect(ask('HV1', 'PAD', [], 'lifter').way).toBe(true); const full = ask('HV1', 'PAD', PARKS, 'lifter'); expect(full.way).toBe(true); expect(full.foulsStrip).toBe(true); expect(full.via).toBe('L2');
  });
  test('a lifter is stopped by both catapults, by J2 with C1, and by P1 with C2', () => {
    for (const pair of [['C1', 'C2'], ['J2', 'C1'], ['P1', 'C2']]) { const p = ask('HV1', 'PAD', pair, 'lifter'); expect(p.way, pair.join()).toBe(false); expect(p.names.length).toBeGreaterThan(0); for (const n of p.names) expect(pair).toContain(n); }
  });
  test('a scout launching from catapult 1 needs P1 and P2 empty but clears catapult 2, from catapult 2 it needs S3 empty', () => {
    const hit = (c: 'C1' | 'C2') => DECK_SPOTS.filter((x) => x !== c && x !== 'PAD' && convexOverlap(poly(spotDef(x), WIDEST), lanePoly(c, AIRFRAMES.scout.span)));
    expect(hit('C1')).toEqual(['P1', 'P2']); expect(hit('C2')).toEqual(['S3']);
    expect(convexOverlap(lanePoly('C1', AIRFRAMES.scout.span), ISLAND_POLY)).toBe(false);
  });
  test('a bolter flies over P1 and P2', () => {
    const dx = STRIP.to.x - STRIP.from.x, dy = STRIP.to.y - STRIP.from.y, y = (x: number) => STRIP.from.y + (dy * (x - STRIP.from.x)) / dx;
    for (const p of ['P1', 'P2']) expect(Math.abs(y(spotDef(p).x) - spotDef(p).y)).toBeLessThan(STRIP.width / 2 + 4);
  });
});

describe('everything can be reached', () => {
  test('all pairs of deck spots are joined on an empty deck, platforms solid', () => {
    for (const a of DECK_SPOTS) for (const b of DECK_SPOTS) if (a !== b) expect(ask(a, b, []).way, `${a} to ${b}`).toBe(true);
  });
  test('every bay is reached from both lifts with all other bays full', () => {
    for (const b of BAYS) if (!b.startsWith('L') && !b.startsWith('HV')) for (const l of LIFT_IDS) {
      const s = deck(...BAYS.filter((x) => !x.startsWith('L') && x !== b).map((x) => at(x, x.startsWith('HV') ? 'lifter' : WIDEST)), at('S1', WIDEST));
      expect(q.previewMove(s, on(s, 'S1').id, b, l).why, `${b} by ${l}`).toBeNull();
    }
  });
  test('both heavy bays are reached with everything else full', () => { for (const [a, b] of [['HV1', 'HV2'], ['HV2', 'HV1']] as const) expect(ask('PAD', a, [...BAYS.filter((x) => !x.startsWith('L') && x !== b), b], 'lifter').way, a).toBe(true); });
  test('with every other spot full, a drone stopped on the strip still gets to lift 2', () => {
    const s = deck(...DECK_SPOTS.map((x) => at(x, x === 'PAD' ? 'lifter' : WIDEST)), at('H1', 'scout'));
    const d = on(s, 'H1'); putOnStrip(s, d.id); const p = q.previewMove(s, d.id, 'H1', 'L2');
    expect(p.why).toBeNull(); expect(p.via).toBe('L2'); expect(p.legs[0]!.length).toBeLessThan(45);
  });
});
