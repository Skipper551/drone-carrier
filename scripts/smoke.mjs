#!/usr/bin/env node
/** Opens every scenario of ./dist in one browser, lets it run and looks at the console. Fails on any error or an empty table. */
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
for (const sc of names) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 } }), errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack ?? e))); page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) errors.push(m.text()); });
  try {
    await page.goto(`http://127.0.0.1:${web.address().port}/?scenario=${sc}&view=table`); await page.waitForFunction(() => window.__dc, null, { timeout: 20000 });
    await page.evaluate(() => window.__dc.skip(20)); await page.waitForTimeout(700);
    const panels = await page.evaluate(() => [...document.querySelectorAll('.dc .panel')].filter((e) => e.textContent.trim().length > 3).length); if (panels < 5) errors.push(`only ${panels} panels show anything`);
  } catch (e) { errors.push(String(e)); }
  if (errors.length) { bad = 1; console.log(`== smoke FAILED in ${sc}: ${[...new Set(errors)].slice(0, 3).join('\n').slice(0, 900)}`); } else console.log(`smoke: ${sc} clean`);
  await page.close();
}
await browser.close(); web.close(); process.exit(bad);
