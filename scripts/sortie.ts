/**
 * One sortie without a screen, to judge the pacing: turn into the wind, launch S-03, search, recall,
 * turn into the landing patch, recover. Prints a timeline and the longest silence.
 * Run with: npx tsx scripts/sortie.ts [seed]
 */
import { applyOrder, createState, q, SCENARIOS, step, type Order } from '../src/sim/index.ts';

const DEG = Math.PI / 180, KN = 0.514444, seed = Number(process.argv[2] ?? 1), s = createState(SCENARIOS.sandbox!, seed), d = s.drones.find((x) => x.tail === 'S-03')!;
let lastEvent = 0, lastReport = 0, lastBeat = 0, longest = { from: 0, to: 0 }, launched = 0;
const clock = (t: number): string => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
function beat(what: string, text: string): void {
  if (s.time - lastBeat > longest.to - longest.from) longest = { from: lastBeat, to: s.time };
  console.log(`${clock(s.time).padStart(7)}  +${(s.time - lastBeat).toFixed(1).padStart(4)}  ${what.padEnd(7)}${text}`); lastBeat = s.time;
}
function look(): void {
  for (const e of s.events) if (e.n > lastEvent) { lastEvent = e.n; if (e.ref?.kind !== 'drone' || e.ref.id === d.id) beat('see', `${e.kind}${e.mag === 1 ? '' : ` ${e.mag.toFixed(1)}`}`); }
  for (const r of s.reports) if (r.id > lastReport) { lastReport = r.id; beat('hear', `${r.from}: ${r.text}`); }
}
function order(o: Order, text: string): void { const r = applyOrder(s, o, { by: 'player' }); beat('order', `${text}${r.ok ? '' : `  REFUSED: ${r.reason.text}`}`); look(); if (!r.ok) process.exit(1); }
function wait(most: number, until: () => boolean): void { for (let i = 0; i < most * 10 && !until(); i++) { step(s); look(); } }
/** The smallest turn that brings the odds up, as a player reads it off the wind rose. */
function bestCourse(odds: (at: { heading: number; speed: number }) => number): number {
  let best = 0, score = -Infinity;
  for (let turn = -180; turn < 180; turn += 5) { const v = Math.min(odds({ heading: s.ship.heading + turn * DEG, speed: s.ship.speed }), 0.965) - Math.abs(turn) * 0.0002; if (v > score) { score = v; best = turn; } }
  const h = s.ship.heading + best * DEG; return ((h % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
}
const shown = (c: { good: number }): string => `${Math.round(c.good * 100)} percent`;
const steer = (h: number, why: string): void => order({ type: 'helm', heading: h, speed: 10 * KN }, `Come to ${Math.round(h / DEG)}. ${why}`);

wait(3, () => false);
beat('look', `S-03 on catapult 1, launch odds ${shown(q.launchCheck(s, d.id, 'C1').odds)}`);
steer(bestCourse((at) => q.launchCheck(s, d.id, 'C1', at).odds.good), 'Into the launch wind.');
wait(90, () => q.launchCheck(s, d.id, 'C1').odds.good > 0.95);
order({ type: 'mission', drone: d.id, mission: { kind: 'scout', x: 2600, y: 3400, r: 1300 } }, 'S-03, search to the north-east.');
order({ type: 'launch', drone: d.id }, `Launch S-03, odds ${shown(q.launchCheck(s, d.id, 'C1').odds)}`); launched = s.time;
wait(120, () => d.phase === 'station'); wait(45, () => false);
order({ type: 'recall', drone: d.id }, 'S-03, come home.');
steer(bestCourse((at) => q.landCheck(s, d.id, at).odds.good), 'Into the landing wind.');
wait(150, () => (d.phase === 'return' && d.leg === 1) || d.phase === 'marshal'); wait(3, () => false);
order({ type: 'land', drone: d.id }, `S-03 cleared to land, odds ${shown(q.landCheck(s, d.id).odds)}`);
wait(240, () => d.place.kind === 'strip' && d.phase === 'none' || d.place.kind === 'wreck' || d.place.kind === 'gone' || d.place.kind === 'tow');
const aboard = s.time; wait(40, () => d.place.kind === 'spot'); if (d.place.kind === 'spot') beat('look', `S-03 parked on ${d.place.spot}`);

const silence = longest.to - longest.from, good = d.place.kind === 'strip' || d.place.kind === 'spot' || d.place.kind === 'tow';
console.log(`\nCatapult to wire ${clock(aboard - launched)}. Longest silence ${silence.toFixed(0)} s, from ${clock(longest.from)}. Battery ${Math.round(d.battery * 100)} percent. ${good ? 'Aboard.' : `Ended as ${d.place.kind}.`}`);
if (!good || silence > 60) process.exit(1);
