import { describe, expect, test } from 'vitest';
import { applyOrder, compDef, createState, q, SCENARIOS, step, type Order, type SimState } from '../src/sim/index.ts';
import { DIRECTOR } from '../src/sim/data/director.ts';
import { strikeShip } from '../src/sim/systems/damage/api.ts';
import { checkInvariants } from '../src/sim/invariants.ts';
import { finish } from '../src/sim/systems/director/index.ts';
import { hitAndWait, type Watched } from './warning-kit.ts';
import { wounded } from './wounded-kit.ts';

// Numbers the table promises have to come true. Each of these runs many watches with nobody at the table.
const fresh = (seed = 1): SimState => { const s = createState(SCENARIOS['sandbox']!, seed); for (let i = 0; i < 20; i++) step(s); return s; };
const give = (s: SimState, o: Order): void => { const r = applyOrder(s, o, { by: 'player' }); if (!r.ok) throw new Error(r.reason.text); };
const hit = (s: SimState, id: string, energy = 1): void => { const d = compDef(id); strikeShip(s, { x: (d.x0 + d.x1) / 2, y: (d.y0 + d.y1) / 2, level: d.level, energy, kind: 'missile', because: null }); };
const run = (s: SimState, seconds: number, each?: (s: SimState) => void): void => { for (let i = 0; i < seconds * 10; i++) { step(s); each?.(s); } };
const room = (s: SimState, id: string) => s.comps.find((c) => c.id === id)!;
const sum = (all: Watched[]) => { const w = all.flatMap((x) => x.warnings), blew = all.filter((x) => x.blewAt !== null); return { warned: w.length, true: w.filter((x) => x.true).length, blew: blew.length, late: blew.filter((x) => (x.lead ?? 0) < 60).length, off: w.filter((x) => x.true).map((x) => Math.abs(x.off)) }; };
const many = (seeds: number[], rooms: string[], crew: boolean): Watched[] => seeds.flatMap((n) => rooms.map((r) => hitAndWait(n, r, crew)));

describe('the magazine warning', () => {
  test('one hit, and the crew deals with it by itself: no explosion and no alarm', () => { const r = sum(many([1, 2, 3, 4, 5], ['CHG', 'ENS', 'LIF', 'ENP'], true)); expect(r.blew).toBe(0); expect(r.warned).toBe(0); }, 60_000);
  test('nobody fights it: every explosion is announced a minute ahead or more, and every warning comes true', () => { const r = sum(many([1, 2, 3, 4, 5, 6], ['CHG', 'ENS', 'LIF'], false)); expect(r.blew).toBeGreaterThan(10); expect(r.late).toBe(0); expect(r.true).toBe(r.warned); expect(Math.max(...r.off)).toBeLessThan(40); }, 60_000);
  test('several hits on a crew that is losing: four warnings in five come true at least', () => { const r = sum(many([1, 42, 101, 102, 107], ['MGA+HG2', 'MGF+QTR+HG3'], true)); expect(r.blew).toBeGreaterThanOrEqual(3); expect(r.true / r.warned).toBeGreaterThanOrEqual(0.8); expect(r.late).toBeLessThanOrEqual(1); }, 60_000);
  test('until it is likely there is only the quiet figure', () => { const s = fresh(); hit(s, 'CHG'); run(s, 5); expect(q.magazineWarning(s, 'magAft')?.seconds ?? null).toBeNull(); const u = q.unfought(s)!; expect(u.id).toBe('magAft'); expect(u.seconds).toBeGreaterThan(200); expect(s.reports.some((r) => /magazine/.test(r.text) && r.level === 'bad')).toBe(false); });
});

describe('the wounded', () => {
  test('nobody comes: what is shown is when they die, and ten seconds later it is ten seconds less', () => {
    const all = [2, 3, 4].flatMap((n) => wounded(n, ['QTR', 'WKS'], false)), dead = all.filter((x) => x.diedAt !== null); expect(dead.length).toBeGreaterThan(8); let looked = 0;
    for (const x of dead) for (const [i, y] of x.said.entries()) { looked++; const first = i < 3; expect(Math.abs(y.at + y.lives - x.diedAt!), `${x.name} at ${y.at}`).toBeLessThanOrEqual(first ? 15 : 5); const z = x.said[i + 10]; if (z && !first) expect(Math.abs(y.lives - z.lives - (z.at - y.at))).toBeLessThanOrEqual(5); }
    // Their team needs a moment to decide whether to bring them out, so the first three seconds may be off a little more.
    expect(looked).toBeGreaterThan(200);
  }, 60_000);
  test('says why it is short', () => { const all = [2, 3, 4].flatMap((n) => wounded(n, ['QTR', 'WKS'], false, 90)); expect(all.some((x) => x.said.some((y) => y.why === 'lying in the fire'))).toBe(true); });
  test('medics on the way: in time means they live, too late means they do not', () => {
    const all = [1, 2, 4, 5].flatMap((n) => [...wounded(n, ['CHG', 'ENS'], true), ...wounded(n, ['HG3', 'HG3'], true)]); let ok = 0, no = 0;
    for (const x of all) { const c = x.said.find((y) => y.carer); if (!c) continue; if (c.inTime === (x.diedAt === null)) ok++; else no++; } expect(ok).toBeGreaterThan(15); expect(no / (ok + no)).toBeLessThan(0.1);
  }, 60_000);
  test('a team brings its own out of the fire, then goes on with the job', () => {
    const s = fresh(); give(s, { type: 'crewAuto', on: false }); hit(s, 'CHG'); const t = s.teams.find((x) => x.callsign === 'Repair 2')!; give(s, { type: 'team', team: t.id, task: { kind: 'firefight', comp: 'CHG' } }); run(s, 40); expect(t.comp).toBe('CHG');
    const m = t.members.find((x) => x.state === 'fit')!; m.state = 'hurt'; m.left = 200; m.care = 'team'; m.hurtAt = s.time; run(s, 3); expect(t.pulling).toBe(true); expect(q.teamNow(s, t).why).not.toMatch(/Nobody/); let out = '';
    run(s, 60, () => { expect(checkInvariants(s)).toEqual([]); if (!out && m.at) { out = m.at; expect(m.left!).toBeGreaterThan(120); } }); expect(out).not.toBe(''); expect(out).not.toBe('CHG'); expect(t.task).toEqual({ kind: 'firefight', comp: 'CHG' }); expect(t.comp).toBe('CHG'); expect(t.pulling).toBe(false);
  });
  test('a team with nobody on their feet is not at work', () => { const s = fresh(); hit(s, 'CHG'); const t = s.teams.find((x) => x.callsign === 'Repair 2')!; give(s, { type: 'team', team: t.id, task: { kind: 'firefight', comp: 'CHG' } }); for (const m of t.members) { m.state = 'hurt'; m.left = 300; m.hurtAt = s.time; } run(s, 2); expect(t.task.kind).toBe('standby'); expect(q.troubles(s).some((x) => x.working.includes(t.id) || x.coming.includes(t.id))).toBe(false); });
});

describe('a second team is a decision', () => {
  test('the call comes at once, with who could come, when it would be out and what stops meanwhile', () => {
    const s = fresh(); hit(s, 'CHG'); run(s, 12); const call = s.reports.find((r) => /cannot beat this/.test(r.text)); expect(call?.text).toMatch(/could be there in .+ and have it out in about .+, but (loading|airframe|the |nobody|nothing)/); const x = q.secondTeam(s, 'CHG')!; expect(x.helpers.length).toBeGreaterThan(0); expect(x.helpers.every((h) => h.cost.length > 5)).toBe(true);
    // And it is true: with the first one sent it is out when they said, and the room is better off than without.
    const h = x.helpers[0]!, at = s.time; give(s, h.order); let out = 0; run(s, 300, () => { if (!out && room(s, 'CHG').fire === 0) out = s.time - at; }); expect(out).toBeGreaterThan(0); expect(Math.abs(out - h.out!)).toBeLessThan(45);
    const alone = fresh(); hit(alone, 'CHG'); run(alone, 312); expect(room(alone, 'CHG').worst).toBeLessThan(room(s, 'CHG').worst - 0.15);
  });
  test('no call for a fire one team beats', () => { const s = fresh(); hit(s, 'LIF', 0.5); run(s, 200); expect(s.reports.some((r) => /cannot beat|Still losing/.test(r.text))).toBe(false); });
});

describe('the fleet remembers', () => {
  test('dead crew and lost rooms cost confidence that no success wins back, and the end says so', () => {
    const s = fresh(); for (const m of s.teams[0]!.members.slice(0, 3)) { m.state = 'dead'; m.left = null; m.care = 'team'; } s.stats['crewLost'] = 3; const c = room(s, 'WKS'); c.worst = c.health = 0; run(s, 2); const cost = DIRECTOR.confidence.crewDeath * 3 + DIRECTOR.confidence.roomLost; expect(s.confidence).toBeLessThanOrEqual(100 + cost);
    s.confidence = 100; run(s, 1); expect(s.confidence).toBeLessThan(100 + DIRECTOR.scar * cost + 0.5); finish(s, true, 'The watch is over'); expect(s.outcome?.why.join(' ')).toMatch(/3 of the crew were killed, workshop lost \(-19\)/);
  });
});

describe('shut and sealed', () => {
  test('say different things, and both are true', () => {
    const s = fresh(); give(s, { type: 'crewAuto', on: false }); hit(s, 'CHG'); run(s, 5); const doors = s.doors.filter((d) => d.id.split('-').includes('CHG')).map((d) => d.id); expect(doors.length).toBeGreaterThan(1);
    for (const id of doors) { const a = q.doorMeans(s, id, 'shut'), b = q.doorMeans(s, id, 'sealed'); expect(a).not.toBe(b); expect(a).toMatch(/Teams still get through, and the fire keeps its air/); expect(b).toMatch(/Nobody gets through/); }
    for (const id of doors.slice(1)) give(s, { type: 'door', door: id, state: 'sealed' }); const m = /chokes in about (?:(\d+):(\d\d)|(\d+) (minute|second)s?)/.exec(q.doorMeans(s, doors[0]!, 'sealed'))!; expect(m).not.toBeNull(); const said = m[1] ? Number(m[1]) * 60 + Number(m[2]) : Number(m[3]) * (m[4] === 'minute' ? 60 : 1);
    give(s, { type: 'door', door: doors[0]!, state: 'sealed' }); const at = s.time; let out = 0; run(s, 400, () => { if (!out && room(s, 'CHG').fire === 0) out = s.time - at; }); expect(Math.abs(out - said)).toBeLessThan(30);
  });
});
