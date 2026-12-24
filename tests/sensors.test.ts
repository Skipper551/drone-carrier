import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { applyOrder, hashState, step, type ActorKind, type Order, type SimState } from '../src/sim/index.ts';
import { hypot } from '../src/sim/core/math.ts';
import { ACTORS } from '../src/sim/data/actors.ts';
import { TRACK } from '../src/sim/data/sensors.ts';
import { addEcho, radarRange, radarRangeAt, sightRange } from '../src/sim/systems/sensors/api.ts';
import { lookAt, makeScan } from '../src/sim/systems/sensors/look.ts';
import { air, only, order, put, run, said, sea, track, type Sea } from './sky-kit.ts';

/** Furthest distance at which something is found, averaged over the luck of 40 targets. */
function reach(w: Sea, kind: ActorKind, z = ACTORS[kind].z): number {
  const s = sea(w), k = makeScan(s), d = ACTORS[kind]; let sum = 0;
  for (let id = 1000; id < 1040; id++) { let far = 0; for (let r = 200; r < 34000; r += 100) if (lookAt(s, k, { id, x: s.ship.x, y: s.ship.y + r, z, domain: d.domain, radar: d.radar, visual: d.visual, lit: d.lit, noise: 0 }, false)) far = r; sum += far; }
  return sum / 40;
}
const about = (x: number, want: number, share = 0.06): void => { expect(x, `${x} against ${want}`).toBeGreaterThan(want * (1 - share)); expect(x, `${x} against ${want}`).toBeLessThan(want * (1 + share)); };

describe('how far we see', () => {
  test('radar finds a freighter at 8, 14, 20 and 26 km with 1 to 4 notches', () => { [8, 14, 20, 26].forEach((km, i) => about(reach({ sensors: i + 1 }, 'freighter'), km * 1000)); });
  test('small things are found later: a raider at 6 km, a loitering munition at 7', () => { about(reach({ sea: 0 }, 'raider'), 14000 * 0.45); about(reach({ sea: 0 }, 'loiter'), 7000); });
  test('no power or a silent radar leaves only eyes: 7 km for a freighter, 3.6 for a raider', () => {
    const s = sea({ sensors: 0 }); expect(radarRange(s)).toBe(0); about(reach({ sensors: 0 }, 'freighter'), 7200); about(reach({ sensors: 0 }, 'raider'), 3600);
    const q = sea(); expect(order(q, { type: 'radar', mode: 'silent' })).toBe('ok'); expect(radarRange(q)).toBe(0); const a = put(q, 'freighter', 'neutral', 0, 9000), b = put(q, 'freighter', 'neutral', 0, 5000); run(q, 5); expect(track(q, a)).toBeNull(); expect(track(q, b)).not.toBeNull();
  });
  test('masts see 4 to 6 km depending on rain and hour, and little in fog', () => {
    expect(sightRange(sea())).toBe(6000); for (const w of [{ rain: 1 }, { hour: 1 }]) { const r = sightRange(sea(w), true); expect(r).toBeGreaterThan(4000); expect(r).toBeLessThan(6000); } expect(sightRange(sea({ fog: 1 }))).toBeLessThan(2000);
  });
  test('rain costs radar 30 percent, waves hide small boats and hardly a freighter', () => {
    about(reach({ rain: 1 }, 'freighter'), 14000 * 0.7); const flat = reach({ sea: 0 }, 'raider'), rough = reach({ sea: 5 }, 'raider'); expect(rough / flat).toBeLessThan(0.85); expect(reach({ sea: 5 }, 'freighter') / reach({ sea: 0 }, 'freighter')).toBeGreaterThan(0.98);
    expect(reach({ sea: 4 }, 'loiter', 20)).toBeLessThan(reach({ sea: 4 }, 'loiter', 200) * 0.85);
  });
  test('a wrecked sensor room sees nothing, a damaged one less', () => { const s = sea(), c = s.comps.find((x) => x.id === 'SEN')!, full = radarRangeAt(s, 2); c.health = 0.5; expect(radarRangeAt(s, 2)).toBeLessThan(full * 0.75); c.health = 0.05; expect(radarRangeAt(s, 2)).toBe(0); });
});

describe('drones as eyes', () => {
  test('a scout sees what the ship cannot, and nothing arrives once its link is gone', () => {
    const s = sea({ group: [air('scout', 0, 8000)], kn: 0 }), a = put(s, 'raider', 'hostile', 0, 9800, { orders: { kind: 'hold' } }); run(s, 6); const c = track(s, a)!; expect(c).not.toBeNull(); expect(c.by).toEqual({ kind: 'drone', id: only(s).id });
    const d = only(s); for (const p of [d.pose, a.pose]) { p.y += 12000; p.py += 12000; } a.orders.y += 12000; const seen = c.seenAt; run(s, 1); expect(d.link).toBe('lost'); run(s, 10); expect(track(s, a)?.seenAt ?? seen).toBeLessThanOrEqual(seen + 1.1);
  });
  test('radar alone never makes sure, going there does', () => {
    const s = sea({ group: [air('scout', 0, 2000)] }), a = put(s, 'trawler', 'neutral', 0, 8000, { silent: true }); run(s, 90); const c = track(s, a)!; expect(c.confidence).toBeLessThan(TRACK.sure); expect(c.confidence).toBeGreaterThan(TRACK.guess);
    expect(order(s, { type: 'mission', drone: only(s).id, mission: { kind: 'intercept', contact: c.id } })).toBe('ok'); run(s, 80); const now = track(s, a)!; expect(now.confidence).toBeGreaterThan(0.9); expect(now.looks).toBe('trawler'); expect(now.guess).toBe('neutral'); expect(said(s, /S-01/)).toBe(true); expect(now.how).toBe('camera');
  });
  test('an honest ship answers the radio, a silent one does not', () => {
    const s = sea(), a = put(s, 'freighter', 'neutral', 3000, 9000, { name: 'Tern' }), b = put(s, 'freighter', 'neutral', -3000, 9000, { silent: true }); run(s, 60); expect(track(s, a)!.confidence).toBeGreaterThan(0.9); expect(track(s, b)!.confidence).toBeLessThan(TRACK.sure); expect(said(s, /answers our call: freighter, the Tern/)).toBe(true);
  });
});

test('a burnt operations room works out slower what a contact is', () => {
  const after = (health: number): number => { const s = sea({ kn: 0 }), a = put(s, 'trawler', 'neutral', 0, 8000, { silent: true }); s.comps.find((c) => c.id === 'OPS')!.health = health; for (let i = 0; i < 120; i++) step(s); return track(s, a)!.confidence; };
  expect(after(0.2)).toBeLessThan(after(1) - 0.05);
});

describe('where and what', () => {
  test('the drawn circle nearly always holds the truth', () => {
    let inside = 0, all = 0;
    for (let seed = 1; seed <= 12; seed++) { const s = sea({ seed }), a = put(s, 'bomber', 'hostile', -9000, 7000, { heading: 1.2, speed: 120, orders: { kind: 'course' } }); for (let i = 0; i < 600; i++) { step(s); const c = track(s, a); if (c && s.time - c.firstSeen > 5) { all++; if (hypot(c.x - a.pose.x, c.y - a.pose.y) <= c.err) inside++; } } }
    expect(all).toBeGreaterThan(3000); expect(inside / all).toBeGreaterThan(0.95);
  });
  test('it grows when nobody looks, and the track is dropped in the end', () => {
    const s = sea(), a = put(s, 'trawler', 'neutral', 0, 7000, { heading: 0, speed: 4, orders: { kind: 'course' }, silent: true }); run(s, 30); const c = track(s, a)!, err = c.err; order(s, { type: 'radar', mode: 'silent' }); run(s, 60); expect(c.err).toBeGreaterThan(err + 150); expect(hypot(c.x - a.pose.x, c.y - a.pose.y)).toBeLessThan(c.err);
    run(s, TRACK.drop.surface); expect(track(s, a)).toBeNull(); expect(Object.keys(s.contactTruth).length).toBe(s.contacts.length);
  });
  test('first guesses are wrong about as often as designed, more often in rain, and never stay wrong up close', () => {
    const rate = (kind: ActorKind, rain: number): number => { let wrong = 0, n = 0; for (let k = 0; k < 14; k++) { const s = sea({ seed: 50 + k, rain, sensors: 4 }), xs = Array.from({ length: 25 }, (_, i) => put(s, kind, 'neutral', -3000 + i * 250, 7600 + (i % 5) * 200, { silent: true })); for (let i = 0; i < 250; i++) step(s); for (const a of xs) { const c = track(s, a); if (c?.looks) { n++; if (c.looks !== kind) wrong++; } } } expect(n).toBeGreaterThan(300); return wrong / n; };
    const dry = rate('trawler', 0), wet = rate('trawler', 1); expect(Math.abs(dry - 0.3)).toBeLessThan(0.07); expect(wet).toBeGreaterThan(dry + 0.04);
    for (let seed = 1; seed < 15; seed++) { const s = sea({ seed, kn: 0 }), a = put(s, 'trawler', 'neutral', 0, 900, { silent: true }); run(s, 25); expect(track(s, a)!.looks).toBe('trawler'); }
  });
  test('something fast that comes straight at us counts as hostile', () => { const s = sea(), a = put(s, 'surveyDrone', 'neutral', 0, 7000, { heading: Math.PI, speed: 40, orders: { kind: 'collide', target: 0 } }); run(s, 110, () => track(s, a)?.guess === 'hostile'); expect(track(s, a)?.guess).toBe('hostile'); });
});

describe('things that are not there', () => {
  const echoes = (s: SimState): number => Object.values(s.contactTruth).filter((t) => t.kind === 'none').length, most = (s: SimState, sec: number): number => { let m = 0; run(s, sec, () => { m = Math.max(m, echoes(s)); return false; }); return m; };
  test('none in a calm clear sky, some in a storm', () => { for (const seed of [1, 2, 3]) expect(most(sea({ seed }), 200)).toBe(0); let n = 0; for (const seed of [1, 2, 3, 4]) n += most(sea({ seed, rain: 0.9, sea: 5 }), 200); expect(n).toBeGreaterThan(3); });
  test('jamming makes them and spoils the plot', () => {
    const quiet = sea({ sensors: 3 }), loud = sea({ sensors: 3 }); for (const s of [quiet, loud]) put(s, 'corvette', 'hostile', 0, 13000, { orders: { kind: 'hold' } }); put(loud, 'jamDrone', 'hostile', 0, 12000, { orders: { kind: 'circle' } });
    expect(most(quiet, 60)).toBe(0); expect(most(loud, 60)).toBeGreaterThan(0); const e = (s: SimState): number => track(s, s.actors[0]!)?.err ?? 1e9; expect(e(loud)).toBeGreaterThan(e(quiet) * 1.5);
  });
  test('eyes on the place show that it is empty', () => { const s = sea({ group: [air('scout', 0, 5000)], kn: 0 }), c = addEcho(s, { x: 0, y: 5500, seconds: 300 })!; run(s, 20); expect(s.contacts.some((x) => x.id === c.id)).toBe(false); expect(said(s, /S-01: nothing at T10, only sea clutter/)).toBe(true); });
});

describe('orders', () => {
  test("the player's mark wins until we are certain", () => {
    const s = sea({ kn: 0 }), a = put(s, 'trawler', 'neutral', 0, 7000, { silent: true }); run(s, 20); const c = track(s, a)!; expect(order(s, { type: 'identify', contact: c.id, as: 'hostile' })).toBe('ok'); run(s, 5); expect(c.playerId).toBe('hostile');
    a.pose.y = 1500; a.pose.py = 1500; a.orders.y = 1500; run(s, 40); const now = track(s, a)!; expect(now.playerId).toBeNull(); expect(now.guess).toBe('neutral'); expect(said(s, /we are certain\. Your mark is taken off/)).toBe(true); expect(order(s, { type: 'identify', contact: now.id, as: 'hostile' })).toBe('certain');
  });
  test('refusals change nothing', () => { const s = sea({ sensors: 1 }); run(s, 1); for (const o of [{ type: 'identify', contact: 999, as: 'hostile' }, { type: 'jam', on: true }, { type: 'radar', mode: 'loud' }] as unknown as Order[]) { const h = hashState(s), r = applyOrder(s, o, { by: 'player' }); expect(r.ok).toBe(false); expect(hashState(s)).toBe(h); } });
});

const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : []; });
test('the table, the panels and the rules read the picture, never the truth', () => {
  const files = ['src/view/table', 'src/view/ui', 'src/sim/systems/rules'].flatMap(walk), bad = files.filter((f) => /contactTruth|\.actors\b|\.enemy\b|truthOf|bestTrackFor/.test(readFileSync(f, 'utf8'))); expect(files.length).toBeGreaterThan(8); expect(bad).toEqual([]);
});
