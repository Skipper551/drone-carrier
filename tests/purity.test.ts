import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : []; });

/** The simulation must give the same answer in every browser and must never touch the page. */
const BANNED: [RegExp, string][] = [
  [/Math\.(random|sin|cos|tan|asin|acos|atan|atan2|exp|log|log2|log10|pow|hypot|cbrt|sinh|cosh|tanh)\b/, 'use src/sim/core/math.ts or rng.ts'],
  [/\*\*/, 'use pow() from core/math.ts, ** is not exact across engines'],
  [/\b(Date|performance|setTimeout|setInterval|requestAnimationFrame|window|document|localStorage|crypto)\b\s*[.(]/, 'no clocks or browser in the simulation'],
  [/from\s+['"]three/, 'no rendering in the simulation'],
  [/from\s+['"].*\/(view|game|bots)\//, 'the simulation may not import from outside itself'],
];

test('simulation code is pure and deterministic', () => {
  const bad: string[] = [];
  for (const f of walk('src/sim')) {
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, '').replace(/^\s*\/?\*.*$/, '');
      for (const [re, why] of BANNED) if (re.test(code)) bad.push(`${f}:${i + 1} ${why}: ${line.trim()}`);
    });
  }
  expect(bad).toEqual([]);
});
