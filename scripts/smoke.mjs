#!/usr/bin/env node
/** Opens the start screen and every scenario of ./dist in one browser, lets it run and looks at the console. Fails on any error or an empty table. */
import { chromium } from 'playwright';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

const names = [...readFileSync('src/sim/data/scenarios/index.ts', 'utf8').split('SCENARIOS')[1].matchAll(/(\w+): [A-Z]/g)].map((m) => m[1]);
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.json': 'application/json' };
const web = createServer((req, res) => {
  const f = join('dist', normalize(decodeURIComponent(req.url.split('?')[0])).replace(/\/$/, '/index.html'));
  if (!f.startsWith('dist') || !existsSync(f)) { res.writeHead(404).end(); return; } res.writeHead(200, { 'content-type': TYPE[extname(f)] ?? 'application/octet-stream' }).end(readFileSync(f));
});
await new Promise((ok) => web.listen(0, '127.0.0.1', ok));
const found = ['/usr/bin/google-chrome', '/opt/pw-browsers/chromium'].find(existsSync), browser = await chromium.launch({ ...(found ? { executablePath: found } : {}), args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
if (!names.length) { console.log('== smoke FAILED: no scenarios found'); bad = 1; }
const visit = async (sc, query, look) => {
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 } }), errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack ?? e))); page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) errors.push(m.text()); });
  try { await page.goto(`http://127.0.0.1:${web.address().port}/${query}`); await page.waitForFunction(() => window.__dc, null, { timeout: 20000 }); await look(page, errors); } catch (e) { errors.push(String(e)); }
  if (errors.length) { bad = 1; console.log(`== smoke FAILED in ${sc}: ${[...new Set(errors)].slice(0, 3).join('\n').slice(0, 900)}`); } else console.log(`smoke: ${sc} clean`);
  await page.close();
};
const table = async (page, errors) => {
  await page.evaluate(() => window.__dc.skip(20)); await page.waitForTimeout(700);
  const panels = await page.evaluate(() => [...document.querySelectorAll('.dc .panel')].filter((e) => e.textContent.trim().length > 3).length); if (panels < 5) errors.push(`only ${panels} panels show anything`);
};
/** The bare address: choose the first watch, find the table, go back. */
const start = async (page, errors) => {
  const seen = () => page.isVisible('.dc-title'); if (!(await seen())) errors.push('no start screen'); if ((await page.locator('.dc-title .watches button').count()) < 4) errors.push('watches are missing');
  await page.locator('.dc-title .watches button').first().click(); await page.waitForTimeout(300); if (await seen()) errors.push('the start screen stays open'); const id = await page.evaluate(() => window.__dc.game.def.id); if (id !== 'firstWatch') errors.push(`started ${id}`);
  await table(page, errors); await page.evaluate(() => window.__dc.game.home()); if (!(await seen())) errors.push('no way back to the start screen');
};
const jobs = [['the start screen', '', start], ...names.map((sc) => [sc, `?scenario=${sc}&view=table`, table])];
await Promise.all([0, 1].map(async () => { for (let j = jobs.shift(); j; j = jobs.shift()) await visit(...j); }));
await browser.close(); web.close(); process.exit(bad);
