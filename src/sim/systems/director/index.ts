import type { Handlers } from '../../core/orders.ts';
import { no, OK } from '../../core/orders.ts';
import { confidence, emit, reason, report } from '../../core/log.ts';
import { airborne, compDef, DT, onBoard } from '../../core/state.ts';
import { DIRECTOR } from '../../data/director.ts';
import type { ScenarioDef } from '../../data/scenario.ts';
import { SCENARIOS } from '../../data/scenarios/index.ts';
import type { Outcome, Ref, SimState } from '../../types.ts';
import { custom } from './custom.ts';
import { chill, runTaskings } from './taskings.ts';
import { choose, endlessScore, runEndless } from './endless.ts';
import { allHold, byTail, keyed, perform } from './vocab.ts';
import { bestTrackFor } from '../sensors/api.ts';
import { secondsToReach } from '../flight/reach.ts';

/** Scenarios from the editor or a linked patrol join the built-in ones here. */
export function registerScenario(def: ScenarioDef): void { custom[def.id] = def; }
export function scenarioDef(id: string): ScenarioDef | null { return SCENARIOS[id] ?? custom[id] ?? null; }

const EVERY = Math.round(DIRECTOR.every / DT);

export function directorSystem(s: SimState): void {
  if (s.tick % EVERY !== 1) return;
  const def = scenarioDef(s.scenario.id); if (!def) return;
  openStrip(s); countLosses(s); runWeather(s, def);
  for (const b of def.beats) {
    const at = s.scenario.vars[`beat:${b.id}`];
    if (typeof at === 'number' && (!b.repeat || s.time < at + b.repeat)) continue;
    if (!allHold(s, b.when)) continue;
    s.scenario.vars[`beat:${b.id}`] = s.time; if (typeof at !== 'number') s.scenario.fired.push(b.id);
    for (const a of b.do) perform(s, a);
  }
  if (def.endless && !s.outcome) runEndless(s, perform);
  chill(s); runTaskings(s, DIRECTOR.every);
  runCoach(s, def);
  judge(s, def);
}

function runWeather(s: SimState, def: ScenarioDef): void {
  (def.weather ?? []).forEach((w, i) => {
    const key = `weather:${i}`; if (s.scenario.vars[key] || s.time < w.t) return;
    s.scenario.vars[key] = true; const { t: _t, over, ...change } = w; perform(s, { do: 'weather', ...change, over });
  });
}

function openStrip(s: SimState): void {
  const at = s.scenario.vars['stripOpensAt'];
  if (typeof at === 'number' && s.time >= at) { delete s.scenario.vars['stripOpensAt']; s.deck.strip.closed = null; s.deck.rev++; report(s, 'good', 'Deck', 'Strip is open again.', { ref: { kind: 'strip', id: 'strip' } }); }
}

/** Lost airframes and lost people cost the fleet's confidence, once each. */
function countLosses(s: SimState): void {
  const C = DIRECTOR.confidence, v = s.scenario.vars;
  for (const d of s.drones) {
    const wreck = d.place.kind === 'wreck'; if ((d.place.kind !== 'gone' && !wreck) || v[`lost:${d.id}`]) continue;
    v[`lost:${d.id}`] = true; s.stats['dronesLost'] = (s.stats['dronesLost'] ?? 0) + 1;
    confidence(s, d.type === 'swarm' ? C.unitAbandoned * d.units : C.droneLost, `${d.tail} lost`);
  }
  const left = s.stats['unitsAbandoned'] ?? 0, was = Number(v['unitsSeen'] ?? 0); if (left > was) { v['unitsSeen'] = left; confidence(s, C.unitAbandoned * (left - was), `${left - was} swarm units left behind`); }
  for (const kind in C.struck) {
    const n = s.stats[`struck:${kind}`] ?? 0, told = Number(v[`struck:${kind}`] ?? 0); if (n <= told) continue; v[`struck:${kind}`] = n;
    confidence(s, C.struck[kind]! * (n - told), n - told === 1 ? 'the ship was hit' : `the ship was hit ${n - told} times`);
  }
  let dead = 0; for (const t of s.teams) for (const m of t.members) if (m.state === 'dead') dead++;
  const seen = Number(v['deadSeen'] ?? 0); if (dead > seen) { v['deadSeen'] = dead; s.stats['crewLost'] = dead; confidence(s, C.crewDeath * (dead - seen), dead - seen === 1 ? 'one of the crew killed' : `${dead - seen} of the crew killed`); }
  // Compartments: a little when one is badly damaged, more when it is lost for the watch.
  for (const c of s.comps) {
    if (c.worst > 0.6) continue; const name = compDef(c.id).name.toLowerCase();
    if (!v[`hit:${c.id}`]) { v[`hit:${c.id}`] = true; confidence(s, C.roomHit, `${name} badly damaged`); }
    if (c.worst <= 0 && !v[`out:${c.id}`]) { v[`out:${c.id}`] = true; s.stats['roomsLost'] = (s.stats['roomsLost'] ?? 0) + 1; confidence(s, C.roomLost, `${name} lost`); }
  }
  const top = 100 + DIRECTOR.scar * scars(s); if (s.confidence > top) s.confidence = Math.max(0, top);
}
/** What the dead and the lost rooms have cost so far, a negative number. */
function scars(s: SimState): number { const C = DIRECTOR.confidence; return C.crewDeath * (s.stats['crewLost'] ?? 0) + C.roomLost * (s.stats['roomsLost'] ?? 0); }
/** One line for the end screen: the dead, the lost rooms and what the fleet thinks of it. */
function toll(s: SimState): { t: number; delta: number; text: string } | null {
  const dead = s.stats['crewLost'] ?? 0, lost = s.comps.filter((c) => c.worst <= 0).map((c) => compDef(c.id).name.toLowerCase()), sum = scars(s); if (!sum) return null;
  const rooms = lost.length > 3 ? `${lost.length} compartments lost` : lost.length ? `${lost.join(', ')} lost` : '', text = [dead ? (dead === 1 ? 'one of the crew was killed' : `${dead} of the crew were killed`) : '', rooms].filter(Boolean).join(', ');
  return { t: s.time, delta: Math.max(-100, sum), text: text.charAt(0).toUpperCase() + text.slice(1) };
}

function runCoach(s: SimState, def: ScenarioDef): void {
  if (!def.coach || s.scenario.vars['coachOff']) { s.scenario.coach = null; return; }
  const at = Number(s.scenario.vars['coachStep'] ?? 0);
  // Later steps count as done too: a player who skips ahead is not dragged back.
  let i = at; for (let k = at; k < def.coach.length; k++) { const c = def.coach[k]!; if (c.urgent || (c.done.length && allHold(s, c.done))) i = k + 1; else if (k > at) break; }
  if (i !== at) { s.scenario.vars['coachStep'] = i; emit(s, 'coach', null); }
  const c = def.coach.find((x) => x.urgent && allHold(s, x.when ?? []) && !allHold(s, x.done)) ?? def.coach[i];
  if (!c || (c.when && !allHold(s, c.when))) { s.scenario.coach = null; return; }
  const anchor = resolve(s, c.anchor), named = anchor?.kind === 'drone' ? s.drones.find((d) => d.id === anchor.id)?.tail : undefined;
  s.scenario.coach = { id: c.id, line: c.line.replace('{drone}', named ?? 'a drone'), anchor, gesture: c.gesture, to: resolve(s, c.to ?? null) };
}
/** The armed interceptor that gets there first. Once named it stays named, so the tip does not jump from one to the other. */
function quickest(s: SimState, target: string): Ref | null {
  const v = s.scenario.vars, key = `quickest:${target}`, now = s.drones.find((d) => d.id === v[key]); if (now && !now.mission && (airborne(now) || onBoard(now))) return { kind: 'drone', id: now.id };
  const a = keyed(s, target), k = a && bestTrackFor(s, { kind: 'actor', id: a.id }); if (!k) return null; let best: number | null = null, soon = Infinity;
  for (const d of s.drones) if (d.type === 'interceptor' && d.armed && d.battery > 0.4 && (airborne(d) || onBoard(d))) { const t = secondsToReach(s, d, k); if (t !== null && t < soon) { soon = t; best = d.id; } }
  if (best === null) return null; v[key] = best; return { kind: 'drone', id: best };
}
/** Scenario data names drones by tail and vessels by key. The interface wants ids. */
function resolve(s: SimState, r: Ref | null): Ref | null {
  if (!r || typeof r.id !== 'string') return r;
  if (r.kind === 'drone' && r.id.startsWith('quickest:')) return quickest(s, r.id.slice(9));
  // The catapult an interceptor is standing on, whichever that is.
  if (r.kind === 'cat' && r.id === 'interceptor') { const d = s.drones.find((x) => x.type === 'interceptor' && x.mission && x.place.kind === 'spot' && (x.place.spot === 'C1' || x.place.spot === 'C2')); return d?.place.kind === 'spot' ? { kind: 'cat', id: d.place.spot } : null; }
  if (r.kind === 'drone') { const d = byTail(s, r.id); return d ? { kind: 'drone', id: d.id } : null; }
  if (r.kind === 'tasking') { const k = s.taskings.find((x) => x.data['key'] === r.id); return k ? { kind: 'tasking', id: k.id } : null; }
  if (r.kind === 'contact') { const a = keyed(s, r.id), k = a && bestTrackFor(s, { kind: 'actor', id: a.id }); return k ? { kind: 'contact', id: k.id } : null; }
  return r;
}

function judge(s: SimState, def: ScenarioDef): void {
  // A ship that is going down ends the watch in her own way, a few seconds later.
  if (s.outcome || s.damage.doom) return;
  for (const l of def.lose) if (allHold(s, l.when)) { finish(s, false, l.title); return; }
  if (s.confidence <= 0) { finish(s, false, 'The fleet has lost confidence in you'); return; }
  for (const w of [def.win, ...(def.wins ?? [])]) if (w.when.length && allHold(s, w.when)) { finish(s, true, w.title); return; }
}

/** End the watch. Other systems call this when the ship is lost. */
export function finish(s: SimState, won: boolean, title: string, because: number | null = null): void {
  if (s.outcome) return;
  const o: Outcome = { won, title, why: explain(s, won, because), score: Math.round(s.score + s.confidence * 5) + (s.scenario.vars['endless'] ? endlessScore(s) : 0), t: s.time };
  s.outcome = o; emit(s, 'outcome', null, { x: 0, y: 0, mag: won ? 1 : -1 });
}

/** What the fleet minded and liked, with the same thing happening again counted instead of listed again. */
function tally(s: SimState): { t: number; delta: number; text: string }[] {
  const out: { t: number; delta: number; text: string }[] = [], hit = { t: 0, delta: 0 }, lost: { t: number; delta: number; names: string[] } = { t: 0, delta: 0, names: [] }; let hits = 0; const rooms = s.comps.map((c) => `${compDef(c.id).name.toLowerCase()} lost`);
  for (const kind in DIRECTOR.confidence.struck) hits += s.stats[`struck:${kind}`] ?? 0;
  for (const x of s.confidenceLog) {
    // The dead and the lost rooms have their own line, see toll.
    if (rooms.includes(x.text) || / of the crew killed$/.test(x.text)) continue; const tail = /^(\S+) lost$/.exec(x.text), into = x.text.startsWith('the ship was hit') ? hit : tail ? lost : null;
    if (!into) { out.push({ ...x }); continue; } into.t ||= x.t; into.delta += x.delta; if (tail) lost.names.push(tail[1]!);
  }
  if (hit.delta) out.push({ ...hit, text: hits === 1 ? 'The ship was hit once' : `The ship was hit ${hits} times` });
  if (lost.names.length) out.push({ t: lost.t, delta: lost.delta, text: lost.names.length > 4 ? `${lost.names.length} airframes lost` : `${lost.names.length > 1 ? `${lost.names.slice(0, -1).join(', ')} and ` : ''}${lost.names.at(-1)} lost` });
  const cost = toll(s); if (cost) out.push(cost); return out;
}
/** Walk back through the reports that led here, or list what cost the most confidence. */
function explain(s: SimState, won: boolean, because: number | null): string[] {
  const out: string[] = [];
  let r = because === null ? null : s.reports.find((x) => x.id === because) ?? null;
  while (r && out.length < 5) { out.unshift(r.text); const b: number | null = r.because; r = b === null ? null : s.reports.find((x) => x.id === b) ?? null; }
  const line = (c: { delta: number; text: string }): string => `${c.text} (${c.delta > 0 ? '+' : ''}${Math.round(c.delta * 10) / 10})`, cost = toll(s);
  // What moved the fleet most: first what fits the result, then what went the other way. The dead and the lost rooms are always named.
  if (out.length >= 2) { if (cost) out.push(line(cost)); }
  else {
    const big = tally(s).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.t - b.t), fits = big.filter((x) => (won ? x.delta > 0 : x.delta < 0)), other = big.filter((x) => (won ? x.delta < 0 : x.delta > 0));
    for (const c of [...fits.slice(0, won ? 3 : 4), ...other.slice(0, 2)]) out.push(line(c));
    if (cost && !out.includes(line(cost))) out.push(line(cost));
  }
  return out;
}

export const directorOrders: Handlers = {
  tasking: (s, o) => {
    const k = s.taskings.find((x) => x.id === o.tasking); if (!k) return no(reason('gone', 'That tasking is gone'));
    if (k.status !== 'offered' && !(k.status === 'active' && !o.accept)) return no(reason('settled', 'That tasking is already settled', [{ kind: 'tasking', id: k.id }]));
    if (o.accept) k.status = 'active';
    else { k.status = 'declined'; confidence(s, DIRECTOR.confidence.decline, `${k.title}: declined`); report(s, 'info', 'Fleet', `${k.title}: understood, someone else will go.`); }
    return OK;
  },
  choose: (s, o) => (choose(s, o.option, perform) ? OK : no(reason('gone', 'That is not on offer any more'))),
  note: (s, o) => { s.scenario.vars[`note:${o.what}`] = true; return OK; },
};
