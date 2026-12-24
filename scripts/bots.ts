/**
 * Plays many games without graphics and prints what happened.
 * `--bot careful-relay` plays without that habit: relay, repair, lash, watch, charge, extra, steer, wait, second, fourteen (one lifter goes for the passenger).
 * npx tsx scripts/bots.ts [seeds=30] [--from 1] [--scenario badWeather,firstWatch] [--bot careful,practised,reckless,rules,idle] [--jobs 3] [--list]
 */
import { spawn } from 'node:child_process';
import { playGame, type GameResult } from '../src/bots/play.ts';

const argv = process.argv.slice(2), opt = (k: string, d: string): string => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] ?? d : d; };
const seeds = Number(argv[0]?.startsWith('--') ? 30 : argv[0] ?? 30), from = Number(opt('from', '1')), jobs = Number(opt('jobs', '3')), scenarios = opt('scenario', 'firstWatch,badWeather').split(','), bots = opt('bot', 'careful,practised,reckless,rules,idle').split(',');
type Ask = [string, string, number]; const mark = '@';

if (argv.includes('--child')) {
  for (const [sc, bot, seed] of JSON.parse(opt('games', '[]')) as Ask[]) process.stdout.write(`${mark}${JSON.stringify(playGame(sc, seed, bot))}\n`);
} else {
  // Idle games hardly differ between seeds: a few are enough.
  const asks: Ask[] = []; for (const sc of scenarios) for (const b of bots) for (let i = 0; i < (b === 'idle' ? Math.min(seeds, 20) : seeds); i++) asks.push([sc, b, from + i]);
  const parts: Ask[][] = Array.from({ length: jobs }, () => []); asks.forEach((a, i) => parts[i % jobs]!.push(a)); const all: GameResult[] = [];
  await Promise.all(parts.filter((p) => p.length).map((p) => new Promise<void>((done, fail) => {
    const c = spawn(process.execPath, [...process.execArgv, process.argv[1]!, '--child', '--games', JSON.stringify(p)], { stdio: ['ignore', 'pipe', 'inherit'] }); let rest = '';
    c.stdout.on('data', (x: Buffer) => { rest += x.toString(); const lines = rest.split('\n'); rest = lines.pop()!; for (const l of lines) if (l.startsWith(mark)) all.push(JSON.parse(l.slice(1)) as GameResult); });
    c.on('close', (code) => (code ? fail(new Error(`a player stopped with ${code}`)) : done()));
  })));
  for (const sc of scenarios) for (const b of bots) summary(sc, b, all.filter((g) => g.scenario === sc && g.bot === b).sort((x, y) => x.seed - y.seed));
  const broken = all.filter((g) => g.broken.length); console.log(broken.length ? `\nIMPOSSIBLE STATES in ${broken.length} games:\n${broken.slice(0, 12).map((g) => `  ${g.scenario} ${g.bot} seed ${g.seed}: ${g.broken[0]}`).join('\n')}` : `\nNo impossible states in ${all.length} games.`);
  if (broken.length) process.exitCode = 1;
}

function summary(sc: string, bot: string, gs: GameResult[]): void {
  if (!gs.length) return; const n = gs.length, won = gs.filter((g) => g.won), mean = (f: (g: GameResult) => number): number => gs.reduce((a, g) => a + f(g), 0) / n, mid = (f: (g: GameResult) => number): number => gs.map(f).sort((a, b) => a - b)[Math.floor(n / 2)]!;
  const mmss = (t: number): string => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`, count = (xs: string[]): string => { const m = new Map<string, number>(); for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '); };
  const worst = gs.reduce((a, g) => (g.gap > a.gap ? g : a)), kinds = [...new Set(gs.flatMap((g) => Object.keys(g.sorties)))];
  console.log(`\n${sc}, ${bot}: ${won.length} of ${n} won (${Math.round(won.length / n * 100)}%)`);
  console.log(`  length ${mmss(mean((g) => g.t))} (${mmss(Math.min(...gs.map((g) => g.t)))} to ${mmss(Math.max(...gs.map((g) => g.t)))}), confidence ${mean((g) => g.confidence).toFixed(0)}, airframes lost ${mean((g) => g.lost).toFixed(2)}, dead ${mean((g) => g.dead).toFixed(2)}, rescued ${mean((g) => g.saved).toFixed(1)}`);
  console.log(`  orders ${mean((g) => g.orders).toFixed(0)}, refused ${mean((g) => g.refused).toFixed(0)}, longest time without a decision: usually ${mmss(mid((g) => g.gap))}, worst ${mmss(worst.gap)} from ${mmss(worst.gapAt)} (seed ${worst.seed})`);
  if (won.length) console.log(`  wins: ${count(won.map((g) => g.title))}`); if (won.length < n) console.log(`  losses: ${count(gs.filter((g) => !g.won).map((g) => g.title))}\n  because: ${count(gs.filter((g) => !g.won).map((g) => g.why[0] ?? 'no reason given')).slice(0, 700)}`);
  console.log(`  sorties: ${kinds.map((k) => { const used = gs.filter((g) => g.sorties[k]), not = gs.filter((g) => !g.sorties[k]), rate = (x: GameResult[]): string => (x.length ? `${Math.round(x.filter((g) => g.won).length / x.length * 100)}%` : '-'); return `${k} ${mean((g) => g.sorties[k] ?? 0).toFixed(1)} (won ${rate(used)} with, ${rate(not)} without)`; }).join(', ') || 'none'}`);
  if (argv.includes('--list')) for (const g of gs) console.log(`    ${g.seed} ${g.won ? 'won ' : 'lost'} ${mmss(g.t)} ${g.title}: ${g.why.slice(0, 2).join(' / ')}`);
}
