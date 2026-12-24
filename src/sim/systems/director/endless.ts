/** The endless watch: draws one happening after another, faster and harder as the pressure goes up. */
import { emit, report } from '../../core/log.ts';
import { DEG, clamp, clamp01, lerp } from '../../core/math.ts';
import { roll } from '../../core/rng.ts';
import { ENDLESS, HAPPENINGS, SHIPS, type Happening } from '../../data/endless.ts';
import type { Act } from '../../data/scenario.ts';
import type { DroneTypeId, SimState } from '../../types.ts';

type Rand = (from: number, to: number) => number;
/** What a happening does, and what follows once its tasking is done. */
interface Made { acts: Act[]; then?: string }

/** 0 at the start, then steadily up, see ENDLESS.perStep. */
export const pressure = (s: SimState): number => s.time / 60 / ENDLESS.perStep;
/** Share of the usual pace at which repairs go: everybody gets slower after the sixth step. */
export const weariness = (s: SimState): number => (s.scenario.vars['endless'] ? Math.max(ENDLESS.tiredFloor, 1 - ENDLESS.tired * Math.max(0, pressure(s) - ENDLESS.full)) : 1);

const alive = (s: SimState, type: string): boolean => s.drones.some((d) => d.type === type && d.place.kind !== 'gone' && d.place.kind !== 'wreck');
const deg = (rad: number): number => ((rad / DEG) % 360 + 360) % 360;

const MAKE: Record<string, (s: SimState, r: Rand, P: number, key: string, name: string) => Made> = {
  stranger(_s, r, P, key, name) {
    const b = r(0, 360), foe = P > 3 && r(0, 1) < 0.35, kind = foe ? 'raider' : (['trawler', 'yacht', 'freighter'] as const)[Math.floor(r(0, 2.99))]!;
    return { acts: [
      { do: 'spawn', key, kind, side: foe ? 'hostile' : 'neutral', ...(foe ? {} : { name }), bearing: b, range: r(6500, 9000), heading: b + 180 + r(-60, 60), speed: foe ? 9 : r(3, 8), silent: true },
      { do: 'tasking', key, kind: 'identify', title: 'Who is that?', brief: 'A vessel that does not answer the radio. Radar cannot tell what it is. Send somebody to look.', target: key, seconds: Math.round(lerp(400, 270, clamp01(P / 6))), reward: 8, penalty: 14 },
    ] };
  },
  missing(_s, r, P, key, name) {
    const b = r(0, 360), far = r(8000, 10500), kind = r(0, 1) < 0.6 ? 'trawler' : 'yacht', people = kind === 'yacht' ? Math.round(r(2, 5)) : Math.round(r(5, 9));
    return { then: P > 1.4 ? 'aboard' : undefined, acts: [
      { do: 'spawn', key, kind, side: 'neutral', name, bearing: b, range: far, scatter: 2600, heading: r(0, 360), speed: 0, orders: 'drift', silent: true, people },
      { do: 'tasking', key, kind: 'search', title: `${name} is overdue`, brief: `${people} aboard and no answer. She was last heard of in this circle.`, target: key, area: { bearing: b, range: far, r: 3200 }, seconds: 480, reward: 10, penalty: 16 },
    ] };
  },
  parts(_s, r, _P, key, name) {
    const b = r(0, 360), kind = r(0, 1) < 0.5 ? 'freighter' : 'liner';
    return { acts: [
      { do: 'spawn', key, kind, side: 'neutral', name, bearing: b, range: r(5500, 8000), heading: r(0, 360), speed: 4 },
      { do: 'tasking', key, kind: 'deliver', title: `Pump for the ${name}`, brief: 'Her bilge pump has failed and we have one that fits. A heavy lifter can carry it over.', target: key, seconds: 540, reward: 9, penalty: 12 },
    ] };
  },
  escort(s, r, P, key, name) {
    // She runs before the wind, and that is the one course that does not suit the deck.
    const down = deg(s.env.windFrom) + 180 + r(-25, 25);
    return { acts: [
      { do: 'spawn', key, kind: 'freighter', side: 'friendly', name, bearing: down + r(-50, 50), range: 2400, heading: down, speed: 13 },
      { do: 'tasking', key, kind: 'escort', title: `Stay with the ${name}`, brief: 'She carries fuel for the whole coast and goes downwind. Keep within three kilometres of her, or have a drone fly along.', target: key, seconds: 330, reward: 10, penalty: 14 },
      ...(P > 3 ? [{ do: 'raid', key: `${key}x`, kind: 'loiter', count: 2, bearing: down + r(-60, 60), range: 15500, spread: 800 }] : []),
    ] };
  },
  runaway(_s, r, P, key, name) {
    const b = r(0, 360), side = r(0, 1) < 0.5 ? -1 : 1;
    return { acts: [
      { do: 'spawn', key: `${key}v`, kind: 'freighter', side: 'neutral', name, bearing: b, range: 5500, heading: b + 90, speed: 10 },
      { do: 'spawn', key, kind: 'surveyDrone', side: 'hostile', name: 'runaway survey drone', bearing: b + side * r(35, 60), range: 14500, z: 200, heading: b, speed: Math.round(lerp(68, 90, clamp01(P / 6))), orders: 'collide', at: `${key}v` },
      { do: 'tasking', key, kind: 'intercept', title: 'Runaway drone', brief: `A survey drone is out of control and flying at the ${name}. Shoot it down before it gets there.`, target: key, seconds: 240, reward: 12, penalty: 22 },
    ] };
  },
  patient(_s, r, P, key, name) {
    return { acts: [
      { do: 'spawn', key, kind: 'liner', side: 'neutral', name, bearing: r(0, 360), range: r(5000, 8500), heading: r(0, 360), speed: 6, people: 1 },
      { do: 'tasking', key, kind: 'rescue', title: 'Sick passenger', brief: `The liner ${name} has somebody with a failing heart who needs our sickbay. Only a lifter with the hoist can do that.`, target: key, seconds: Math.round(lerp(480, 390, clamp01(P / 6))), need: 1, reward: 12, penalty: 14, auto: false },
    ] };
  },
  fault(s, r) {
    const pick = Math.floor(r(0, 5.99)), cat = r(0, 1) < 0.5 ? 'C1' : 'C2', lift = r(0, 1) < 0.5 ? 'L1' : 'L2', whole = s.deck.cats.every((c) => c.health > 0.6) && s.deck.lifts.every((l) => l.health > 0.6);
    if (pick < 2 && whole) return { acts: [pick === 0 ? { do: 'catapult', id: cat, health: 0.15 } : { do: 'lift', id: lift, health: 0.15 }, { do: 'say', level: 'bad', from: 'Deck', text: pick === 0 ? `Catapult ${cat[1]} has lost pressure. A repair team can bring it back.` : `Lift ${lift[1]} has stripped a gear. It crawls until somebody repairs it.` }] };
    const [comp, text] = ([['ENP', 'An oil line has burst in the port engine room and caught fire.'], ['CHG', 'A battery has caught fire in the charger room.'], ['WKS', 'Something is burning in the workshop.'], ['QTR', 'There is a fire in the crew quarters.']] as const)[(pick + 2) % 4]!;
    if (pick === 5) return { acts: [{ do: 'damage', comp: 'PMP', breach: 0.012, health: 0.8, text: 'A sea valve has cracked. The pump room is taking water.' }] };
    return { acts: [{ do: 'damage', comp, fire: 0.3, smoke: 0.25, health: 0.85, text }] };
  },
  raid(_s, r, P, key) {
    const count = Math.round(clamp(2 + (P - 2.6) * 1.1, 2, 9)), b = r(0, 360), two = P > 5 && count > 4, kind = P > 3.6 && r(0, 1) < 0.25 ? 'bomber' : 'loiter';
    if (kind === 'bomber') return { acts: [{ do: 'raid', key, kind, count: P > 6 ? 2 : 1, bearing: b, range: 25000, spread: 1500 }, warn(b, 'A bomber is on its way to you', 'It lets go of its missiles a good way out, so meet it early.')] };
    return { acts: [
      { do: 'raid', key, kind, count: two ? Math.ceil(count / 2) : count, bait: P > 4 ? Math.floor(count / 4) : 0, bearing: b, range: 15500, spread: 850 },
      ...(two ? [{ do: 'raid', key: `${key}b`, kind, count: Math.floor(count / 2), bearing: b + r(70, 130), range: 16500, spread: 850 }] : []),
      warn(b, `${count === 2 ? 'Two' : String(count)} hostile drones are on their way to you`, two ? 'They come in two groups, less than five minutes.' : 'Less than five minutes.'),
    ] };
  },
  submarine(s, r, P, key) {
    // Ahead of the ship, where she is going anyway. Turning away buys time and costs the wind.
    const b = deg(s.ship.heading) + r(-45, 45), range = r(5200, 6400);
    return { acts: [
      { do: 'spawn', key, kind: 'submarine', side: 'hostile', bearing: b, range, scatter: 900, heading: b + 180, speed: 3, silent: true },
      { do: 'tasking', key, kind: 'hunt', title: 'Something under water', brief: 'A ferry has seen a periscope in this circle. The submarine hunter can lay buoys there and chase it off. It hears us better the faster we go.', target: key, area: { bearing: b, range, r: 2600 }, seconds: Math.round(lerp(540, 420, clamp01((P - 2) / 5))), reward: 14, penalty: 14 },
    ] };
  },
  jammed(s, r, P, key, name) {
    const b = r(0, 360), raid = MAKE['raid']!(s, r, Math.min(P, 7) - 1.2, key, name).acts;
    return { acts: [{ do: 'spawn', key: `${key}j`, kind: 'jamDrone', side: 'hostile', bearing: b, range: 22000, heading: b + 180, speed: 97 }, ...raid, { do: 'say', level: 'bad', from: 'Fleet', text: 'Something is coming with them that jams radio and radar.' }] };
  },
  sinking(_s, r, P, key, name) {
    const people = Math.round(r(6, 8)), kind = 'trawler';
    return { then: 'rafts', acts: [
      { do: 'spawn', key, kind, side: 'neutral', name, bearing: r(0, 360), range: r(5500, 9000), heading: r(0, 360), speed: 0, orders: 'drift', people },
      { do: 'tasking', key, kind: 'rescue', title: `Mayday, ${name}`, brief: `${people} people on a vessel that is going down. She has about ${P > 5 ? 'four' : 'five'} minutes. Get ${Math.ceil(people * 0.7)} of them off.`, target: key, seconds: 0, need: Math.ceil(people * 0.7), reward: 16, penalty: 20 },
    ] };
  },
  veer(s, r) { return { acts: [{ do: 'weather', windFrom: deg(s.env.windFromTarget) + (r(0, 1) < 0.5 ? -1 : 1) * r(35, 70), windSpeed: r(11, 20), seaState: r(0.7, 1.6), rain: 0, fog: 0, over: 90 }] }; },
  front(s, r, P) {
    const kn = Math.round(lerp(25, 34, clamp01((P - 3) / 4)) + r(-2, 2));
    return { acts: [{ do: 'weather', windFrom: deg(s.env.windFromTarget) + r(50, 110), windSpeed: kn, seaState: Math.round(kn / 1.05) / 10, rain: r(0.4, 0.9), fog: 0, over: 100 }, { do: 'say', level: 'warn', from: 'Weather', text: 'A front is going through. The wind goes round and rises within two minutes, the waves take longer.' }] };
  },
  fog(_s, r) { return { acts: [{ do: 'weather', windSpeed: r(6, 11), seaState: 0.7, fog: r(0.5, 0.8), rain: 0, over: 90 }, { do: 'say', level: 'warn', from: 'Weather', text: 'A fog bank is coming in and the wind drops. Eyes and cameras will not see far, and the wires will need speed from you.' }] }; },
  corvette(_s, r, _P, key) {
    const b = r(0, 360);
    return { acts: [
      { do: 'spawn', key, kind: 'corvette', side: 'hostile', bearing: b, range: 21500, heading: b + 180, speed: 26 },
      { do: 'tasking', key, kind: 'strike', title: 'Hostile corvette', brief: 'She has missiles and she is looking for you. A strike drone can drive her off before she is in range.', target: key, seconds: 0, reward: 14, penalty: 10 },
    ] };
  },
};
const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
function warn(b: number, what: string, more: string): Act { return { do: 'say', level: 'bad', from: 'Fleet', text: `${what}, from the ${POINTS[Math.round((((b % 360) + 360) % 360) / 45) % 8]!}. ${more}` }; }

/** Which happenings may come now. */
export function possible(s: SimState, P: number, last: string): Happening[] {
  const busy = (kind: string, most: number): boolean => s.taskings.filter((k) => k.kind === kind && k.status === 'active').length >= most, foes = s.actors.filter((a) => a.side === 'hostile' && !a.dead && a.orders.kind !== 'leave').length;
  return HAPPENINGS.filter((h) => h.from <= P && h.family !== last && (!h.needs || h.needs.some((t) => alive(s, t))) && !(h.family === 'people' && busy('rescue', P > 5 ? 2 : 1)) && !(h.id === 'escort' && busy('escort', 1)) && !(h.id === 'missing' && busy('search', 1)) && !(h.id === 'corvette' && s.actors.some((a) => a.kind === 'corvette' && !a.dead && a.orders.kind !== 'leave')) && !(h.family === 'air' && foes > 9));
}

export function runEndless(s: SimState, perform: (s: SimState, a: Act) => void): void {
  const v = s.scenario.vars, P = pressure(s); v['endless'] = true; follow(s, perform); if (s.scenario.offer && s.time > s.scenario.offer.until) choose(s, s.scenario.offer.options[0]!.id, perform);
  const next = Number(v['endless:next'] ?? ENDLESS.first); if (s.time < next) return;
  const n = Number(v['endless:n'] ?? 0) + 1; v['endless:n'] = n; let k = 0; const r: Rand = (a, b) => a + roll(s.seed, 'director', 9000 + n, k++) * (b - a), quiet = Number(v['endless:lull'] ?? ENDLESS.lullEvery);
  if (s.time >= quiet) { v['endless:lull'] = quiet + ENDLESS.lullEvery; v['endless:next'] = s.time + ENDLESS.lull; offer(s, r); return; }
  const gap = lerp(ENDLESS.gap, ENDLESS.gapFull, clamp01(P / ENDLESS.full)); v['endless:next'] = s.time + (n === 1 ? ENDLESS.second : gap * r(0.85, 1.15));
  // Two at once when the pressure is at its highest.
  for (let i = 0; i < (P >= ENDLESS.full && n % 2 === 0 ? 2 : 1); i++) {
    const list = possible(s, P, String(v['endless:last'] ?? '')); if (!list.length) return; let pick = r(0, list.reduce((a, h) => a + h.weight, 0)), h = list[0]!; for (const x of list) { h = x; pick -= x.weight; if (pick <= 0) break; }
    const key = `e${n}${i ? 'b' : ''}`, made = MAKE[h.id]!(s, r, P, key, shipName(s, n)); v['endless:last'] = h.family; s.scenario.fired.push(`${h.id}@${Math.round(s.time)}`);
    if (h.family === 'weather' || h.family === 'fault') v['endless:next'] = s.time + (Number(v['endless:next']) - s.time) * ENDLESS.aside;
    for (const a of made.acts) perform(s, a); if (made.then) v[`follow:${key}`] = made.then; if (made.then === 'rafts') v[`sinks:${key}`] = s.time + (P > 5 ? 240 : 300);
  }
}

/** A name nobody out there has at the moment. */
function shipName(s: SimState, n: number): string {
  const from = Math.floor(roll(s.seed, 'director', 8999, 0) * SHIPS.length) + n * 5; for (let i = 0; i < SHIPS.length; i++) { const name = SHIPS[(from + i) % SHIPS.length]!; if (!s.actors.some((a) => !a.dead && a.name.startsWith(name))) return name; } return SHIPS[from % SHIPS.length]!;
}

/** Finding a boat with people in trouble leads to fetching them. A vessel that goes down leaves rafts. */
function follow(s: SimState, perform: (s: SimState, a: Act) => void): void {
  const v = s.scenario.vars;
  for (const name of Object.keys(v)) {
    if (name.startsWith('sinks:') && s.time >= Number(v[name])) { delete v[name]; perform(s, { do: 'founder', key: name.slice(6), text: 'She is going down. We are in the rafts.' }); continue; }
    if (!name.startsWith('follow:') || v[name] !== 'aboard') continue; const key = name.slice(7), k = s.taskings.find((x) => x.data['key'] === key); if (!k || k.status === 'active') continue;
    delete v[name]; if (k.status !== 'done') continue; const a = s.actors.find((x) => x.id === k.target), people = a?.stores['people'] ?? 0; if (!a || a.dead || !people || !alive(s, 'lifter')) continue;
    perform(s, { do: 'tasking', key: `${key}r`, kind: 'rescue', title: `Bring them in, ${a.name}`, brief: `Her engine is gone and she is taking water. ${people} aboard. Send a lifter.`, target: key, seconds: 420, need: Math.max(1, Math.ceil(people * 0.7)), reward: 14, penalty: 15 });
  }
}

const WORTH: DroneTypeId[] = ['interceptor', 'lifter', 'scout', 'strike', 'relay'];
const NAME: Partial<Record<DroneTypeId, string>> = { interceptor: 'An interceptor', lifter: 'A heavy lifter', scout: 'A scout', strike: 'A strike drone', relay: 'A relay' };
/** A quiet stretch, and one wish. */
function offer(s: SimState, r: Rand): void {
  const START: Partial<Record<DroneTypeId, number>> = { interceptor: 3, lifter: 2, scout: 2, strike: 1, relay: 1 }, short = WORTH.map((t) => ({ t, n: START[t]! - s.drones.filter((d) => d.type === t && d.place.kind !== 'gone' && d.place.kind !== 'wreck').length })).sort((a, b) => b.n - a.n)[0]!, type = short.n > 0 ? short.t : r(0, 1) < 0.6 ? 'interceptor' : 'scout';
  s.scenario.offer = { id: s.nextId++, title: 'A quiet stretch', text: 'No new calls for ninety seconds. The fleet can spare you one thing.', until: s.time + ENDLESS.choose, options: [
    { id: `air:${type}`, label: NAME[type]!, note: short.n > 0 ? 'In place of one you lost' : 'One more than you came with' },
    { id: 'repair', label: 'A repair party', note: 'Catapults, lifts and airframes back in order' },
    { id: 'rest', label: 'A relief crew', note: 'Everybody rested, the wounded taken off' },
  ] };
  report(s, 'good', 'Fleet', 'Quiet for a moment. We can spare you one thing: an airframe, a repair party or a relief crew.'); emit(s, 'tasking', null);
}

/** Take one of the things on offer. False when it is not on offer. */
export function choose(s: SimState, id: string, perform: (s: SimState, a: Act) => void): boolean {
  const o = s.scenario.offer, pick = o?.options.find((x) => x.id === id); if (!o || !pick) return false; s.scenario.offer = null; const [what, type] = id.split(':') as [string, DroneTypeId?];
  if (what === 'air') {
    const num = Math.max(...s.drones.filter((d) => d.type === type).map((d) => Number(d.tail.slice(2))), 0) + 1, b = deg(s.env.windFrom) + 180;
    perform(s, { do: 'arrive', type, num, bearing: b, range: 4200, battery: 0.6 }); report(s, 'good', 'Air', `${s.drones.at(-1)!.tail} is coming over from the fleet. It is yours.`, { ref: { kind: 'drone', id: s.drones.at(-1)!.id } });
  } else if (what === 'repair') {
    for (const c of s.deck.cats) if (!c.wrecked) c.health = Math.max(c.health, 1); for (const l of s.deck.lifts) l.health = 1; for (const x of s.deck.bots) x.health = 1;
    for (const d of s.drones) if (d.place.kind === 'spot') { d.hull = Math.max(d.hull, 0.9); d.wear = Math.min(d.wear, 0.15); } s.deck.rev++; report(s, 'good', 'Workshop', 'The repair party has been through. Everything on deck works again.');
  } else {
    for (const t of s.teams) { t.fatigue = 0; for (const m of t.members) if (m.state !== 'dead') { m.state = 'fit'; m.hurtAt = m.left = null; m.care = 'team'; } } report(s, 'good', 'Bridge', 'The relief crew is aboard. Everybody has slept, the wounded are on their way home.');
  }
  return true;
}

/** Points for the watch as a whole, on top of those for the taskings. */
export function endlessScore(s: SimState): number {
  const S = ENDLESS.score, kept = s.drones.filter((d) => d.place.kind !== 'gone' && d.place.kind !== 'wreck').length, crew = s.teams.reduce((n, t) => n + t.members.filter((m) => m.state !== 'dead').length, 0), all = s.teams.reduce((n, t) => n + t.members.length, 0);
  return Math.round(s.time / 60 * S.minute + kept * S.airframe + Math.max(0, crew - all * 0.5) * S.crew);
}
