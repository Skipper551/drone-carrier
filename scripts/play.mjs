#!/usr/bin/env node
/**
 * Play the real game from the command line. Keeps one browser open between commands.
 *
 *   node scripts/play.mjs open [query] [--size 1440x900] [--name me]   serve ./dist and open it
 *   node scripts/play.mjs shot out.png          screenshot
 *   node scripts/play.mjs click X Y | dbl X Y | rclick X Y | move X Y
 *   node scripts/play.mjs drag X1 Y1 X2 Y2 [holdMs]
 *   node scripts/play.mjs key Tab | type "text" | wheel DY [X Y] | wait SECONDS
 *   node scripts/play.mjs eval "js expression"  prints JSON
 *   node scripts/play.mjs log                   console errors and warnings so far
 *   node scripts/play.mjs text                  visible text on the page
 *   node scripts/play.mjs close
 * Several commands can be chained with "--":  click 10 10 -- wait 1 -- shot a.png
 * Use --name to run several browsers at once (each agent should pick its own name).
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, appendFileSync, openSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

let argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf('--' + n); if (i < 0) return d; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const name = opt('name', process.env.PLAY_NAME ?? 'default');
const size = opt('size', '1440x900').split('x').map(Number);
const dir = join(tmpdir(), 'dc-play', name); mkdirSync(dir, { recursive: true });
const metaFile = join(dir, 'meta.json'), logFile = join(dir, 'console.log');
const freePort = () => new Promise((ok) => { const s = createServer(); s.listen(0, () => { const p = s.address().port; s.close(() => ok(p)); }); });
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));

async function open(query = '') {
  if (existsSync(metaFile)) await close();
  if (!existsSync('dist/index.html')) throw new Error('No dist/. Run: npx vite build');
  const web = await freePort(), cdp = await freePort(), out = openSync(join(dir, 'server.log'), 'w');
  const server = spawn('npx', ['vite', 'preview', '--port', String(web), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { detached: true, stdio: ['ignore', out, out] });
  const chrome = spawn(process.env.CHROME ?? '/usr/bin/google-chrome', ['--headless=new', '--no-sandbox', `--remote-debugging-port=${cdp}`, `--user-data-dir=${join(dir, 'profile')}`,
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-proxy-server', '--mute-audio', '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', `--window-size=${size.join(',')}`, 'about:blank'], { detached: true, stdio: ['ignore', out, out] });
  server.unref(); chrome.unref();
  const meta = { web, cdp, server: server.pid, chrome: chrome.pid, size }; writeFileSync(metaFile, JSON.stringify(meta)); writeFileSync(logFile, '');
  for (let i = 0; i < 400; i++) { try { await fetch(`http://127.0.0.1:${cdp}/json/version`); await fetch(`http://127.0.0.1:${web}/`); break; } catch { await sleep(0.1); } }
  await withPage(async (page) => {
    await page.addInitScript(() => {
      window.__log = [];
      for (const k of ['error', 'warn']) { const o = console[k]; console[k] = (...a) => { window.__log.push(k + ': ' + a.map(String).join(' ').slice(0, 600)); o.apply(console, a); }; }
      addEventListener('error', (e) => window.__log.push('uncaught: ' + e.message + ' ' + (e.error?.stack ?? '')));
      addEventListener('unhandledrejection', (e) => window.__log.push('rejection: ' + (e.reason?.stack ?? e.reason)));
    });
    await page.goto(`http://127.0.0.1:${web}/${query && !query.startsWith('?') ? '?' : ''}${query}`);
  });
  console.log(`open on http://127.0.0.1:${web}/${query}`);
}
async function withPage(fn) {
  const meta = JSON.parse(readFileSync(metaFile, 'utf8'));
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${meta.cdp}`, { timeout: 60000 });
  try {
    const page = b.contexts()[0].pages()[0]; await page.setViewportSize({ width: meta.size[0], height: meta.size[1] });
    page.setDefaultTimeout(60000); return await fn(page);
  } finally { await b.close(); }
}
async function close() {
  const meta = JSON.parse(readFileSync(metaFile, 'utf8'));
  for (const p of [meta.chrome, meta.server]) { try { process.kill(-p, 'SIGKILL'); } catch { /* already gone */ } }
  rmSync(metaFile, { force: true }); rmSync(join(dir, 'profile'), { recursive: true, force: true });
}
async function run(page, [cmd, ...a]) {
  const n = a.map(Number);
  switch (cmd) {
    case 'shot': { const p = resolve(a[0] ?? 'shot.png'); mkdirSync(dirname(p), { recursive: true }); await page.screenshot({ path: p, timeout: 60000 }); console.log(p); break; }
    case 'click': await page.mouse.move(n[0], n[1]); await sleep(0.15); await page.mouse.click(n[0], n[1], { delay: 60 }); break;
    case 'dbl': await page.mouse.dblclick(n[0], n[1]); break;
    case 'rclick': await page.mouse.move(n[0], n[1]); await sleep(0.15); await page.mouse.click(n[0], n[1], { button: 'right', delay: 60 }); break;
    case 'move': await page.mouse.move(n[0], n[1], { steps: 4 }); break;
    case 'drag': await page.mouse.move(n[0], n[1]); await sleep(0.2); await page.mouse.down(); await sleep(0.15); await page.mouse.move((n[0] + n[2]) / 2, (n[1] + n[3]) / 2, { steps: 5 }); await page.mouse.move(n[2], n[3], { steps: 5 }); await sleep((n[4] ?? 300) / 1000); await page.mouse.up(); break;
    case 'down': await page.mouse.move(n[0], n[1]); await page.mouse.down(); break;
    case 'up': await page.mouse.up(); break;
    case 'key': await page.keyboard.press(a[0], { delay: 60 }); break;
    case 'type': await page.keyboard.type(a.join(' ')); break;
    case 'wheel': if (a.length > 2) await page.mouse.move(n[1], n[2]); await page.mouse.wheel(0, n[0]); break;
    case 'wait': await sleep(n[0]); break;
    case 'goto': { const m = JSON.parse(readFileSync(metaFile, 'utf8')); await page.goto(`http://127.0.0.1:${m.web}/${a[0] ?? ''}`); break; }
    case 'eval': console.log(JSON.stringify(await page.evaluate(a.join(' ')), null, 1)); break;
    case 'text': console.log(await page.evaluate(() => document.body.innerText)); break;
    case 'log': console.log((await page.evaluate(() => window.__log ?? [])).join('\n') || '(clean)'); break;
    default: throw new Error('Unknown command: ' + cmd);
  }
}
const groups = [[]]; for (const w of argv) w === '--' ? groups.push([]) : groups.at(-1).push(w);
if (groups[0][0] === 'open') { await open(groups[0][1]); groups.shift(); }
if (groups[0]?.[0] === 'close') { await close(); } else if (groups.length) await withPage(async (page) => { for (const g of groups) if (g.length) await run(page, g); });
process.exit(0);
