/**
 * Prints how one hit goes: ignored, left to the crew, and well handled.
 * npx tsx scripts/damage.ts [comp=CHG] [kind=missile] [energy=1] [seed=1] [minutes=9]
 */
import { applyOrder, compDef, createState, q, SCENARIOS, step, type Order, type SimState } from '../src/sim/index.ts';
import type { StrikeKind } from '../src/sim/data/damage.ts';
import { strikeShip } from '../src/sim/systems/damage/api.ts';

const arg = (k: string, d: string): string => process.argv.find((a) => a.startsWith(k + '='))?.slice(k.length + 1) ?? d;
const comp = arg('comp', 'CHG'), kind = arg('kind', 'missile') as StrikeKind, energy = Number(arg('energy', '1')), seed = Number(arg('seed', '1')), minutes = Number(arg('minutes', '9')), only = arg('only', '');
const clock = (t: number): string => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

type Player = (s: SimState, t: number, give: (o: Order, why: string) => void) => void;
/** A calm player: two repair teams at once, doors round it shut, medics where they are needed, the magazine flooded only when it must be. */
const good: Player = (s, t, give) => {
  if (Math.round(t * 10) % 20 !== 0) return;
  for (const x of q.troubles(s)) {
    const at = s.teams.filter((k) => 'comp' in k.task && k.task.comp === x.comp), idle = s.teams.filter((k) => k.members.some((m) => m.state === 'fit') && !k.trapped && ['standby', 'handle', 'fix'].includes(k.task.kind) && ['repair', 'deck'].includes(k.kind)).map((k) => ({ k, p: q.teamPreview(s, k.id, { kind: x.kind === 'flood' ? 'patch' : 'firefight', comp: x.comp }) })).filter((y) => y.p.ok).sort((a, b) => a.p.seconds + (a.k.kind === 'deck' ? 25 : 0) - b.p.seconds - (b.k.kind === 'deck' ? 25 : 0));
    const c = s.comps.find((y) => y.id === x.comp)!;
    if (x.fire > 0.08 && at.filter((k) => k.task.kind === 'firefight').length < 2 && idle[0]) give({ type: 'team', team: idle[0].k.id, task: { kind: 'firefight', comp: x.comp } }, `${idle[0].k.callsign} to the fire, ${Math.round(idle[0].p.seconds)} s`);
    else if (c.breach > 0 && x.fire < 0.3 && !at.some((k) => k.task.kind === 'patch')) { const r = idle.find((y) => y.k.kind === 'repair'); if (r) give({ type: 'team', team: r.k.id, task: { kind: 'patch', comp: x.comp } }, `${r.k.callsign} to the hole`); }
    if (x.fire > 0.15) for (const d of s.doors) if (d.state === 'open' && d.id.split('-').includes(x.comp) && !d.id.startsWith('FD')) give({ type: 'door', door: d.id, state: 'shut' }, `shut ${d.id}`);
  }
  for (const id of ['magAft', 'magFwd'] as const) { const m = q.magazineWarning(s, id); if (m && m.danger > 0.6 && m.seconds !== null) give({ type: 'floodMag', magazine: id, on: true }, `flood ${id}`); }
};
/** The last resort: seal the room and let the fire choke. */
const seal: Player = (s, t, give) => { if (t < 6 || t > 6.05) return; for (const d of s.doors) if (d.id.split('-').includes(comp) && !d.id.startsWith('FD')) { const w = q.sealCheck(s, d.id); give({ type: 'door', door: d.id, state: 'sealed' }, `seal ${d.id}${w ? ` (${w.text})` : ''}`); } };

function run(title: string, auto: boolean, player: Player | null): void {
  if (only && !title.toLowerCase().includes(only)) return;
  const s = createState(SCENARIOS['sandbox']!, seed); console.log(`\n=== ${title}: ${kind} on ${compDef(comp).name.toLowerCase()} ===`);
  if (!auto) applyOrder(s, { type: 'crewAuto', on: false }, { by: 'player' });
  for (let i = 0; i < 100; i++) step(s); const t0 = s.time, d = compDef(comp); let seen = s.reports.length ? s.reports[s.reports.length - 1]!.id : 0;
  strikeShip(s, { x: (d.x0 + d.x1) / 2 + 3, y: (d.y0 + d.y1) / 2, level: d.level, energy, kind, because: null });
  for (let i = 0; i < minutes * 600 && !s.outcome; i++) {
    const t = s.time - t0; player?.(s, t, (o, why) => { const r = applyOrder(s, o, { by: 'player' }); console.log(`${clock(t)}   > ${why}${r.ok ? '' : `  REFUSED ${r.reason.text}`}`); });
    step(s);
    for (const r of s.reports) if (r.id > seen) { seen = r.id; console.log(`${clock(s.time - t0)} ${r.level === 'bad' ? '!!' : r.level === 'warn' ? '! ' : '  '} ${r.from}: ${r.text}`); }
    if (i % 300 === 299) { const x = q.troubles(s), h = q.headcount(s); console.log(`${clock(s.time - t0)}      [${x.map((y) => `${y.comp} ${y.fire > 0 ? `fire ${Math.round(y.fire * 100)}` : ''}${y.smoke > 0.1 ? ` smoke ${Math.round(y.smoke * 100)}` : ''}${y.water > 0.01 ? ` water ${Math.round(y.water * 100)}` : ''} heat ${Math.round(y.heat * 100)} ok ${Math.round(y.health * 100)} (${y.working.length}+${y.coming.length}) ${y.text}`).join(' | ') || 'calm'}] list ${(s.ship.list * 57.3).toFixed(1)} mag ${s.magazines.map((m) => Math.round(m.danger * 100)).join('/')} crew ${h.fit}/${h.hurt}/${h.dead} notches ${s.power.available}`); }
  }
  if (s.outcome) console.log(`${clock(s.time - t0)} OUTCOME ${s.outcome.title}\n   ${s.outcome.why.join('\n   ')}`);
}
run('Ignored', false, null); run('Left to the crew', true, null); run('Well handled', true, good); run('Sealed', true, seal);
