import { SWARM } from '../../data/missions.ts';
import { confidence, emit, report } from '../../core/log.ts';
import { DEG, cos, hypot, sin } from '../../core/math.ts';
import { airborne } from '../../core/state.ts';
import { ACTORS } from '../../data/actors.ts';
import { DIRECTOR } from '../../data/director.ts';
import { bestTrackFor, cueContact, looksName, seer } from '../sensors/api.ts';
import { secondsToCollision } from '../hostiles/api.ts';
import { TRACK } from '../../data/sensors.ts';
import type { Actor, Drone, SimState, Tasking } from '../../types.ts';

type Args = Record<string, unknown>;
const num = (a: Args, k: string, d: number): number => (typeof a[k] === 'number' ? (a[k] as number) : d);

/** Put a tasking in front of the player. */
export function offerTasking(s: SimState, a: Args): Tasking {
  const kind = String(a['kind']), actorId = a['target'] ? s.scenario.vars[`actor:${String(a['target'])}`] : null;
  const actor = s.actors.find((x) => x.id === actorId) ?? null;
  const area = a['area'] as { bearing?: number; range?: number; x?: number; y?: number; r: number } | undefined;
  let spot: Tasking['area'] = null;
  if (area) {
    const b = (area.bearing ?? 0) * DEG;
    spot = area.range !== undefined ? { x: s.ship.x + sin(b) * area.range, y: s.ship.y + cos(b) * area.range, r: area.r } : { x: area.x ?? 0, y: area.y ?? 0, r: area.r };
  } else if (actor) spot = { x: actor.pose.x, y: actor.pose.y, r: 1500 };
  const seconds = num(a, 'seconds', 0);
  const k: Tasking = {
    id: s.nextId++, kind, title: String(a['title'] ?? kind), brief: String(a['brief'] ?? ''), status: a['auto'] === false ? 'offered' : 'active',
    issuedAt: s.time, deadline: seconds > 0 ? s.time + seconds : null, area: spot, target: actor?.id ?? null,
    progress: 0, need: num(a, 'need', defaultNeed(kind)), reward: num(a, 'reward', 8), penalty: num(a, 'penalty', 15),
    data: { key: String(a['key'] ?? `t${s.nextId}`), ...(kind === 'search' ? { cells: '0'.repeat(DIRECTOR.searchCells * DIRECTOR.searchCells) } : {}) },
  };
  if (actor) guide(s, k, actor);
  // Something on its way to hit something sets its own deadline, so the clock on the table is the real one.
  const due = actor ? secondsToCollision(s, actor) : null; if (due !== null) k.deadline = s.time + due + 2;
  s.taskings.push(k); emit(s, 'tasking', { kind: 'tasking', id: k.id });
  report(s, 'info', 'Fleet', `${titled(k)} ${k.brief}`, { ref: { kind: 'tasking', id: k.id } });
  return k;
}
/** Kinds where the other side of the radio keeps telling us where to go. */
const CUED = ['intercept', 'escort', 'rescue', 'deliver'];
/** Tie a tasking to the track the player can click. A place to send a drone to comes with the order, unless finding it is the job. */
function guide(s: SimState, k: Tasking, a: Actor): void {
  const c = CUED.includes(k.kind) && k.data['cue'] !== false ? cueContact(s, a, true) : bestTrackFor(s, { kind: 'actor', id: a.id });
  if (c) { k.data['contact'] = c.id; if (k.kind !== 'escort') k.area = { x: c.x, y: c.y, r: Math.max(800, c.err) }; } else delete k.data['contact'];
}
function defaultNeed(kind: string): number { return DIRECTOR.need[kind] ?? 1; }

/** The title as a sentence of its own: "Who is that?" keeps its question mark, others get a full stop. */
const titled = (k: Tasking): string => (/[.?!]$/.test(k.title) ? k.title : `${k.title}.`);
const sentence = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
export function settle(s: SimState, k: Tasking, done: boolean, why: string): void {
  if (k.status !== 'active' && k.status !== 'offered') return;
  k.status = done ? 'done' : 'failed'; k.data['settledAt'] = s.time;
  const id = report(s, done ? 'good' : 'bad', 'Fleet', `${titled(k)} ${sentence(why)}`, { ref: { kind: 'tasking', id: k.id } });
  k.data['report'] = id;
  confidence(s, done ? k.reward : -k.penalty, `${titled(k)} ${sentence(why)}`);
  s.stats[done ? 'taskingsDone' : 'taskingsFailed'] = (s.stats[done ? 'taskingsDone' : 'taskingsFailed'] ?? 0) + 1;
  if (done) s.score += k.reward * 10;
  emit(s, done ? 'taskDone' : 'taskFail', { kind: 'tasking', id: k.id });
}

const people = (n: number): string => (n === 1 ? 'One person' : `${n} people`);
/** Over when enough are safe, when nobody is left to fetch, or when time is up. People already in the air still count. */
function rescue(s: SimState, k: Tasking, a: Actor | null): void {
  if (k.progress >= k.need) { settle(s, k, true, k.need === 1 ? 'safe aboard.' : `${people(k.progress)} safe aboard.`); return; }
  const flying = s.drones.some((d) => (d.stores['people'] ?? 0) > 0 && d.stores['from'] === k.target && d.place.kind !== 'gone' && d.place.kind !== 'wreck'), left = a && !a.dead ? a.stores['people'] ?? 0 : 0;
  k.data['left'] = left; if (flying) return;
  if (left === 0) settle(s, k, false, k.progress ? `${people(k.progress)} safe, ${k.need} were asked for.` : 'nobody left to save.');
  else if (k.deadline !== null && s.time > k.deadline) settle(s, k, false, `out of time. ${people(k.progress)} safe, ${left} left behind.`);
}
/** People in rafts do not last. One after another, the cold takes them. */
export function chill(s: SimState): void {
  for (const a of s.actors) {
    const at = a.stores['cold'], n = a.stores['people'] ?? 0; if (at === undefined || n <= 0 || s.time < at) continue;
    a.stores['people'] = n - 1; a.stores['cold'] = s.time + DIRECTOR.cold.each; s.stats['drowned'] = (s.stats['drowned'] ?? 0) + 1;
    const c = bestTrackFor(s, { kind: 'actor', id: a.id }); report(s, 'bad', a.name, n === 1 ? 'No answer from the rafts any more.' : `We have lost another one to the cold. ${n - 1} left.`, c ? { ref: { kind: 'contact', id: c.id } } : {});
    confidence(s, DIRECTOR.confidence.leftBehind, 'someone died in the rafts');
  }
}

/** How far to each side it covers while searching. Many small cameras side by side see a wide strip. */
const sightOf = (d: Drone): number => (d.type === 'swarm' && d.loadout === 'eyes' ? SWARM.sight * Math.sqrt(d.units / SWARM.units) : DIRECTOR.searchSight[d.type] ?? 1200);
const linked = (d: Drone): boolean => airborne(d) && d.link !== 'lost' && d.phase !== 'launch';
const target = (s: SimState, k: Tasking): Actor | null => s.actors.find((a) => a.id === k.target) ?? null;

/** Move every open tasking along. Called twice a second with the time that passed. */
export function runTaskings(s: SimState, dt: number): void {
  for (const k of s.taskings) {
    if (k.status !== 'active') { if (k.status === 'offered' && k.deadline !== null && s.time > k.deadline) settle(s, k, false, 'nobody answered.'); continue; }
    const a = target(s, k);
    switch (k.kind) {
      case 'identify': {
        if (!a || a.dead) { settle(s, k, false, 'the contact is gone.'); break; }
        // Settled by somebody recognising it, whoever that is, and the report says who.
        const c = bestTrackFor(s, { kind: 'actor', id: a.id }); guide(s, k, a);
        if (c) { k.progress = Math.max(k.progress, k.need * Math.min(1, c.confidence / TRACK.sure)); if (c.confidence >= TRACK.sure && c.looks === a.kind) settle(s, k, true, `${seer(s, c)} ${c.how === 'eyes' ? 'have' : 'has'} seen it: ${looksName(a.kind, true)}${a.name === ACTORS[a.kind].name ? '' : `, the ${a.name}`}.`); }
        break;
      }
      case 'search': {
        const N = DIRECTOR.searchCells, c = k.area!, cells = String(k.data['cells']).split('');
        for (const d of s.drones) if (linked(d)) for (let i = 0; i < cells.length; i++) {
          if (cells[i] === '1') continue;
          const x = c.x + ((i % N) / (N - 1) - 0.5) * 2 * c.r, y = c.y + (Math.floor(i / N) / (N - 1) - 0.5) * 2 * c.r;
          if (hypot(x - c.x, y - c.y) > c.r * 1.05 || hypot(x - d.pose.x, y - d.pose.y) < sightOf(d)) cells[i] = '1';
        }
        k.data['cells'] = cells.join(''); k.progress = cells.filter((z) => z === '1').length / cells.length;
        // A blip on the radar is not a find. Somebody has to recognise her.
        const c2 = a && !a.dead ? bestTrackFor(s, { kind: 'actor', id: a.id }) : null;
        if (a && c2 && c2.confidence >= TRACK.sure && c2.looks === a.kind) settle(s, k, true, `${seer(s, c2)} ${c2.how === 'eyes' ? 'have' : 'has'} found the ${a.name}.`);
        else if (!a && k.progress >= 0.98) settle(s, k, true, 'area searched.');
        break;
      }
      case 'escort': {
        if (!a || a.dead) { settle(s, k, false, 'she was lost.'); break; }
        k.area = { x: a.pose.x, y: a.pose.y, r: k.need };
        guide(s, k, a); const covered = hypot(a.pose.x - s.ship.x, a.pose.y - s.ship.y) < k.need || s.drones.some((d) => linked(d) && d.mission?.kind === 'escort' && hypot(d.pose.x - a.pose.x, d.pose.y - a.pose.y) < 2500);
        const away = covered ? 0 : Number(k.data['away'] ?? 0) + dt; k.data['away'] = away; k.data['covered'] = covered;
        k.progress = k.deadline !== null ? 1 - (k.deadline - s.time) / Math.max(1, k.deadline - k.issuedAt) : 0;
        if (away > DIRECTOR.escortAlone) settle(s, k, false, 'she was left alone too long.');
        else if (k.deadline !== null && s.time >= k.deadline) settle(s, k, true, 'she is clear.');
        break;
      }
      case 'intercept': case 'strike': case 'hunt': {
        // Gone because it got through is not the same as gone because we stopped it.
        if (a?.stores.struck) { settle(s, k, false, 'it got through.'); break; }
        if (k.kind !== 'intercept' && a && !a.dead && a.orders.kind === 'leave') { settle(s, k, true, 'driven off.'); break; }
        if (!a || a.dead) { settle(s, k, true, k.kind === 'intercept' ? 'threat down.' : 'target destroyed.'); break; }
        guide(s, k, a);
        break;
      }
      case 'relay': {
        const c = k.area!; if (s.drones.some((d) => d.type === 'relay' && linked(d) && hypot(d.pose.x - c.x, d.pose.y - c.y) < c.r)) k.progress += dt;
        if (k.progress >= k.need) settle(s, k, true, 'link held.');
        break;
      }
      // Rescue and delivery count what the lifters bring home, see systems/flight.
      case 'rescue': case 'deliver': {
        if (a && !a.dead) guide(s, k, a);
        k.progress = Number(s.scenario.vars[`${k.kind}:${String(k.data['key'])}`] ?? 0);
        if (k.kind === 'rescue') { rescue(s, k, a); break; }
        if (k.progress >= k.need) settle(s, k, true, 'delivered.');
        break;
      }
    }
    if (k.status === 'active' && k.deadline !== null && s.time > k.deadline && k.kind !== 'escort' && k.kind !== 'rescue') settle(s, k, false, 'out of time.');
  }
}
