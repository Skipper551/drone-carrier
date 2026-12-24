/** What drones do when they get there: fight, stay with somebody, winch people up, set cargo down. */
import { bump, emit } from '../../core/log.ts';
import { atan2, bearing, clamp, hypot, wrapPi } from '../../core/math.ts';
import { airborne, DT, onBoard } from '../../core/state.ts';
import { ACTORS } from '../../data/actors.ts';
import { FLIGHT } from '../../data/flight.ts';
import { AIRFRAMES } from '../../data/airframes.ts';
import { ARMS, WORK, type Arm } from '../../data/missions.ts';
import type { Contact, Drone, SimState } from '../../types.ts';
import { contactById, dropContact, looksName, recently, sideOf, truthOf } from '../sensors/api.ts';
import { launch, shotOdds } from '../weapons/projectiles.ts';
import { fly, flyTo } from './guidance.ts';
import { begin, sendHome } from './missions.ts';
import { call, refOf } from './radio.ts';
import { spendUnit } from './special.ts';

export const targetId = (d: Drone): number | null => { const m = d.mission; return !m ? null : 'contact' in m ? m.contact : 'target' in m ? m.target : null; };

/** The weapon it would use on this, null when it has none left or none that fits. */
export function armFor(d: Drone, domain: Contact['domain']): Arm | null { return ARMS.find((a) => (d.stores[a.store] ?? 0) > 0 && a.against.includes(domain)) ?? null; }
/** Shots left of any kind. */
/** Is anybody flying who can shoot at something in the air? */
export function airborneArmed(s: SimState): boolean { return s.drones.some((d) => airborne(d) && ARMS.some((a) => a.against.includes('missile') && (d.stores[a.store] ?? 0) > 0)); }
export function shotsLeft(d: Drone): number { return ARMS.reduce((n, a) => n + (d.stores[a.store] ?? 0), 0); }
/** May it shoot at this? An order to intercept is not an order to shoot down an airliner. */
export function mayShoot(c: Contact, sure = WORK.sure): boolean { return c.playerId === 'hostile' || (c.playerId === null && c.guess === 'hostile' && c.confidence >= sure); }

/** Whom it is after right now: the target it was given, or something that comes too near what it guards. */
function enemyOf(s: SimState, d: Drone): Contact | null {
  const m = d.mission; if (!m || !d.armed) return null;
  if (m.kind === 'intercept' || m.kind === 'attack') { const c = contactById(s, m.contact); return c && armFor(d, c.domain) && (m.kind === 'attack' ? sideOf(c) !== 'friendly' : mayShoot(c)) ? c : null; }
  if (d.phase !== 'station') return null;
  const at = m.kind === 'patrol' || m.kind === 'listen' ? { x: m.x, y: m.y, r: m.r } : m.kind === 'escort' ? { ...(contactById(s, m.target) ?? { x: 1e9, y: 1e9 }), r: WORK.shadow } : null; if (!at) return null;
  let best: Contact | null = null, near = at.r + WORK.guard;
  for (const c of s.contacts) { const r = hypot(c.x - at.x, c.y - at.y); if (r < near && mayShoot(c) && armFor(d, c.domain)) { near = r; best = c; } }
  return best;
}

/** Fly at the enemy, shoot, come round again. True when that is what it did this step. */
export function fight(s: SimState, d: Drone): boolean {
  if (d.link === 'lost') return false; const c = enemyOf(s, d); if (!c) return false;
  // On guard nobody told it to shoot at this one, so it goes close enough to see what it is first.
  const guard = d.mission!.kind === 'patrol' || d.mission!.kind === 'escort' || d.mission!.kind === 'listen', free = !guard || mayShoot(c, WORK.surer);
  if (!free && !recently(s, 60, (x) => x.startsWith(`${d.tail} goes to look at ${c.label}`))) call(s, d, 'info', `${d.tail} goes to look at ${c.label}.`);
  const f = FLIGHT[d.type], arm = armFor(d, c.domain)!, p = d.pose, far = hypot(c.x - p.x, c.y - p.y), t = clamp(far / f.cruise, 0, 40), z = c.domain === 'air' || c.domain === 'missile' ? Math.max(90, c.z) : c.domain === 'sub' ? 60 : f.altitude;
  // Strike drones keep well out of a ship's reach once they have fired.
  if (d.leg === 1) { if (far > WORK.again || far > arm.range * 0.8) d.leg = 0; else { fly(d, p.h, f.cruise, z); return true; } }
  const lead = { x: c.x + c.vx * t, y: c.y + c.vy * t }; d.waypoint = lead; flyTo(d, lead, f.cruise, z);
  const off = Math.abs(wrapPi(bearing(p.x, p.y, c.x, c.y) - p.h));
  const many = arm.each !== undefined && c.domain === 'air' && s.projectiles.filter((q) => q.contact === c.id && q.shooter?.kind === 'drone' && q.shooter.id === d.id).length >= arm.each;
  if (free && !many && far <= arm.range && far >= arm.least && off <= arm.cone && s.time >= d.nextShot && !(arm.wait && s.projectiles.some((q) => q.contact === c.id && q.shooter?.kind === 'drone' && q.shooter.id === d.id)) && shotOdds(arm.round, { x: p.x, y: p.y, z: p.z }, c, p.h).odds > 0) shoot(s, d, c, arm);
  if (far < arm.least) d.leg = 1; return true;
}
function shoot(s: SimState, d: Drone, c: Contact, arm: Arm): void {
  const p = d.pose, q = launch(s, { round: arm.round, side: 'own', from: { x: p.x, y: p.y, z: arm.round === 'torpedo' ? 0 : p.z - 1 }, target: { kind: 'contact', id: c.id }, heading: p.h, up: atan2(c.z - p.z, Math.max(200, hypot(c.x - p.x, c.y - p.y))), shooter: refOf(d) }); if (!q) return;
  const left = (d.stores[arm.store] = d.stores[arm.store]! - 1); d.nextShot = s.time + arm.gap; if (arm.store === 'charge') spendUnit(d); if (shotsLeft(d) === 0) { d.armed = false; d.stores.fired = d.sorties; }
  emit(s, 'launchSam', refOf(d), { x: p.x, y: p.y, z: p.z, frame: 'world', mag: 0.5 }); bump(s, 'droneShots');
  const thing = arm.store === 'dart' ? 'dart' : arm.store === 'asm' ? 'missile' : 'torpedo'; if (arm.store === 'charge') { if (left === 0 || !recently(s, 12, (x) => x.startsWith(`${d.tail} sends units at ${c.label}`))) call(s, d, 'info', left === 0 ? `${d.tail} has sent its last unit.` : `${d.tail} sends units at ${c.label}.`); return; }
  call(s, d, 'info', `${d.tail} fires at ${c.label}, ${left === 0 ? `last ${thing}` : `${left} ${thing}${left === 1 ? '' : 's'} left`}.`);
}

/** Is the job over? Says so and gives it something sensible to do. True when its orders changed. */
export function settleTask(s: SimState, d: Drone): boolean {
  const m = d.mission, id = targetId(d); if (!m || id === null || d.link === 'lost') return false; const c = contactById(s, id), shots = m.kind === 'intercept' || m.kind === 'attack';
  if (!c) {
    // Its own shots are the last to know. Nothing in the picture any more: circle there, the next order comes from the player.
    const w = d.waypoint ?? d.pose, down = s.reports.some((r) => s.time - r.t < 12 && r.ref?.kind === 'contact' && r.ref.id === id && r.level === 'good');
    if (shots && shotsLeft(d) === 0 && AIRFRAMES[d.type].loadouts.some((l) => l.armed)) { sendHome(s, d, null, `${d.tail} has nothing left to shoot, coming home.`); return true; }
    if (!down) call(s, d, 'warn', `${d.tail} has lost its target, circling where it was.`);
    begin(s, d, { kind: 'patrol', x: w.x, y: w.y, r: WORK.after }, null); d.phase = 'station'; return true;
  }
  if (shots && !d.armed && armed(d) && mayShoot(c) && !s.projectiles.some((q) => q.shooter?.kind === 'drone' && q.shooter.id === d.id)) { sendHome(s, d, null, `${d.tail} is out of ${d.type === 'interceptor' ? 'darts' : d.type === 'swarm' ? 'units' : 'weapons'} and ${c.label} is still there. Coming home.`); return true; }
  // Close, sure, and it is no enemy: say why nobody shoots.
  if (m.kind === 'intercept' && d.armed && d.phase === 'station' && c.looks && c.confidence >= WORK.surer && !mayShoot(c) && !recently(s, 90, (t) => t.startsWith(`${d.tail} is with ${c.label}`))) call(s, d, 'info', `${d.tail} is with ${c.label}, ${looksName(c.looks, true)}. Holding fire.`);
  return false;
}
/** Went out with weapons. */
const armed = (d: Drone): boolean => !!AIRFRAMES[d.type].loadouts.find((l) => l.id === d.loadout)?.armed;

/** Hovering over somebody: winch people up or set cargo down. */
export function hoverWork(s: SimState, d: Drone): void {
  const m = d.mission, id = targetId(d), c = id === null ? null : contactById(s, id); if (!m || !c || (m.kind !== 'rescue' && m.kind !== 'deliver')) return;
  const truth = truthOf(s, c.id), a = truth?.kind === 'actor' ? s.actors.find((x) => x.id === truth.id) ?? null : null;
  if (!a || hypot(a.pose.x - d.pose.x, a.pose.y - d.pose.y) > WORK.rescue.near) { if (d.phaseT > 25 && !a) { sendHome(s, d, null, `${d.tail} finds nobody at ${c.label}, coming home.`); } return; }
  if (m.kind === 'deliver') {
    if (d.phaseT < WORK.deliver.seconds) return; d.stores.cargo = 0; const key = keyOf(s, 'deliver', a.id); if (key) add(s, `deliver:${key}`, 1);
    bump(s, 'delivered'); sendHome(s, d, null, `${d.tail} has set the cargo down on the ${a.name}. Coming home.`); return;
  }
  const seats = d.stores.seats ?? 0, people = d.stores.people ?? 0, there = a.stores.people ?? 0;
  if (there > 0 && people < seats) {
    d.stores.winch = (d.stores.winch ?? 0) + DT; if (d.stores.winch < WORK.rescue.seconds + WORK.rescue.perSea * s.env.seaState) return;
    d.stores.winch = 0; d.stores.people = people + 1; d.stores.from = a.id; a.stores.people = there - 1; return;
  }
  const left = a.stores.people ?? 0;
  sendHome(s, d, null, people ? `${d.tail} has ${people} aboard, ${left ? `${left} still down there. Coming home` : 'that is everyone. Coming home'}.` : `Nobody to pick up at ${c.label}. ${d.tail} coming home.`);
  if (left === 0 && ACTORS[a.kind].top === 0 && a.kind === 'survivors') { a.stores.gone = 1; dropContact(s, c.id); }
}
const keyOf = (s: SimState, kind: string, actor: number): string | null => {
  // People count for the job they were picked up for, also when that job is already settled.
  const k = s.taskings.find((x) => x.kind === kind && x.target === actor) ?? s.taskings.find((x) => x.kind === kind && x.status === 'active'); return k ? String(k.data['key']) : null; };
function add(s: SimState, name: string, n: number): void { s.scenario.vars[name] = Number(s.scenario.vars[name] ?? 0) + n; }

/** A lifter that has landed with people on board. They only count once they are on the ship. */
export function unload(s: SimState, d: Drone): void {
  const n = d.stores.people ?? 0; if (!n || !onBoard(d) || d.place.kind !== 'spot') return;
  const key = keyOf(s, 'rescue', d.stores.from ?? 0); if (key) add(s, `rescue:${key}`, n);
  delete d.stores.people; delete d.stores.from; delete d.stores.winch; bump(s, 'rescued', n); s.score += n * 10; call(s, d, 'good', `${d.tail} is down with ${n} ${n === 1 ? 'person' : 'people'}. They are safe.`, 'Deck');
}
