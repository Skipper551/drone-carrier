import { describe, expect, test } from 'vitest';
import { applyOrder, checkInvariants, compDef, createState, q, SCENARIOS, step, type CompState, type Order, type SimState, type Team } from '../src/sim/index.ts';
import { DOORS } from '../src/sim/data/layout.ts';
import { kill } from '../src/sim/systems/crew/people.ts';
import { strikeShip } from '../src/sim/systems/damage/api.ts';
import { workRate } from '../src/sim/systems/deck/work.ts';

const DEG = Math.PI / 180;
const fresh = (auto = false): SimState => { const s = createState(SCENARIOS['sandbox']!, 1); if (!auto) give(s, { type: 'crewAuto', on: false }); return s; };
const room = (s: SimState, id: string): CompState => s.comps.find((c) => c.id === id)!;
const team = (s: SimState, callsign: string): Team => s.teams.find((t) => t.callsign === callsign)!;
const give = (s: SimState, o: Order): void => { const r = applyOrder(s, o, { by: 'player' }); if (!r.ok) throw new Error(r.reason.text); };
/** The refusal, after checking that a refused order changed nothing. */
const refused = (s: SimState, o: Order) => { const was = JSON.stringify(s), r = applyOrder(s, o, { by: 'player' }); if (r.ok) throw new Error('should be refused'); expect(JSON.stringify({ ...s, orders: null })).toBe(JSON.stringify({ ...JSON.parse(was), orders: null })); return r.reason; };
const run = (s: SimState, seconds: number, each?: () => void): void => { for (let i = Math.round(seconds * 10); i > 0 && !s.outcome; i--) { each?.(); step(s); } expect(checkInvariants(s)).toEqual([]); };
const burn = (s: SimState, id: string, fire: number): void => { const c = room(s, id); c.fire = fire; c.heat = Math.max(c.heat, fire * 0.7); };
const sealRoom = (s: SimState, id: string): void => { for (const d of DOORS) if ((d.a === id || d.b === id) && s.doors.find((x) => x.id === d.id)!.state !== 'sealed') give(s, { type: 'door', door: d.id, state: 'sealed' }); };

describe('orders to teams', () => {
  test('a preview names the way and the time, and the team arrives when it said', () => {
    const s = fresh(), t = team(s, 'Repair 3'); burn(s, 'CHG', 0.3); const p = q.teamPreview(s, t.id, { kind: 'firefight', comp: 'CHG' }); expect(p.ok).toBe(true); expect(p.rooms[p.rooms.length - 1]).toBe('CHG'); expect(p.seconds).toBeGreaterThan(5);
    give(s, { type: 'team', team: t.id, task: { kind: 'firefight', comp: 'CHG' } }); let at = 0; const t0 = s.time; run(s, 90, () => { if (!at && t.comp === 'CHG') at = s.time - t0; }); expect(at).toBeGreaterThan(p.seconds * 0.6 - 2); expect(at).toBeLessThan(p.seconds * 1.4 + 4); expect(t.taskSource).toBeTruthy();
  });
  test('refusals are plain, with a way out where there is one, and change nothing', () => {
    const s = fresh(), t = team(s, 'Repair 3'); expect(refused(s, { type: 'team', team: t.id, task: { kind: 'firefight', comp: 'SCK' } }).text).toBe('Nothing is burning in sick bay'); expect(refused(s, { type: 'team', team: t.id, task: { kind: 'patch', comp: 'SCK' } }).code).toBe('noHole'); expect(refused(s, { type: 'team', team: 99, task: { kind: 'rest' } }).code).toBe('noTeam');
    burn(s, 'CHG', 0.3); sealRoom(s, 'CHG'); const r = refused(s, { type: 'team', team: t.id, task: { kind: 'firefight', comp: 'CHG' } }); expect(r.text).toMatch(/^Repair 3 cannot get to charger room\. The door between .* is sealed$/); expect(r.fix?.type).toBe('door'); give(s, r.fix!); give(s, { type: 'team', team: t.id, task: { kind: 'firefight', comp: 'CHG' } });
    for (const m of t.members) kill(s, t, m, 'A test', null); expect(applyOrder(s, { type: 'team', team: t.id, task: { kind: 'rest' } }, { by: 'player' }).ok).toBe(false);
  });
  test('a sealed door ahead turns a team round or stops it, never lets it through', () => {
    const s = fresh(), t = team(s, 'Repair 3'); burn(s, 'CHG', 0.3); give(s, { type: 'team', team: t.id, task: { kind: 'firefight', comp: 'CHG' } }); run(s, 3); sealRoom(s, 'CHG'); run(s, 60, () => expect(t.comp).not.toBe('CHG')); expect(s.reports.some((r) => /We cannot get to charger room, the way is sealed/.test(r.text))).toBe(true);
  });
  test('an order from the player stands until it is done or given back', () => {
    const s = fresh(true), t = team(s, 'Repair 1'); give(s, { type: 'team', team: t.id, task: { kind: 'standby' } }); strikeShip(s, { x: compDef('CHG').x0 + 6, y: 0, level: 2, energy: 0.6, kind: 'drone', because: null }); run(s, 60); expect(t.task.kind).toBe('standby'); expect(t.taskSource.by).toBe('player');
    expect(s.teams.some((x) => x !== t && x.task.kind === 'firefight')).toBe(true); give(s, { type: 'teamAuto', team: t.id }); expect(t.taskSource.by).toBe('auto'); expect(refused(s, { type: 'teamAuto', team: t.id }).code).toBe('already');
  });
  test('left to itself: the nearest free team, one per fire, and it says why', () => {
    const s = fresh(true); burn(s, 'LIF', 0.25); room(s, 'LIF').because = null; run(s, 12); const on = s.teams.filter((t) => t.task.kind === 'firefight'); expect(on.length).toBe(1); expect(on[0]!.taskSource).toMatchObject({ by: 'auto' }); expect((on[0]!.taskSource as { why: string }).why).toBe('Nearest free team to the fire');
  });
  test('nobody goes into certain death unless ordered, and nobody returns to a burning post', () => {
    const s = fresh(true); burn(s, 'CAT', 0.95); run(s, 15); expect(s.teams.some((t) => t.comp === 'CAT')).toBe(false); expect(s.reports.some((r) => /Too dangerous to send anybody into/.test(r.text))).toBe(true);
    const p = q.teamPreview(s, team(s, 'Repair 3').id, { kind: 'firefight', comp: 'CAT' }); expect(p.ok).toBe(true); expect(p.warn.length).toBeGreaterThan(0);
  });
});

describe('doors', () => {
  test('sealing says who is behind it before it is done, and they are trapped with the air they have', () => {
    const s = fresh(), ids = DOORS.filter((d) => d.a === 'RCT' || d.b === 'RCT').map((d) => d.id); for (const id of ids.slice(0, -1)) give(s, { type: 'door', door: id, state: 'sealed' });
    const last = ids[ids.length - 1]!, w = q.sealCheck(s, last)!; expect(w.actual).toBe(q.peopleIn(s, 'RCT')); expect(w.text).toMatch(/people have no other way out: Engineers 1\. Air for/); give(s, { type: 'door', door: last, state: 'sealed' }); run(s, 2);
    const x = q.trappedNow(s); expect(x.map((t) => t.callsign)).toEqual(['Engineers 1']); expect(x[0]!.air).toBeGreaterThan(300); expect(x[0]!.cause).toMatchObject({ by: 'player' }); const was = x[0]!.air; run(s, 60); expect(q.trappedNow(s)[0]!.air).toBeLessThan(was - 40);
    give(s, { type: 'door', door: x[0]!.door!, state: 'open' }); run(s, 2); expect(q.trappedNow(s)).toEqual([]);
  });
  test('a door already in that state is refused, and it remembers who gave the order', () => { const s = fresh(); give(s, { type: 'door', door: 'HG1-HG2', state: 'shut' }); expect(refused(s, { type: 'door', door: 'HG1-HG2', state: 'shut' }).text).toMatch(/already shut/); expect(s.doors.find((d) => d.id === 'HG1-HG2')!.cause).toMatchObject({ by: 'player' }); });
  test('shut doors hold smoke and slow the fire, sealed doors stop both air and people', () => {
    const smoke = (state: 'open' | 'shut' | 'sealed'): number => { const s = fresh(); for (const d of s.doors) if (d.id.split('-').includes('CHG') && d.state !== state) give(s, { type: 'door', door: d.id, state }); burn(s, 'CHG', 0.5); run(s, 60); return Math.max(...s.comps.filter((c) => c.id !== 'CHG').map((c) => c.smoke)); };
    const o = smoke('open'), c = smoke('shut'), x = smoke('sealed'); expect(c).toBeLessThan(o * 0.6); expect(x).toBeLessThan(0.01);
  });
});

describe('people', () => {
  test('sixty of them, all with different names, in twelve teams', () => { const s = fresh(), names = s.teams.flatMap((t) => t.members.map((m) => m.name)); expect(names.length).toBe(60); expect(new Set(names).size).toBe(60); expect(s.teams.length).toBe(12); });
  test('the wounded die alone and live when somebody comes', () => {
    const hit = (help: boolean): SimState => { const s = fresh(); strikeShip(s, { x: (compDef('RCT').x0 + compDef('RCT').x1) / 2, y: 0, level: 2, energy: 1.4, kind: 'seeker', because: null }); room(s, 'RCT').fire = 0; room(s, 'RCT').heat = 0; if (help) for (const n of ['Medics 1', 'Medics 2']) give(s, { type: 'team', team: team(s, n).id, task: { kind: 'treat', comp: 'RCT' } }); run(s, 420); return s; };
    const alone = q.headcount(hit(false)), helped = q.headcount(hit(true)); expect(alone.dead).toBeGreaterThan(helped.dead); expect(helped.fit + helped.hurt).toBeGreaterThan(alone.fit + alone.hurt);
  });
  test('smoke and fire wear them out, rest brings them back', () => {
    const s = fresh(), t = team(s, 'Repair 2'); burn(s, 'HG2', 0.3); give(s, { type: 'team', team: t.id, task: { kind: 'firefight', comp: 'HG2' } }); run(s, 50); const tired = t.fatigue; expect(tired).toBeGreaterThan(0.08); room(s, 'HG2').fire = 0; room(s, 'HG2').heat = 0; give(s, { type: 'team', team: t.id, task: { kind: 'rest' } }); run(s, 90); expect(t.comp).toBe('QTR'); expect(t.fatigue).toBeLessThan(tired);
  });
  test('the dead stay dead and lead nobody', () => { const s = fresh(), t = team(s, 'Deck 1'), first = t.members[0]!; kill(s, t, first, 'A test', null); run(s, 5); expect(first.state).toBe('dead'); expect(s.reports.some((r) => r.text.includes(first.name))).toBe(true); expect(q.headcount(s)).toEqual({ fit: 59, hurt: 0, dead: 1 }); });
});

describe('what it does to the ship', () => {
  test('fewer deck hands: slower tows and slower arming', () => { const s = fresh(); expect(workRate(s, 'loadout')).toBe(1); for (const n of ['Deck 1', 'Deck 2']) give(s, { type: 'team', team: team(s, n).id, task: { kind: 'rest' } }); expect(q.crewRates(s).tow).toBeLessThan(0.75); expect(workRate(s, 'loadout')).toBeLessThan(0.65); });
  test('nobody at the reactor, nobody at the pumps, nobody at the screens', () => {
    const s = fresh(); for (const n of ['Engineers 1', 'Engineers 2', 'Ops 1', 'Ops 2']) give(s, { type: 'team', team: team(s, n).id, task: { kind: 'rest' } }); run(s, 60); const r = q.crewRates(s); expect(r.reactor).toBe(0.9); expect(r.pumps).toBe(0); expect(r.sensors).toBeLessThan(0.3); expect(s.ruleLoad.capacity).toBe(0); expect(s.power.available).toBeLessThanOrEqual(17);
  });
  test('a broken reactor, dead chargers, no steering: felt at once', () => {
    const s = fresh(), was = s.power.available; room(s, 'RCT').health = 0.5; run(s, 2); expect(s.power.available).toBeLessThan(was);
    const c = fresh(); for (const x of c.drones) x.battery = Math.min(x.battery, 0.5); run(c, 2); const d = c.drones.find((x) => x.chargeRate > 0)!, rate = d.chargeRate; expect(rate).toBeGreaterThan(0); room(c, 'CHG').health = 0; run(c, 1); expect(d.chargeRate).toBe(0);
    const h = fresh(); run(h, 1); room(h, 'STG').health = 0; const at = h.ship.heading; give(h, { type: 'helm', heading: at + 60 * DEG } as Order); run(h, 60); expect(Math.abs(h.ship.heading - at)).toBeLessThan(5 * DEG);
  });
  test('a repair team brings it back, but only so far without a yard', () => { const s = fresh(), c = room(s, 'CAT'); c.health = 0.2; c.worst = 0.2; give(s, { type: 'team', team: team(s, 'Repair 3').id, task: { kind: 'fix', comp: 'CAT' } }); run(s, 60); const a = c.health; expect(a).toBeGreaterThan(0.2); run(s, 540); expect(c.health).toBeGreaterThan(a); expect(c.health).toBeLessThan(0.9); });
  test('water gives a list, the other side takes it off again, at a price', () => {
    const s = fresh(); room(s, 'ENP').breach = 0.02; run(s, 60); const list = s.ship.list; expect(list).toBeLessThan(-0.5 * DEG); expect(refused(s, { type: 'counterFlood', side: 'port' }).fix).toEqual({ type: 'counterFlood', side: 'starboard' }); give(s, { type: 'counterFlood', side: 'starboard' }); run(s, 60); expect(s.ship.list).toBeGreaterThan(list); expect(s.damage.ballast.starboard).toBeGreaterThan(0.1);
  });
  test('pumps need power and people', () => { const left = (life: number, hands: boolean): number => { const s = fresh(); if (!hands) give(s, { type: 'team', team: team(s, 'Engineers 2').id, task: { kind: 'rest' } }); if (life !== 2) give(s, { type: 'power', bus: 'life', notches: life }); run(s, 20); sealRoom(s, 'STR'); room(s, 'STR').water = 0.6; run(s, 40); return room(s, 'STR').water; }; const full = left(2, true); expect(left(2, false)).toBeGreaterThan(full + 0.02); expect(left(0, true)).toBeGreaterThan(0.55); });
});

describe('magazines and weapons', () => {
  test('flooding a magazine takes the danger away and the ammunition with it', () => { const s = fresh(), m = s.magazines.find((x) => x.id === 'magAft')!; m.danger = 0.7; give(s, { type: 'floodMag', magazine: 'magAft', on: true }); run(s, 40); expect(m.flooding).toBe(1); expect(m.danger).toBeLessThan(0.7); burn(s, 'LIF', 0.9); burn(s, 'MGA', 0.5); run(s, 200); expect(s.outcome?.title ?? '').not.toMatch(/magazine/); });
  test('live weapons in a fire go after 45 seconds, and are safe when the fire is out in time', () => {
    const go = (out: boolean): SimState => { const s = fresh(), d = s.drones.find((x) => x.level === 1 && x.type === 'strike') ?? s.drones.find((x) => x.level === 1)!; d.armed = true; const c = s.comps.find((k) => { const p = compDef(k.id); return p.level === 1 && d.pose.x >= p.x0 && d.pose.x < p.x1; })!; c.seat = { x: d.pose.x, y: d.pose.y }; let n = 0; run(s, 60, () => { c.fire = out && n++ > 200 ? 0 : 0.6; if (c.fire === 0) c.heat = 0; d.hull = 1; }); return s; };
    expect(go(false).reports.some((r) => /have cooked off/.test(r.text))).toBe(true); const ok = go(true); expect(ok.reports.some((r) => /have cooked off/.test(r.text))).toBe(false); expect(ok.reports.some((r) => /is out of the heat/.test(r.text))).toBe(true);
  });
  test('a battery that was in the fire can light again, and a hose on it stops that', () => {
    const again = (hose: boolean): number => { let n = 0; for (let seed = 1; seed <= 12; seed++) { const s = createState(SCENARIOS['sandbox']!, seed); give(s, { type: 'crewAuto', on: false }); const d = s.drones.find((x) => x.level === 1)!, c = s.comps.find((k) => { const p = compDef(k.id); return p.level === 1 && d.pose.x >= p.x0 && d.pose.x < p.x1; })!; d.hotUntil = s.time + 160; c.heat = 0.42; if (hose) for (const x of ['Repair 2', 'Repair 3']) applyOrder(s, { type: 'team', team: team(s, x).id, task: { kind: 'firefight', comp: c.id } }, { by: 'player' }); for (let i = 0; i < 1600 && !s.outcome; i++) step(s); if (s.reports.some((r) => /has caught fire again/.test(r.text))) n++; } return n; };
    const alone = again(false); expect(alone).toBeGreaterThan(3); expect(again(true)).toBeLessThan(alone);
  });
});
