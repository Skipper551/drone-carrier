/**
 * How honest is the magazine warning? Hits a room on many seeds, nobody at the table does anything, and counts how
 * often a warning came true and how long before the explosion it came.
 * Rooms joined by + are hit one after the other, 15 seconds apart.
 * npx tsx scripts/warnings.ts [seeds=12] [from=1] [rooms="CHG ENS LIF"] [crew=on|off|both] [list=1]
 */
import { hitAndWait, type Watched } from '../tests/warning-kit.ts';

const arg = (k: string, d: string): string => process.argv.find((a) => a.startsWith(k + '='))?.slice(k.length + 1) ?? d;
const seeds = Number(arg('seeds', '12')), from = Number(arg('from', '1')), rooms = arg('rooms', 'CHG ENS ENP LIF SCK RCT PMP OPS HG2 HG3 QTR STR CAT').split(' '), crew = arg('crew', 'both');
for (const auto of crew === 'both' ? [true, false] : [crew === 'on']) {
  const all: (Watched & { room: string; seed: number })[] = [];
  for (let k = 0; k < seeds; k++) for (let i = 0; i < rooms.length; i++) if ((i + k) % 3 === 0 || arg('full', '')) all.push({ ...hitAndWait(from + k, rooms[i]!, auto), room: rooms[i]!, seed: from + k });
  const warned = all.filter((x) => x.warnings.length), blown = all.filter((x) => x.blewAt !== null), n = all.flatMap((x) => x.warnings).length, good = all.flatMap((x) => x.warnings.filter((w) => w.true)).length, late = blown.filter((x) => (x.lead ?? 0) < 60);
  console.log(`crew ${auto ? 'acts by itself' : 'waits for orders'}: ${all.length} hits, ${blown.length} explosions, ${n} warnings in ${warned.length} hits, ${good} came true (${n ? Math.round((100 * good) / n) : 0} %), ${late.length} explosions without a warning of 60 s, off by ${Math.round(all.flatMap((x) => x.warnings).filter((w) => w.true).reduce((a, w) => a + Math.abs(w.off), 0) / Math.max(1, good))} s on average`);
  if (arg('list', '')) for (const x of all) if (x.warnings.some((w) => !w.true) || (x.blewAt !== null && (x.lead ?? 0) < 60)) console.log(`  ${x.room} seed ${x.seed}: ${x.blewAt === null ? 'held' : `blew ${Math.round(x.blewAt)}, lead ${Math.round(x.lead ?? 0)}`} | ${x.warnings.map((w) => `${Math.round(w.at)}..${Math.round(w.till)} said ${Math.round(w.said)}${w.true ? '' : ' FALSE'}`).join(', ')}`);
}
