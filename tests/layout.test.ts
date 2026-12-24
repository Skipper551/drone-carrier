import { describe, expect, test } from 'vitest';
import { convexOverlap, distPointPoly, distPointSeg, placePoly, pointInPoly, polyRadius } from '../src/sim/core/geom.ts';
import { compAt, spotDef } from '../src/sim/core/state.ts';
import { AIRFRAMES } from '../src/sim/data/airframes.ts';
import { TOW } from '../src/sim/data/deck.ts';
import { ROOM } from '../src/view/bridge/plan.ts';
import { AIR } from '../src/sim/data/flight.ts';
import { BOT_HOMES, BULKHEADS, CATS, COMPS, DECK, DECK_POSTS, DOORS, HANGAR, HULL_LINES, ISLAND, LIFTS, MOUNTS, SPOTS, STRIP, type SpotDef } from '../src/sim/data/layout.ts';
import { STRIP_LENGTH } from '../src/sim/systems/ship/api.ts';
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

describe('waiting deck teams', () => {
  test('stand clear of the strip, the catapults, the lifts and every parking spot, in their own part of the deck', () => {
    for (const [comp, posts] of Object.entries(DECK_POSTS)) for (const p of posts) {
      const name = `${comp} at ${p.x}, ${p.y}`, box = COMPS.find((c) => c.id === comp)!; expect(p.x > box.x0 && p.x < box.x1, name).toBe(true);
      expect(pointInPoly(p.x, p.y, DECK_POLY), name).toBe(true); expect(Math.min(...DECK_POLY.map((v, i) => { const w = DECK_POLY[(i + 1) % DECK_POLY.length]!; return distPointSeg(p.x, p.y, v.x, v.y, w.x, w.y); })), name).toBeGreaterThan(2); expect(distPointPoly(p.x, p.y, ISLAND_POLY), name).toBeGreaterThan(2);
      expect(distPointSeg(p.x, p.y, STRIP.from.x, STRIP.from.y, STRIP.to.x, STRIP.to.y) - STRIP.width / 2, name).toBeGreaterThan(2);
      for (const c of Object.values(CATS)) expect(distPointSeg(p.x, p.y, c.from.x, c.from.y, c.to.x, c.to.y) - c.width / 2, name).toBeGreaterThan(2);
      for (const id of ['L1', 'L2'] as const) expect(distPointPoly(p.x, p.y, liftPoly(id)), name).toBeGreaterThan(2);
      for (const sp of SPOTS) if (sp.level === 0) expect(Math.hypot(p.x - sp.x, p.y - sp.y), `${name}, ${sp.id}`).toBeGreaterThan(6.5);
    }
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

describe('the ship is 220 metres long, and everything aboard knows it', () => {
  test('length, beam and proportions', () => {
    const xs = DECK.outline.map((p) => p[0]), ys = DECK.outline.map((p) => p[1]);
    expect(Math.max(...xs) - Math.min(...xs)).toBe(220); expect(Math.max(...ys) - Math.min(...ys)).toBe(54); expect([DECK.x0, DECK.x1, DECK.y0, DECK.y1]).toEqual([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]);
    for (const l of [1, 2] as const) for (const [x, y] of HULL_LINES[l]) { expect(x).toBeGreaterThanOrEqual(DECK.x0); expect(x).toBeLessThanOrEqual(DECK.x1); expect(Math.abs(y)).toBeLessThanOrEqual(DECK.y1); }
  });
  test('the length went into strip, catapults, hangar and spacing', () => {
    expect(STRIP_LENGTH).toBeGreaterThan(140); for (const c of ['C1', 'C2'] as const) expect(CATS[c].to.x - CATS[c].from.x).toBeGreaterThanOrEqual(65);
    expect(HANGAR.x1 - HANGAR.x0).toBeGreaterThanOrEqual(150); for (const [a, b] of [['A1', 'A2'], ['A4', 'A5'], ['S1', 'S2'], ['P1', 'P2'], ['H1', 'H2'], ['H5', 'H6']]) expect(spotDef(b!).x - spotDef(a!).x, `${a} to ${b}`).toBeGreaterThanOrEqual(14);
  });
  test('compartments on each level fill the hull without gaps or overlaps fore and aft', () => {
    const deckRow = COMPS.filter((c) => c.level === 0).sort((a, b) => a.x0 - b.x0); expect(deckRow[0]!.x0).toBe(DECK.x0); expect(deckRow[deckRow.length - 1]!.x1).toBe(DECK.x1); for (let i = 1; i < deckRow.length; i++) expect(deckRow[i]!.x0).toBe(deckRow[i - 1]!.x1);
    const hangar = COMPS.filter((c) => c.system === 'hangar').sort((a, b) => a.x0 - b.x0); expect([hangar[0]!.x0, hangar[2]!.x1]).toEqual([HANGAR.x0, HANGAR.x1]); expect(BULKHEADS.map((b) => b.x)).toEqual([hangar[0]!.x1, hangar[1]!.x1]);
    for (const a of COMPS) for (const b of COMPS) if (a.id < b.id && a.level === b.level) expect(Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.01 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.01, `${a.id} over ${b.id}`).toBe(false);
  });
  test('every door is on the wall between the two rooms it joins', () => {
    const room = (id: string) => COMPS.find((c) => c.id === id)!, touches = (c: (typeof COMPS)[number], x: number, y: number) => x >= c.x0 - 0.01 && x <= c.x1 + 0.01 && y >= c.y0 - 0.01 && y <= c.y1 + 0.01;
    for (const d of DOORS) for (const id of [d.a, d.b]) expect(touches(room(id), d.x, d.y), `${d.id} at ${id}`).toBe(true);
  });
  test('mounts and lift spots sit where the ship has them', () => {
    for (const m of MOUNTS) { expect(m.x, m.id).toBeGreaterThanOrEqual(DECK.x0); expect(m.x, m.id).toBeLessThanOrEqual(DECK.x1); }
    for (const l of LIFT_IDS) expect([spotDef(l).x, spotDef(l).y]).toEqual([LIFTS[l].x, LIFTS[l].y]);
  });
  test('the bridge room stands in the middle of the island', () => { expect(ROOM.at.x).toBe((ISLAND.x0 + ISLAND.x1) / 2); expect(ROOM.at.z).toBeGreaterThan(ISLAND.y0); expect(ROOM.at.z).toBeLessThan(ISLAND.y1); });
  test('flight numbers follow the paint: third wire on touchdown, pad under the lifter, a wreck short of the end', () => {
    expect(AIR.wires).toHaveLength(4); expect(AIR.wires[2]).toBe(STRIP.touchdown); expect(AIR.wires[0]!).toBeGreaterThan(AIR.touchBefore); expect([AIR.pad.x, AIR.pad.y]).toEqual([spotDef('PAD').x, spotDef('PAD').y]);
    expect(AIR.wreckStop).toBeGreaterThan(AIR.wires[3]!); expect(AIR.wreckStop).toBeLessThan(STRIP.stop); expect(STRIP.stop + AIR.rollout.recoil).toBeLessThan(STRIP_LENGTH);
  });
});
