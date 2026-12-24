/** Random full decks and random orders, legal and not, with every step checked. */
import { AIRFRAMES } from '../src/sim/data/airframes.ts';
import { SPOTS } from '../src/sim/data/layout.ts';
import { roll } from '../src/sim/core/rng.ts';
import { applyOrder, checkInvariants, hashState, q, step, type Drone, type DroneTypeId, type Order, type SimState } from '../src/sim/index.ts';
import { at, deck, describe as tell, spotOf } from './deck-kit.ts';

const SMALL = (Object.keys(AIRFRAMES) as DroneTypeId[]).filter((t) => !AIRFRAMES[t].big);
export interface FuzzResult { orders: number; refused: number; moves: number; finished: number; stuck: string[]; problems: string[]; slowest: number }

/** No single trip may take longer than this, waiting on a lift and turning back included. */
export const TOO_LONG = 320;

export function dice(seed: number): (n: number) => number { let k = 0; return (n) => Math.floor(roll(seed, 'misc', 77, k++) * n); }

export function randomDeck(seed: number, fill: number): SimState {
  const d = dice(seed), xs = [];
  for (const sp of SPOTS) {
    if (sp.kind === 'lift' || d(100) >= fill) continue;
    const big = (sp.kind === 'heavy' || sp.kind === 'pad') && d(3) > 0, type = big ? 'lifter' : SMALL[d(SMALL.length)]!;
    xs.push(at(sp.id, type, { battery: d(100) / 100, hull: 0.4 + d(60) / 100 }));
  }
  const s = deck(...xs); s.seed = seed; return s;
}

export function randomOrder(s: SimState, d: (n: number) => number): Order {
  const x = s.drones[d(s.drones.length)]!, spot = SPOTS[d(SPOTS.length)]!.id;
  const r = d(100);
  if (r < 62) return { type: 'move', drone: x.id, to: spot, ...(d(6) === 0 ? { via: d(2) ? 'L1' : 'L2' } : {}) };
  if (r < 72) return { type: 'cancel', drone: x.id };
  if (r < 80) return { type: 'liftSend', lift: d(2) ? 'L1' : 'L2', level: d(2) as 0 | 1 };
  if (r < 86) return { type: 'fold', drone: x.id, folded: d(2) === 0 };
  if (r < 89) return { type: 'lash', drone: x.id, on: d(2) === 0 };
  if (r < 92) return { type: 'charge', drone: x.id, rate: d(3) as 0 | 1 | 2 };
  if (r < 94) return { type: 'repair', drone: x.id };
  if (r < 96) return { type: 'loadout', drone: x.id, loadout: AIRFRAMES[x.type].loadouts[d(AIRFRAMES[x.type].loadouts.length)]!.id };
  if (r < 97) return { type: 'cancelJob', drone: x.id };
  if (r < 99) return { type: 'plan', drone: x.id, plan: [{ do: 'goto', to: spot, via: null }, { do: 'launch' }] };
  return { type: 'dropStores', drone: x.id };
}

/** One deck: a busy spell of random orders, then quiet until everything that can finish has finished. */
export function fuzz(seed: number, opts: { fill?: number; busy?: number; every?: number; pure?: boolean; each?: (s: SimState, d: (n: number) => number) => void } = {}): FuzzResult {
  const s = randomDeck(seed, opts.fill ?? 75), d = dice(seed + 5000), out: FuzzResult = { orders: 0, refused: 0, moves: 0, finished: 0, stuck: [], problems: [], slowest: 0 };
  const since: Record<number, number> = {}, busy = Math.round((opts.busy ?? 90) * 10), every = opts.every ?? 12;
  const fail = (t: string): void => { if (out.problems.length < 5) out.problems.push(`seed ${seed} t=${s.time.toFixed(1)} ${t}`); };
  const tick = (): void => {
    const before = s.deck.moves.map((m) => m.id); step(s);
    for (const b of checkInvariants(s, s.tick % 20 ? ['finite'] : [])) fail(b);
    for (const id of before) if (!s.deck.moves.some((m) => m.id === id)) { out.finished++; delete since[id]; }
    for (const m of s.deck.moves) if (m.phase !== 'waiting') { since[m.id] ??= s.time; const t = s.time - since[m.id]!; if (t > out.slowest) out.slowest = t; }
  };
  for (let i = 0; i < busy && !out.problems.length; i++) {
    if (d(every) === 0) {
      const o = randomOrder(s, d), pure = opts.pure && d(3) === 0, h = pure ? hashState(s) : ''; if (pure && o.type === 'move') q.previewMove(s, o.drone, o.to, o.via);
      if (pure && hashState(s) !== h) fail(`preview of ${JSON.stringify(o)} changed the world`);
      const r = applyOrder(s, o, { by: 'player' }); out.orders++; if (!r.ok) { out.refused++; if (pure && hashState(s) !== h) fail(`refusing ${JSON.stringify(o)} changed the world`); if (!r.reason.text || !r.reason.code) fail(`refusal without a reason: ${JSON.stringify(o)}`); } else if (o.type === 'move') out.moves++;
    }
    opts.each?.(s, d); tick();
  }
  // Quiet now. Trips that are under way end, and the queue settles, however long the chain is.
  // Quiet has to last a few seconds: the queue takes a new look one move at a time after the last tow ends.
  for (let i = 0, still = 0; i < 12000 && still < 50 && !out.problems.length && out.slowest < TOO_LONG; i++) { still = s.deck.moves.some((m) => m.phase !== 'waiting' || m.waited < 30) ? 0 : still + 1; tick(); }
  for (const m of s.deck.moves) {
    const x: Drone = s.drones.find((y) => y.id === m.drone)!;
    if (m.phase !== 'waiting') out.stuck.push(`seed ${seed}: ${x.tail} granted but not finished: ${tell(s)}`);
    else if (!m.why) out.stuck.push(`seed ${seed}: ${x.tail} on ${spotOf(x)} waits for ${m.to} without a reason`);
    else if (!['blocked', 'taken', 'liftBusy', 'job'].includes(m.why.code)) out.stuck.push(`seed ${seed}: ${x.tail} on ${spotOf(x)} still waits for ${m.to}: ${m.why.text}\n${tell(s)}`);
  }
  return out;
}
