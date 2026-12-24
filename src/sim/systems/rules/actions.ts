/**
 * What each action would do right now: the orders, and what it takes hold of. Nothing is changed here.
 * A Reason means it cannot. A step without orders means it is so already, and is only kept that way.
 */
import { reason } from '../../core/log.ts';
import { clamp, DEG, KN, wrapTau } from '../../core/math.ts';
import { airborne, hasSpot, onBoard, spotDef } from '../../core/state.ts';
import { JUDGE, SKILL } from '../../data/crew.ts';
import { LIFTS } from '../../data/layout.ts';
import { AIRFRAMES } from '../../data/airframes.ts';
import { BUS_NAME } from '../../data/power.ts';
import { LIGHTS } from '../../data/ship.ts';
import { ACTIONS, RULES } from '../../data/rules.ts';
import type { BusId, CrewTask, Drone, LiftId, Order, OrderSource, Reason, Ref, RuleChip, RuleUntil, ShipLights, SimState, Team } from '../../types.ts';
import { teamPreview } from '../crew/api.ts';
import { doorsOf, isRealDoor } from '../crew/route.ts';
import { nearestFree, occupantOf } from '../deck/api.ts';
import { loaded, loadoutOf, sound } from '../deck/work.ts';
import { secondsToReach } from '../flight/reach.ts';
import { shotsLeft } from '../flight/tasks.ts';
import { maxSpeedFor } from '../power/api.ts';
import { steadyWind } from '../ship/api.ts';
import { landCheck, loadoutFor, minutesLeft, missionForTasking } from './reads.ts';
import { roomName, type Subject } from './subjects.ts';
import { at, inGroup, inStack, landGood, n, onCatapult, onTasking } from './words.ts';

export interface Want { key: string; value: string; until: RuleUntil }
/** One order with what only that order needs, so the rest can go ahead when it cannot have it. */
export interface Part { order: Order; want?: Want }
export interface Step { wants: Want[]; parts: Part[]; text: string; ref: Ref; tell?: 'alert' | 'pause'; again?: number;
  /** This drone is on its way there already, by default. The rule takes it as its own. */
  adopt?: Drone }
/** `taken` says who has a place already, so two drones are not sent to the same one. */
export interface Deal { rule: number; taken: (key: string, value: string) => boolean }
export type Act = (s: SimState, x: Subject, a: RuleChip['args'], deal: Deal) => Step | Reason;

const me = (d: Drone): Ref => ({ kind: 'drone', id: d.id });
const want = (key: string, value: string | number, until: RuleUntil = 'reason'): Want => ({ key, value: String(value), until });
const step = (text: string, ref: Ref, wants: Want[], orders: Order[] = [], more: Partial<Step> = {}): Step => ({ wants, parts: orders.map((order) => ({ order })), text, ref, ...more });
const SHIP: Ref = { kind: 'ship', id: 0 };
const low = (t: string): string => t.charAt(0).toLowerCase() + t.slice(1);

export const yours = (d: Drone): Reason => reason('manual', `${d.tail} is under your orders`, [me(d)], { fix: { type: 'releaseManual', drone: d.id } });
const HOME: Drone['phase'][] = ['return', 'marshal', 'final', 'rollout', 'waveOff', 'bolter'];
const flying = (d: Drone): Reason | null => (airborne(d) ? null : reason('notFlying', `${d.tail} is not flying`, [me(d)]));
const aboard = (d: Drone): Reason | null => (onBoard(d) ? null : reason('flying', `${d.tail} is in the air`, [me(d)]));
/** Where a drone is going, or stands. */
export function headed(s: SimState, d: Drone): string | null {
  const g = d.plan.find((p) => p.do === 'goto'); if (g && g.do === 'goto') return g.to; const m = s.deck.moves.find((y) => y.drone === d.id); return m ? m.onward ?? m.to : at(d)?.id ?? null;
}
const toLaunch = (d: Drone): boolean => onCatapult(d) || d.phase === 'launch' || d.plan.some((p) => p.do === 'launch');

function tow(s: SimState, d: Drone, to: string, plug: boolean): Step {
  const orders: Order[] = plug ? [{ type: 'plan', drone: d.id, plan: [{ do: 'goto', to, via: null }, { do: 'charge', until: 1 }] }] : [{ type: 'move', drone: d.id, to }];
  return step(`${d.tail} to ${spotDef(to).name}`, me(d), [want(`trip:${d.id}`, to, 'trip'), want(`spot:${to}`, d.id, 'trip')], headed(s, d) === to ? [] : orders);
}

/** Time left decides, not the percentage: an interceptor burns a battery four times as fast as a scout. */
function stackOrder(s: SimState): { waiting: Drone[]; moves: Order[] } {
  const cur = [...s.deck.stack], of = (id: number): Drone | undefined => s.drones.find((d) => d.id === id), waiting = cur.map(of).filter((d): d is Drone => !!d && inStack(d));
  const left = new Map(waiting.map((d) => [d.id, minutesLeft(s, d)])); waiting.sort((p, q) => left.get(p.id)! - left.get(q.id)! || p.id - q.id);
  const goal = [...cur.filter((id) => !left.has(id)), ...waiting.map((d) => d.id)], moves: Order[] = [];
  // Two with nearly the same time left keep their places.
  goal.forEach((id, i) => { if (cur[i] === id) return; const here = cur[i]!; if (left.has(id) && left.has(here) && Math.abs(left.get(id)! - left.get(here)!) < 0.15) return; moves.push({ type: 'stack', drone: id, index: i }); cur.splice(cur.indexOf(id), 1); cur.splice(i, 0, id); });
  return { waiting, moves };
}

/** Course with the wind down the strip or the catapults, and just enough speed for the wind the drones need. */
function windCourse(s: SimState, what: 'land' | 'launch'): { heading: number; speed: number } {
  const most = Math.max(s.ship.orderedSpeed, maxSpeedFor(s, s.power.got.propulsion)), need = RULES.wind[what] * KN; let speed = s.ship.orderedSpeed, heading = s.env.windFrom, best = Infinity;
  for (let round = 0; round < 2; round++) {
    best = Infinity; for (let k = -RULES.wind.spread; k <= RULES.wind.spread; k += RULES.wind.step) {
      const h = wrapTau(s.env.windFrom + k * DEG), w = steadyWind(s, h, speed)[what === 'land' ? 'strip' : 'cat'], v = Math.abs(w.cross) - w.head * 0.05; if (v < best) { best = v; heading = h; }
    }
    if (round === 0) speed = clamp(Math.max(speed, speed + need - steadyWind(s, heading, speed)[what === 'land' ? 'strip' : 'cat'].head), 0, most);
  }
  return { heading, speed };
}

const FREE: CrewTask['kind'][] = ['standby', 'rest', 'handle', 'man', 'fix', 'service'];
const LEAVES: Record<Team['kind'], number> = { repair: 0, deck: 35, engineering: 70, operations: 150, medical: 200 };
const WORK_TEXT: Record<string, string> = { firefight: 'to the fire', patch: 'to the hole', fix: 'to repairs', treat: 'to the wounded' };

export const ACTION: Record<string, Act> = {
  recall(_s, x) {
    const d = x.drone!, bad = flying(d); if (bad) return bad; const done = HOME.includes(d.phase) || d.pendingMission === 'recall';
    return step(`${d.tail} called home`, me(d), [want(`mission:${d.id}`, 'home', 'home')], done ? [] : [{ type: 'recall', drone: d.id }]);
  },
  land(_s, x) {
    const d = x.drone!, bad = flying(d); if (bad) return bad;
    return step(`${d.tail} cleared to land`, me(d), [want(`clear:${d.id}`, 'land', 'land')], d.cleared || d.phase === 'final' ? [] : [{ type: 'land', drone: d.id }]);
  },
  hold(_s, x) {
    const d = x.drone!, bad = flying(d); if (bad) return bad; if (d.phase === 'final' || (d.phase === 'marshal' && d.leg > 0)) return reason('inbound', `${d.tail} is on its way in already`, [me(d)]);
    return step(`${d.tail} holds in the stack`, me(d), [want(`clear:${d.id}`, 'hold')], d.cleared ? [{ type: 'waveOff', drone: d.id }] : []);
  },
  front(s, x) {
    const d = x.drone!, i = s.deck.stack.indexOf(d.id); if (i < 0) return reason('notInStack', `${d.tail} is not in the stack`, [me(d)]);
    return step(`${d.tail} goes to the front of the stack`, me(d), [want('stack', d.id)], i ? [{ type: 'stack', drone: d.id, index: 0 }] : []);
  },
  go(s, x, a, deal) {
    const d = x.drone!, g = String(a['group']), bad = aboard(d); if (bad) return bad; const now = headed(s, d), plug = g === 'charger' || g === 'deckCharger';
    if (now && inGroup(spotDef(now), g, d)) {
      const here = at(d)?.id === now, off = plug && here && !d.charge && d.battery < 0.98 && !s.deck.moves.some((m) => m.drone === d.id) && !d.plan.length;
      return step(`${d.tail} on charge at ${spotDef(now).name}`, me(d), [want(`trip:${d.id}`, now, 'trip'), want(`spot:${now}`, d.id, 'trip')], off ? [{ type: 'charge', drone: d.id, rate: 1 }] : [], s.deck.moves.some((m) => m.drone === d.id && m.source.by === 'auto') ? { adopt: d, text: `${d.tail} to ${spotDef(now).name}` } : {});
    }
    const to = nearestFree(s, d, (id) => inGroup(spotDef(id), g, d) && !deal.taken(`spot:${id}`, String(d.id)) && !s.drones.some((o) => o.id !== d.id && o.recoverTo === id));
    if (!to) return reason('noPlace', plug ? 'No charger is free' : `Nothing is free: ${groupName(g)}`, [me(d)]); return tow(s, d, to, plug);
  },
  spot(s, x, a) {
    const d = x.drone!, to = String(a['spot']), bad = aboard(d); if (bad) return bad; if (!hasSpot(to)) return reason('noSpot', 'There is no such spot');
    const o = occupantOf(s, to); if (o && o.id !== d.id) return reason('occupied', `${o.tail} is on ${spotDef(to).name}`, [me(o), { kind: 'spot', id: to }]); return tow(s, d, to, spotDef(to).charger && d.battery < 0.98);
  },
  stage(_s, x) {
    const d = x.drone!, bad = aboard(d); if (bad) return bad;
    return step(`${d.tail} to ${AIRFRAMES[d.type].vertical ? 'the pad' : 'a catapult'}`, me(d), [want(`trip:${d.id}`, 'launch', 'trip')], toLaunch(d) ? [] : [{ type: 'launch', drone: d.id }]);
  },
  launch(_s, x) {
    const d = x.drone!; if (airborne(d) || d.phase === 'launch') return step(`${d.tail} is off`, me(d), []); const bad = aboard(d); if (bad) return bad;
    const wants = [want(`trip:${d.id}`, 'launch', 'trip'), want(`launch:${d.id}`, 'go', 'launch')]; if (!onCatapult(d)) return step(`${d.tail} to a catapult for launch`, me(d), wants, toLaunch(d) ? [] : [{ type: 'launch', drone: d.id }]);
    if (d.battery < RULES.fitToFly) return reason('battery', `${d.tail} has ${Math.round(d.battery * 100)} percent battery, no rule launches below ${RULES.fitToFly * 100}`, [me(d)], { actual: d.battery * 100, limit: RULES.fitToFly * 100 });
    return step(`${d.tail} launched`, me(d), wants, [{ type: 'launch', drone: d.id }]);
  },
  keepDown(_s, x) { const d = x.drone!; return step(`${d.tail} stays down`, me(d), [want(`launch:${d.id}`, 'down')]); },
  next(s, x) {
    const d = x.drone!, kind = AIRFRAMES[d.type].name.toLowerCase(), same = s.drones.filter((o) => o.id !== d.id && o.type === d.type && onBoard(o)), up = same.find(toLaunch);
    if (up) return step(`${up.tail} is coming up already`, me(up), []);
    const o = same.filter((c) => !c.manual && at(c) && !c.job && c.battery >= RULES.fitToFly && c.hull > 0.6).sort((p, q) => q.battery - p.battery || p.id - q.id)[0];
    return o ? step(`${o.tail} comes up to follow ${d.tail}`, me(o), [want(`trip:${o.id}`, 'launch', 'trip')], [{ type: 'launch', drone: o.id }]) : reason('noOther', `No other ${kind} is ready`, [me(d)]);
  },
  charge(_s, x, a) {
    const d = x.drone!, rate = n(a, 'rate') as 0 | 1 | 2, bad = aboard(d); if (bad) return bad;
    return step(rate ? `${d.tail} on ${rate === 2 ? 'fast' : 'slow'} charge` : `${d.tail} off charge`, me(d), [want(`charge:${d.id}`, rate)], d.charge === rate || (rate > 0 && d.battery >= 0.995) ? [] : [{ type: 'charge', drone: d.id, rate }]);
  },
  wings(_s, x, a) {
    const d = x.drone!, folded = a['to'] === 'fold', bad = aboard(d); if (bad) return bad;
    return step(`${d.tail} ${folded ? 'folds' : 'spreads'} its wings`, me(d), [want(`wings:${d.id}`, String(a['to']), 'wings')], (d.foldTarget === 1) === folded ? [] : [{ type: 'fold', drone: d.id, folded }]);
  },
  load(_s, x, a) {
    const d = x.drone!, l = loadoutOf(d, String(a['loadout'])), bad = aboard(d); if (bad) return bad; if (!l) return reason('noLoadout', `${d.tail} cannot carry that`, [me(d)]);
    const under = d.job?.loadout === l.id || d.plan.some((p) => p.do === 'load' && p.loadout === l.id); return step(`${d.tail} gets ${low(l.name)}`, me(d), [want(`trip:${d.id}`, `load:${l.id}`, 'job')], under || loaded(d, l) ? [] : [{ type: 'plan', drone: d.id, plan: [{ do: 'load', loadout: l.id }] }]);
  },
  repair(_s, x) {
    const d = x.drone!, bad = aboard(d); if (bad) return bad; const under = d.job?.kind === 'repair' || d.plan.some((p) => p.do === 'repair');
    return step(`${d.tail} goes for repairs`, me(d), [want(`trip:${d.id}`, 'repair', 'job')], under || sound(d) ? [] : [{ type: 'plan', drone: d.id, plan: [{ do: 'repair' }] }]);
  },
  lash(_s, x) { const d = x.drone!, bad = aboard(d); if (bad) return bad; return step(`${d.tail} lashed down`, me(d), [want(`trip:${d.id}`, 'lash', 'job')], d.lashed || d.job?.kind === 'lash' ? [] : [{ type: 'lash', drone: d.id, on: true }]); },

  sortStack(s) { const { waiting, moves } = stackOrder(s), d = waiting[0]; return step(d ? `${d.tail} lands first, ${Math.round(d.battery * 100)} percent left` : 'The stack is in order', d ? me(d) : SHIP, [want('stack', 'battery')], moves); },
  bringIn(s, _x, a) {
    const { waiting, moves } = stackOrder(s), parts: Part[] = moves.map((order) => ({ order })); let poor: Reason | null = null, first: Drone | null = null;
    for (const d of waiting) {
      if (d.cleared) continue; if (d.manual) { poor ??= yours(d); continue; } const good = landGood(s, d);
      if (good < n(a, 'odds') && minutesLeft(s, d) > RULES.lastMinutes) { const f = landCheck(s, d.id).factors[0]; poor ??= reason('odds', `${d.tail} has ${Math.round(good)} percent odds of a good landing${f ? `. ${f.text}` : ''}`, [me(d), ...(f?.refs ?? [])], { actual: Math.round(good), limit: n(a, 'odds') }); continue; }
      parts.push({ order: { type: 'land', drone: d.id }, want: want(`clear:${d.id}`, 'land', 'land') }); first ??= d;
    }
    if (!parts.length && poor) return poor; const d = first ?? waiting[0]; return { wants: [want('stack', 'battery')], parts, text: d ? `${d.tail} is next to land, ${Math.round(d.battery * 100)} percent left` : 'Nobody is waiting to land', ref: d ? me(d) : SHIP };
  },

  intoWind(s, _x, a) {
    const what = a['for'] === 'launch' ? 'launch' : 'land', c = windCourse(s, what), S = s.ship, off = Math.abs(wrapTau(c.heading - S.orderedHeading + Math.PI) - Math.PI) > 6 * DEG, fast = c.speed > S.orderedSpeed + 1.5 * KN;
    const orders: Order[] = off || fast ? [{ type: 'helm', ...(off ? { heading: c.heading } : {}), ...(fast ? { speed: c.speed } : {}) }] : [], deg = Math.round(c.heading / DEG) % 360;
    return step(`Into the wind for ${what === 'land' ? 'landing' : 'launching'}, ${String(deg).padStart(3, '0')} degrees${fast ? `, ${Math.round(c.speed / KN)} knots` : ''}`, SHIP, [want('heading', `wind:${what}`), ...(fast ? [want('speed', 'wind')] : [])], orders, { again: RULES.recourse });
  },
  heading(s, _x, a) { const h = wrapTau(n(a, 'degrees') * DEG); return step(`Steering ${String(n(a, 'degrees')).padStart(3, '0')} degrees`, SHIP, [want('heading', n(a, 'degrees'))], Math.abs(s.ship.orderedHeading - h) < 0.002 ? [] : [{ type: 'helm', heading: h }]); },
  speed(s, _x, a) { const v = n(a, 'knots') * KN; return step(`Making ${n(a, 'knots')} knots`, SHIP, [want('speed', n(a, 'knots'))], Math.abs(s.ship.orderedSpeed - v) < 0.01 ? [] : [{ type: 'helm', speed: v }]); },
  bus(s, _x, a) { const b = a['bus'] as BusId, k = n(a, 'notches'); return step(`${k} to ${BUS_NAME[b]}`, { kind: 'bus', id: b }, [want(`bus:${b}`, k)], s.power.want[b] === k ? [] : [{ type: 'power', bus: b, notches: k }]); },
  busFirst(s, _x, a) { const b = a['bus'] as BusId; return step(`${BUS_NAME[b]} first in line for power`, { kind: 'bus', id: b }, [want('priority', b)], s.power.priority[0] === b ? [] : [{ type: 'powerPriority', priority: [b, ...s.power.priority.filter((q) => q !== b)] }]); },
  push(s, _x, a) { const on = a['on'] === 'on'; return step(on ? 'Reactor pushed' : 'Reactor push off', { kind: 'comp', id: 'RCT' }, [want('push', on ? 'on' : 'off')], s.power.push === on ? [] : [{ type: 'push', on }]); },
  lights(s, _x, a) { const to = a['to'] as ShipLights; return step(`Deck to ${LIGHTS[to].name}`, SHIP, [want('lights', to)], s.ship.lights === to ? [] : [{ type: 'lights', to }]); },
  lift(s, _x, a) { const id = a['lift'] as LiftId, level = n(a, 'level') as 0 | 1, l = s.deck.lifts.find((y) => y.id === id); return step(`${LIFTS[id].name} ${level ? 'down' : 'up'}`, { kind: 'lift', id }, [want(`lift:${id}`, level, 'lift')], l?.target === level ? [] : [{ type: 'liftSend', lift: id, level }]); },
  counterFlood(s) {
    const list = s.ship.list / DEG, side = list > 0 ? 'port' : 'starboard', fill = s.damage.ballast.fill; if (Math.abs(list) >= 0.5 && s.damage.ballast[side] >= 1) return reason('full', `The ${side} tanks are full`, [SHIP]);
    return step(`Filling the ${side} tanks`, SHIP, [want('ballast', side)], Math.abs(list) < 0.5 || fill === side ? [] : [{ type: 'counterFlood', side }]);
  },

  team(s, x, a, deal) {
    const c = x.comp!, kind = a['task'] as keyof typeof SKILL, on = s.teams.filter((t) => t.task.kind === kind && 'comp' in t.task && t.task.comp === c.id), need = n(a, 'count') - on.length, text = `${WORK_TEXT[kind]}, ${roomName(c.id)}`;
    const pointless = (kind === 'firefight' && c.fire === 0) || (kind === 'patch' && c.breach === 0) || (kind === 'fix' && c.health >= 0.99); if (need <= 0 || pointless) return step(`Enough teams ${text}`, x.ref, []);
    if (c.fire > JUDGE.fire || c.water > JUDGE.water || c.air < JUDGE.air) return reason('deadly', `Nobody would live in ${roomName(c.id)}`, [x.ref]);
    const task = { kind, comp: c.id } as CrewTask, fit = s.teams.filter((t) => t.taskSource.by !== 'player' && FREE.includes(t.task.kind) && SKILL[kind][t.kind] >= 0.5 && !deal.taken(`team:${t.id}`, `${kind}:${c.id}`))
      .map((t) => ({ t, p: teamPreview(s, t.id, task) })).filter((v) => v.p.ok).map((v) => ({ t: v.t, sec: v.p.seconds + LEAVES[v.t.kind] + v.t.fatigue * 40 })).sort((p, q) => p.sec - q.sec || p.t.id - q.t.id).slice(0, need);
    if (!fit.length) return reason('noTeam', `No team is free to go ${text}`, [x.ref]);
    return { wants: [], parts: fit.map(({ t }) => ({ order: { type: 'team', team: t.id, task }, want: want(`team:${t.id}`, `${kind}:${c.id}`, 'team') })), text: `${fit.map(({ t }) => t.callsign).join(' and ')} ${text}`, ref: { kind: 'team', id: fit[0]!.t.id } };
  },
  seal: (s, x) => doors(s, x, 'sealed'), open: (s, x) => doors(s, x, 'open'),

  accept(_s, x) { const k = x.tasking!; return step(`${k.title}: accepted`, x.ref, [want(x.key, 'accept')], k.status === 'offered' ? [{ type: 'tasking', tasking: k.id, accept: true }] : []); },
  sortie(s, x) {
    const k = x.tasking!; if (k.status !== 'active') return reason('notActive', `${k.title} is not accepted yet`, [x.ref]); const on = onTasking(s, k); if (on.length) return step(`${on[0]!.tail} is on it`, me(on[0]!), []);
    let best: Drone | null = null, score = -Infinity, why: Reason | null = null;
    for (const d of s.drones) {
      if (d.manual || d.mission || !at(d) || d.job || d.hull < 0.6) continue; const m = missionForTasking(s, d, k); if ('code' in m) { why ??= m; continue; }
      if (d.battery < RULES.fitToFly) { why = reason('battery', `${d.tail} has only ${Math.round(d.battery * 100)} percent battery`, [me(d)]); continue; }
      const v = d.battery + (loadoutFor(d, m) ? -0.5 : 0) + (onCatapult(d) ? 0.4 : d.level === 0 ? 0.2 : 0); if (v > score) { score = v; best = d; }
    }
    return best ? step(`${best.tail} for ${k.title}`, me(best), [want(`trip:${best.id}`, 'launch', 'trip')], [{ type: 'sortie', drone: best.id, tasking: k.id }]) : why ?? reason('noDrone', `Nobody is free for ${k.title}`, [x.ref]);
  },
  meet(s, x) {
    const c = x.contact!, after = s.drones.find((d) => d.mission && 'contact' in d.mission && d.mission.contact === c.id && d.place.kind !== 'gone' && !HOME.includes(d.phase)); if (after) return step(`${after.tail} is after ${c.label}`, me(after), []);
    if ((c.playerId ?? c.guess) !== 'hostile') return reason('notHostile', `${c.label} does not look hostile`, [x.ref]);
    let best: Drone | null = null, soon = Infinity;
    for (const d of s.drones) {
      if (d.type !== 'interceptor' || d.manual || d.job || shotsLeft(d) === 0 || (d.mission && 'contact' in d.mission)) continue;
      if (airborne(d) ? (d.phase !== 'transit' && d.phase !== 'station') || d.link === 'lost' || minutesLeft(s, d) < RULES.lastMinutes * 0.5 : !at(d) || d.battery < RULES.fitToFly) continue;
      const t = secondsToReach(s, d, c); if (t !== null && t < soon) { soon = t; best = d; }
    }
    if (!best) return reason('noDrone', `No interceptor is free for ${c.label}`, [x.ref]); const order: Order = { type: 'mission', drone: best.id, mission: { kind: 'intercept', contact: c.id } };
    return airborne(best) ? step(`${best.tail} after ${c.label}`, me(best), [], [order]) : step(`${best.tail} up against ${c.label}`, me(best), [want(`trip:${best.id}`, 'launch', 'trip'), want(`launch:${best.id}`, 'go', 'launch')], [order, { type: 'launch', drone: best.id }]);
  },
  alert: (_s, x) => step(`Look at ${x.name}`, x.ref, [], [], { tell: 'alert' }),
  pause: (_s, x) => step(`Clock stopped. Look at ${x.name}`, x.ref, [], [], { tell: 'pause' }),
};
function doors(s: SimState, x: Subject, state: 'sealed' | 'open'): Step {
  const ds = doorsOf(x.comp!.id).filter((d) => isRealDoor(d.id)).map((d) => s.doors.find((y) => y.id === d.id)!);
  return { wants: [], parts: ds.filter((d) => d.state !== state).map((d) => ({ order: { type: 'door', door: d.id, state }, want: want(`door:${d.id}`, state) })), text: `${state === 'sealed' ? 'Sealing' : 'Opening'} ${roomName(x.comp!.id)}`, ref: x.ref };
}
export const groupName = (g: string): string => { const o = ACTIONS['go']!.args[0]!; return (o.type === 'choice' && o.options.find((c) => c.id === g)?.label) || g; };

/** Setting of a thing the player can change by hand as well, to notice when he did. Empty when it is not like that. */
export function world(s: SimState, key: string): string {
  const [k, id] = key.split(':') as [string, string?];
  switch (k) {
    case 'heading': return String(s.ship.orderedHeading); case 'speed': return String(s.ship.orderedSpeed); case 'bus': return String(s.power.want[id as BusId]);
    case 'push': return s.power.push ? 'on' : 'off'; case 'lights': return s.ship.lights; case 'priority': return s.power.priority.join(' '); case 'door': return s.doors.find((d) => d.id === id)?.state ?? ''; default: return '';
  }
}
/** The order that puts a power line back to what it was, null for things that stay as they are. */
export function putBack(key: string, was: string): Order | null {
  const [k, id] = key.split(':') as [string, string?]; if (!was) return null;
  return k === 'bus' ? { type: 'power', bus: id as BusId, notches: Number(was) } : k === 'push' ? { type: 'push', on: was === 'on' } : k === 'lights' ? { type: 'lights', to: was as ShipLights } : null;
}
export const byRule = (id: number): OrderSource => ({ by: 'rule', ruleId: id });
