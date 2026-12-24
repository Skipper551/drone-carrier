/**
 * The words scenarios are written in. Conditions and actions are looked up by name so that a
 * scenario stays pure data, and each lists its arguments so the scenario editor can build forms.
 */
import { confidence, emit, reason, report } from '../../core/log.ts';
import { DEG, KN, TAU, bearing, hypot, shipToWorld, sin, cos } from '../../core/math.ts';
import { roll } from '../../core/rng.ts';
import { airborne, findDrone, onBoard } from '../../core/state.ts';
import type { AirgroupEntry, Act, Cond } from '../../data/scenario.ts';
import { makeDrone } from '../../create.ts';
import { orderActor, spawnActor, spawnRaid } from '../hostiles/api.ts';
import { landCheck, launchCheck } from '../flight/api.ts';
import { setWeather } from '../ship/api.ts';
import type { Actor, ActorKind, CompState, Drone, RuleDef, SimState } from '../../types.ts';
import { offerTasking } from './taskings.ts';
import { DIRECTOR } from '../../data/director.ts';
import { TRACK } from '../../data/sensors.ts';
import { bestTrackFor } from '../sensors/api.ts';
import { deckStrain, looseOnDeck } from '../deck/loose.ts';
import { seaMotion } from '../ship/motion.ts';

export type ArgType = 'number' | 'text' | 'tail' | 'type' | 'spot' | 'comp' | 'choice' | 'actor' | 'beat' | 'tasking' | 'flag' | 'area' | 'json';
export interface ArgSpec { name: string; type: ArgType; label: string; options?: string[]; optional?: boolean }
type Args = Record<string, unknown>;
interface CondDef { label: string; args: ArgSpec[]; test: (s: SimState, a: Args) => boolean }
interface ActDef { label: string; args: ArgSpec[]; run: (s: SimState, a: Args) => void }

const n = (a: Args, k: string, d = 0): number => (typeof a[k] === 'number' ? (a[k] as number) : d);
const t = (a: Args, k: string, d = ''): string => (typeof a[k] === 'string' ? (a[k] as string) : d);
const arg = (name: string, type: ArgType, label: string, extra: Partial<ArgSpec> = {}): ArgSpec => ({ name, type, label, ...extra });

export const byTail = (s: SimState, tail: string): Drone | null => s.drones.find((d) => d.tail === tail) ?? null;
export const keyed = (s: SimState, key: string): Actor | null => { const id = s.scenario.vars[`actor:${key}`]; return s.actors.find((a) => a.id === id) ?? null; };
export const comp = (s: SimState, id: string): CompState | null => s.comps.find((c) => c.id === id) ?? null;
export const beatTime = (s: SimState, id: string): number | null => { const v = s.scenario.vars[`beat:${id}`]; return typeof v === 'number' ? v : null; };

export const DRONE_STATES = ['airborne', 'aboard', 'on catapult', 'moving', 'charging', 'gone', 'on final', 'in stack', 'on strip', 'parked', 'on a charger', 'returning', 'launching', 'cleared', 'charging fast', 'on a mission', 'intercepting', 'in the air'] as const;
export function droneIs(d: Drone, what: string): boolean {
  switch (what) {
    case 'airborne': return airborne(d) && d.phase !== 'launch';
    case 'launching': return d.phase === 'launch';
    case 'aboard': return onBoard(d);
    case 'on catapult': return d.place.kind === 'spot' && (d.place.spot === 'C1' || d.place.spot === 'C2');
    case 'moving': return d.place.kind === 'tow';
    case 'charging': return d.chargeRate > 0;
    case 'gone': return d.place.kind === 'gone';
    case 'on final': return d.phase === 'final' || d.phase === 'rollout';
    case 'in stack': return d.phase === 'marshal';
    case 'on strip': return d.place.kind === 'strip';
    case 'parked': return d.place.kind === 'spot' && !['C1', 'C2', 'PAD', 'L1', 'L2'].includes(d.place.spot);
    case 'on a charger': return d.charge > 0 || d.chargeRate > 0;
    case 'cleared': return airborne(d) && d.cleared;
    case 'charging fast': return d.charge === 2;
    case 'on a mission': return d.mission !== null;
    case 'intercepting': return d.mission?.kind === 'intercept' && d.place.kind !== 'gone';
    case 'in the air': return airborne(d) || d.phase === 'launch';
    case 'returning': return airborne(d) && (d.phase === 'return' || d.phase === 'marshal' || d.phase === 'final');
    default: return false;
  }
}

export const CONDS: Record<string, CondDef> = {
  time: { label: 'the clock passes', args: [arg('t', 'number', 'seconds')], test: (s, a) => s.time >= n(a, 't') },
  since: { label: 'some time after a beat', args: [arg('beat', 'beat', 'beat'), arg('t', 'number', 'seconds')], test: (s, a) => { const b = beatTime(s, t(a, 'beat')); return b !== null && s.time >= b + n(a, 't'); } },
  not: { label: 'not', args: [arg('cond', 'json', 'condition')], test: (s, a) => !holds(s, a['cond'] as Cond) },
  any: { label: 'any of', args: [arg('conds', 'json', 'conditions')], test: (s, a) => (a['conds'] as Cond[]).some((c) => holds(s, c)) },
  var: { label: 'a variable is', args: [arg('name', 'text', 'name'), arg('value', 'text', 'value')], test: (s, a) => s.scenario.vars[t(a, 'name')] === a['value'] },
  atLeast: { label: 'a variable reaches', args: [arg('name', 'text', 'name'), arg('value', 'number', 'value')], test: (s, a) => Number(s.scenario.vars[t(a, 'name')] ?? 0) >= n(a, 'value') },
  drone: { label: 'a drone is', args: [arg('tail', 'tail', 'tail'), arg('state', 'choice', 'state', { options: [...DRONE_STATES] })], test: (s, a) => { const d = byTail(s, t(a, 'tail')); return !!d && droneIs(d, t(a, 'state')); } },
  someDrone: {
    label: 'some drones are', args: [arg('type', 'type', 'type', { optional: true }), arg('state', 'choice', 'state', { options: [...DRONE_STATES] }), arg('count', 'number', 'at least')],
    test: (s, a) => s.drones.filter((d) => (!a['type'] || d.type === a['type']) && droneIs(d, t(a, 'state'))).length >= n(a, 'count', 1),
  },
  sorties: { label: 'a drone has flown', args: [arg('tail', 'tail', 'tail'), arg('count', 'number', 'sorties')], test: (s, a) => (byTail(s, t(a, 'tail'))?.sorties ?? 0) >= n(a, 'count', 1) },
  battery: { label: 'battery of a drone', args: [arg('tail', 'tail', 'tail'), arg('below', 'number', 'below', { optional: true }), arg('above', 'number', 'above', { optional: true })], test: (s, a) => { const d = byTail(s, t(a, 'tail')); return !!d && d.battery < n(a, 'below', 9) && d.battery > n(a, 'above', -1); } },
  allAboard: { label: 'every drone is aboard and has stopped', args: [], test: (s) => s.drones.every((d) => !airborne(d) && d.phase === 'none') },
  lost: { label: 'drones lost', args: [arg('count', 'number', 'at least')], test: (s, a) => (s.stats['dronesLost'] ?? 0) >= n(a, 'count', 1) },
  stat: { label: 'a tally reaches', args: [arg('name', 'text', 'tally'), arg('value', 'number', 'value')], test: (s, a) => (s.stats[t(a, 'name')] ?? 0) >= n(a, 'value', 1) },
  odds: {
    label: 'odds are good', args: [arg('tail', 'tail', 'tail'), arg('for', 'choice', 'for', { options: ['launch', 'land'] }), arg('above', 'number', 'better than')],
    test: (s, a) => { const d = byTail(s, t(a, 'tail')); if (!d) return false; const c = a['for'] === 'land' ? landCheck(s, d.id) : launchCheck(s, d.id, d.place.kind === 'spot' && d.place.spot === 'C2' ? 'C2' : 'C1'); return c.odds.good >= n(a, 'above', 0.9); },
  },
  free: {
    label: 'nothing is in the way', args: [arg('tail', 'tail', 'tail'), arg('for', 'choice', 'for', { options: ['launch', 'land'] })],
    test: (s, a) => { const d = byTail(s, t(a, 'tail')); if (!d) return false; const c = a['for'] === 'land' ? landCheck(s, d.id) : launchCheck(s, d.id, d.place.kind === 'spot' && d.place.spot === 'C2' ? 'C2' : 'C1'); return c.blocked.length === 0; },
  },
  tasking: { label: 'a tasking is', args: [arg('key', 'tasking', 'tasking'), arg('status', 'choice', 'status', { options: ['offered', 'active', 'done', 'failed', 'declined'] })], test: (s, a) => s.taskings.some((k) => k.data['key'] === a['key'] && k.status === a['status']) },
  taskingsOver: { label: 'every tasking is settled', args: [], test: (s) => s.taskings.every((k) => k.status !== 'active' && k.status !== 'offered') },
  actorGone: { label: 'a vessel is destroyed', args: [arg('key', 'actor', 'vessel')], test: (s, a) => { const x = keyed(s, t(a, 'key')); return !!x && x.dead; } },
  actorNear: { label: 'a vessel is near', args: [arg('key', 'actor', 'vessel'), arg('r', 'number', 'metres')], test: (s, a) => { const x = keyed(s, t(a, 'key')); return !!x && !x.dead && hypot(x.pose.x - s.ship.x, x.pose.y - s.ship.y) < n(a, 'r'); } },
  seen: { label: 'a vessel has been recognised', args: [arg('key', 'actor', 'vessel')], test: (s, a) => { const x = keyed(s, t(a, 'key')), c = x && bestTrackFor(s, { kind: 'actor', id: x.id }); return !!x && !!c && c.confidence >= TRACK.sure && c.looks === x.kind; } },
  confidence: { label: 'fleet confidence below', args: [arg('below', 'number', 'below')], test: (s, a) => s.confidence <= n(a, 'below') },
  note: { label: 'the player has', args: [arg('what', 'text', 'done')], test: (s, a) => s.scenario.vars[`note:${t(a, 'what')}`] === true },
  power: { label: 'a bus gets', args: [arg('bus', 'text', 'bus'), arg('value', 'number', 'at least')], test: (s, a) => (s.power.got as Record<string, number>)[t(a, 'bus')]! >= n(a, 'value') },
  ship: {
    label: 'the ship', args: [arg('what', 'choice', 'value', { options: ['list', 'hull lost', 'speed', 'fire', 'water', 'pitching', 'strain on deck'] }), arg('above', 'number', 'above')],
    test: (s, a) => {
      const v = a['what'] === 'list' ? Math.abs(s.ship.list) / DEG : a['what'] === 'hull lost' ? 1 - s.ship.hull : a['what'] === 'speed' ? s.ship.speed / KN
        : a['what'] === 'pitching' ? seaMotion(s.env, s.ship.heading, s.ship.speed).pitch / DEG : a['what'] === 'strain on deck' ? (looseOnDeck(s).length ? deckStrain(s) : 0)
        : a['what'] === 'fire' ? Math.max(...s.comps.map((c) => c.fire)) : Math.max(...s.comps.map((c) => c.water));
      return v > n(a, 'above');
    },
  },
  compartment: { label: 'a compartment has', args: [arg('comp', 'comp', 'compartment'), arg('what', 'choice', 'of', { options: ['fire', 'smoke', 'water', 'damage'] }), arg('above', 'number', 'above')], test: (s, a) => { const c = comp(s, t(a, 'comp')); return !!c && (a['what'] === 'damage' ? 1 - c.health : (c as unknown as Record<string, number>)[t(a, 'what')]!) > n(a, 'above'); } },
  rules: { label: 'standing rules in use', args: [arg('count', 'number', 'at least')], test: (s, a) => s.rules.filter((r) => r.enabled).length >= n(a, 'count', 1) },
  lights: { label: 'the deck lights are', args: [arg('to', 'choice', 'to', { options: ['dark', 'landing', 'flood'] })], test: (s, a) => s.ship.lights === a['to'] },
  watched: { label: 'the ship has been seen lately', args: [arg('seconds', 'number', 'within seconds', { optional: true }), arg('by', 'text', 'by this kind', { optional: true })], test: (s, a) => s.enemy.seenAt !== null && s.time - s.enemy.seenAt < n(a, 'seconds', 5) && (!a['by'] || s.actors.some((x) => x.id === s.enemy.by && x.kind === a['by'])) },
  raidOver: { label: 'no hostile is coming any more', args: [], test: (s) => s.actors.every((x) => x.side !== 'hostile' || x.dead || x.orders.kind === 'leave' || x.kind === 'jamDrone' || x.kind === 'recon') && !s.projectiles.some((p) => p.side === 'hostile') },
  hostilesLeft: { label: 'hostiles left at most', args: [arg('count', 'number', 'at most')], test: (s, a) => s.actors.filter((x) => x.side === 'hostile' && !x.dead).length <= n(a, 'count') },
};

export function holds(s: SimState, c: Cond): boolean {
  const d = CONDS[c.is]; if (!d) throw new Error(`Unknown condition "${c.is}"`); return d.test(s, c);
}
export const allHold = (s: SimState, cs: Cond[]): boolean => cs.every((c) => holds(s, c));

/** Positions in scenarios are metres from the ship: north and east, or bearing (degrees) and range. */
export function place(s: SimState, a: Args): { x: number; y: number } {
  if (typeof a['range'] === 'number') {
    const b = n(a, 'bearing') * DEG + (a['relative'] ? s.ship.heading : 0);
    return { x: s.ship.x + sin(b) * n(a, 'range'), y: s.ship.y + cos(b) * n(a, 'range') };
  }
  return { x: n(a, 'x'), y: n(a, 'y') };
}

const PLACE: ArgSpec[] = [arg('bearing', 'number', 'bearing, degrees'), arg('range', 'number', 'range, metres'), arg('relative', 'flag', 'bearing from the bow', { optional: true })];

export const ACTS: Record<string, ActDef> = {
  say: { label: 'radio report', args: [arg('level', 'choice', 'tone', { options: ['info', 'good', 'warn', 'bad'] }), arg('from', 'text', 'from'), arg('text', 'text', 'words')], run: (s, a) => { report(s, t(a, 'level', 'info') as 'info', t(a, 'from', 'Fleet'), t(a, 'text')); } },
  tasking: {
    label: 'offer a tasking', args: [arg('key', 'text', 'key'), arg('kind', 'choice', 'kind', { options: ['identify', 'search', 'escort', 'intercept', 'rescue', 'strike', 'hunt', 'relay', 'deliver'] }), arg('title', 'text', 'title'), arg('brief', 'text', 'one line'), arg('target', 'actor', 'vessel', { optional: true }), arg('area', 'area', 'area', { optional: true }), arg('seconds', 'number', 'time allowed'), arg('need', 'number', 'amount', { optional: true }), arg('reward', 'number', 'confidence gained'), arg('penalty', 'number', 'confidence lost'), arg('auto', 'flag', 'starts at once', { optional: true })],
    run: (s, a) => { offerTasking(s, a); },
  },
  spawn: {
    label: 'a vessel or aircraft appears', args: [arg('key', 'text', 'key'), arg('kind', 'text', 'kind'), arg('side', 'choice', 'side', { options: ['neutral', 'friendly', 'hostile'] }), arg('name', 'text', 'name', { optional: true }), ...PLACE, arg('heading', 'number', 'course, degrees'), arg('speed', 'number', 'speed, knots'), arg('orders', 'text', 'orders', { optional: true }), arg('at', 'actor', 'towards', { optional: true }), arg('silent', 'flag', 'does not answer the radio', { optional: true }), arg('people', 'number', 'people to rescue', { optional: true }), arg('bait', 'flag', 'without a warhead', { optional: true }), arg('scatter', 'number', 'somewhere within, metres', { optional: true })],
    run: (s, a) => {
      const count = n(a, 'count', 1), b0 = n(a, 'bearing'), spread = n(a, 'spread', 0);
      for (let i = 0; i < count; i++) {
        const p = place(s, { ...a, bearing: b0 + (count > 1 ? (i / (count - 1) - 0.5) * spread : 0), range: a['range'] !== undefined ? n(a, 'range') + i * n(a, 'gap', 0) : undefined });
        // Somewhere in a circle, different for every seed, evenly spread over the area.
        if (a['scatter']) { const k = s.nextId, r = n(a, 'scatter') * Math.sqrt(roll(s.seed, 'director', k, 1)), b = roll(s.seed, 'director', k, 2) * TAU; p.x += sin(b) * r; p.y += cos(b) * r; }
        const goal = a['at'] ? keyed(s, t(a, 'at')) : null;
        const x = spawnActor(s, {
          kind: t(a, 'kind') as ActorKind, side: t(a, 'side', 'neutral') as Actor['side'], ...(a['name'] ? { name: t(a, 'name') } : {}), x: p.x, y: p.y, ...(a['z'] !== undefined ? { z: n(a, 'z') } : {}),
          heading: n(a, 'heading') * DEG, speed: n(a, 'speed') * KN,
          ...(a['silent'] ? { silent: true } : {}), ...(a['bait'] ? { bait: true } : {}), ...(a['people'] !== undefined ? { stores: { people: n(a, 'people') } } : {}),
          ...(a['orders'] ? { orders: { kind: t(a, 'orders'), x: goal?.pose.x ?? n(a, 'toX', p.x), y: goal?.pose.y ?? n(a, 'toY', p.y), target: goal?.id ?? null } } : {}),
        });
        if (a['key']) s.scenario.vars[`actor:${t(a, 'key')}${i ? i + 1 : ''}`] = x.id;
      }
    },
  },
  tip: { label: 'the other side looks for the ship in the wrong place', args: [...PLACE], run: (s, a) => { const p = place(s, a); s.enemy = { seenAt: s.time - 60, x: p.x, y: p.y, vx: 0, vy: 0, err: 2000, by: null }; } },
  retreat: { label: 'a hostile turns for home', args: [arg('key', 'actor', 'vessel')], run: (s, a) => { const x = keyed(s, t(a, 'key')); if (x && !x.dead) orderActor(x, 'leave'); } },
  raid: {
    label: 'a wave of hostiles comes', args: [arg('key', 'text', 'key'), arg('kind', 'text', 'kind'), arg('count', 'number', 'how many'), arg('bait', 'number', 'of them decoys', { optional: true }), arg('bearing', 'number', 'from, degrees'), arg('range', 'number', 'metres away'), arg('spread', 'number', 'metres apart', { optional: true })],
    run: (s, a) => { spawnRaid(s, { kind: t(a, 'kind', 'loiter') as ActorKind, count: n(a, 'count', 1), bearing: n(a, 'bearing') * DEG, range: n(a, 'range', 15000), spread: n(a, 'spread', 700), bait: n(a, 'bait') }).forEach((x, i) => { if (a['key']) s.scenario.vars[`actor:${t(a, 'key')}${i ? i + 1 : ''}`] = x.id; }); },
  },
  weather: { label: 'the weather changes', args: [arg('windFrom', 'number', 'wind from', { optional: true }), arg('windSpeed', 'number', 'wind, knots', { optional: true }), arg('seaState', 'number', 'waves, metres', { optional: true }), arg('rain', 'number', 'rain 0 to 1', { optional: true }), arg('fog', 'number', 'fog 0 to 1', { optional: true }), arg('over', 'number', 'over seconds')], run: (s, a) => { setWeather(s, a as Parameters<typeof setWeather>[1], n(a, 'over', 60)); } },
  damage: {
    label: 'a compartment is hurt', args: [arg('comp', 'comp', 'compartment'), arg('fire', 'number', 'fire 0 to 1', { optional: true }), arg('smoke', 'number', 'smoke 0 to 1', { optional: true }), arg('breach', 'number', 'hole 0 to 1', { optional: true }), arg('health', 'number', 'health left', { optional: true }), arg('text', 'text', 'report', { optional: true })],
    run: (s, a) => {
      const c = comp(s, t(a, 'comp')); if (!c) return;
      c.fire = Math.max(c.fire, n(a, 'fire')); c.smoke = Math.max(c.smoke, n(a, 'smoke')); c.breach = Math.max(c.breach, n(a, 'breach')); c.health = Math.min(c.health, n(a, 'health', 1));
      if (a['text']) report(s, 'bad', 'Damage control', t(a, 'text'), { ref: { kind: 'comp', id: c.id }, cause: { by: 'scenario' } });
      emit(s, c.fire > 0 ? 'fire' : 'flood', { kind: 'comp', id: c.id });
    },
  },
  drone: { label: 'a drone is changed', args: [arg('tail', 'tail', 'tail'), arg('battery', 'number', 'battery', { optional: true }), arg('hull', 'number', 'hull', { optional: true })], run: (s, a) => { const d = byTail(s, t(a, 'tail')); if (!d) return; if (a['battery'] !== undefined) d.battery = n(a, 'battery'); if (a['hull'] !== undefined) d.hull = n(a, 'hull'); } },
  arrive: {
    label: 'a drone comes in from the last watch', args: [arg('type', 'type', 'type'), arg('num', 'number', 'number'), ...PLACE, arg('battery', 'number', 'battery')],
    run: (s, a) => {
      const p = place(s, a), e: AirgroupEntry = { type: t(a, 'type') as AirgroupEntry['type'], num: n(a, 'num'), air: { x: p.x, y: p.y, phase: 'return' }, battery: n(a, 'battery', 0.5) };
      const d = makeDrone(s.nextId++, e); d.sorties = 1; s.drones.push(d);
    },
  },
  closeStrip: { label: 'the strip is closed for a while', args: [arg('seconds', 'number', 'seconds'), arg('text', 'text', 'why')], run: (s, a) => { s.deck.strip.closed = reason('closed', t(a, 'text', 'Strip closed')); s.scenario.vars['stripOpensAt'] = s.time + n(a, 'seconds', 30); s.deck.rev++; } },
  catapult: { label: 'a catapult breaks', args: [arg('id', 'choice', 'catapult', { options: ['C1', 'C2'] }), arg('health', 'number', 'health'), arg('wrecked', 'flag', 'for good', { optional: true })], run: (s, a) => { const c = s.deck.cats.find((x) => x.id === a['id']); if (c) { c.health = n(a, 'health'); if (a['wrecked']) c.wrecked = true; } s.deck.rev++; } },
  lift: { label: 'a lift breaks', args: [arg('id', 'choice', 'lift', { options: ['L1', 'L2'] }), arg('health', 'number', 'health')], run: (s, a) => { const c = s.deck.lifts.find((x) => x.id === a['id']); if (c) c.health = n(a, 'health'); s.deck.rev++; } },
  door: { label: 'a door is set', args: [arg('id', 'text', 'door'), arg('state', 'choice', 'state', { options: ['open', 'shut', 'sealed'] })], run: (s, a) => { const d = s.doors.find((x) => x.id === a['id']); if (d) { d.state = t(a, 'state', 'shut') as 'shut'; d.cause = { by: 'scenario' }; s.deck.rev++; } } },
  var: { label: 'set a variable', args: [arg('name', 'text', 'name'), arg('value', 'text', 'value')], run: (s, a) => { s.scenario.vars[t(a, 'name')] = a['value'] as string; } },
  confidence: { label: 'fleet confidence changes', args: [arg('delta', 'number', 'by'), arg('text', 'text', 'because')], run: (s, a) => { confidence(s, n(a, 'delta'), t(a, 'text')); } },
  offerRule: { label: 'suggest a standing rule', args: [arg('def', 'json', 'rule')], run: (s, a) => { s.scenario.vars['ruleOffer'] = JSON.stringify(a['def'] as RuleDef); report(s, 'info', 'First officer', 'That could be a standing rule.'); } },
  founder: {
    label: 'a vessel sinks and leaves rafts', args: [arg('key', 'actor', 'vessel'), arg('text', 'text', 'report', { optional: true })],
    // The same actor goes on as rafts, so drones on their way to her still know where to go.
    run: (s, a) => {
      const x = keyed(s, t(a, 'key')); if (!x || x.dead) return; const c = bestTrackFor(s, { kind: 'actor', id: x.id });
      if (a['text'] && (x.stores['people'] ?? 0) > 0) report(s, 'bad', x.name, t(a, 'text'), c ? { ref: { kind: 'contact', id: c.id } } : {});
      x.kind = 'survivors'; x.name = `${x.name} rafts`; x.speed = 0; x.orders = { kind: 'drift', x: x.pose.x, y: x.pose.y, target: null }; x.stores['cold'] = s.time + DIRECTOR.cold.first;
      if (c?.looks) { c.looks = 'survivors'; c.told.as = 'survivors'; } emit(s, 'flood', null, { x: x.pose.x, y: x.pose.y, frame: 'world' });
    },
  },
  narrow: {
    label: 'news about a search', args: [arg('key', 'tasking', 'tasking'), arg('r', 'number', 'radius left, metres')],
    run: (s, a) => {
      const k = s.taskings.find((x) => x.data['key'] === a['key'] && x.status === 'active'), x = k && s.actors.find((y) => y.id === k.target); if (!k || !x) return; const r = n(a, 'r', 1500), off = r * 0.7 * Math.sqrt(roll(s.seed, 'director', k.id, 3)), b = roll(s.seed, 'director', k.id, 4) * TAU;
      k.area = { x: x.pose.x + sin(b) * off, y: x.pose.y + cos(b) * off, r }; k.data['cells'] = '0'.repeat(DIRECTOR.searchCells * DIRECTOR.searchCells); k.progress = 0;
      const from = Math.round(bearing(s.ship.x, s.ship.y, k.area.x, k.area.y) / DEG) % 360, far = hypot(k.area.x - s.ship.x, k.area.y - s.ship.y);
      report(s, 'good', 'Coastguard', `We have her beacon, weak. ${String(from).padStart(3, '0')} from you, ${Math.round(far / 1000)} kilometres.`, { ref: { kind: 'tasking', id: k.id } });
    },
  },
  leave: { label: 'a vessel leaves', args: [arg('key', 'actor', 'vessel')], run: (s, a) => { const x = keyed(s, t(a, 'key')); if (x) s.actors = s.actors.filter((y) => y !== x); } },
};

export function perform(s: SimState, a: Act): void { const d = ACTS[a.do]; if (!d) throw new Error(`Unknown action "${a.do}"`); d.run(s, a); }

void findDrone; void shipToWorld;
