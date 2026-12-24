import * as THREE from 'three';
import { Game } from '../../game/game.ts';
import { compDef, SCENARIOS, type Order } from '../../sim/index.ts';
import { strikeShip, type StrikeKind } from '../../sim/systems/damage/api.ts';
import type { Frame, SheetPointer } from '../contracts.ts';
import { BUSY, dress } from './demo.ts';
import { Table } from './table.ts';

/** Bench for the command table alone: an orthographic camera with one unit to the pixel. */
export function startTableDev(root: HTMLElement): void {
  const p = new URLSearchParams(location.search), game = new Game(), demo = p.get('demo'); root.replaceChildren(); root.style.cssText = 'position:fixed;inset:0;display:block';
  game.maxCatchUp = 1; game.start(demo ? BUSY : SCENARIOS[p.get('scenario') ?? 'sandbox'] ?? SCENARIOS.sandbox!, Number(p.get('seed') ?? 1)); if (demo) dress(game);
  game.paused = p.get('paused') === '1'; game.speed = (Number(p.get('speed')) || 1) as 1 | 2 | 4; if (p.get('layer')) game.ui.layer = p.get('layer') as typeof game.ui.layer; if (p.get('scale')) game.settings.uiScale = Number(p.get('scale'));
  game.skip(Number(p.get('skip') ?? 0));
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }), scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(0, 1, 0, 1, -10, 10), table = new Table(game);
  renderer.info.autoReset = false; renderer.setClearColor(0x0a1114); renderer.domElement.style.cssText = 'position:absolute;inset:0;touch-action:none;outline:none'; scene.add(table.object); root.append(renderer.domElement, table.dom);
  const resize = (): void => { const w = innerWidth, h = innerHeight; renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.setSize(w, h); cam.left = 0; cam.right = w; cam.top = 0; cam.bottom = h; cam.updateProjectionMatrix(); table.resize(w, h); };
  resize(); addEventListener('resize', resize);
  let last = performance.now() / 1000; const frame: Frame = { game, dt: 0, now: last, alpha: 0, lookUp: 0 };
  const send = (kind: SheetPointer['kind'], e: MouseEvent, delta = 0): void => { table.pointer({ kind, x: e.clientX, y: e.clientY, button: e.button, shift: e.shiftKey, alt: e.altKey, ctrl: e.ctrlKey || e.metaKey, delta, touch: (e as PointerEvent).pointerType === 'touch' }, frame); };
  const el = renderer.domElement;
  el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); send('down', e); }); el.addEventListener('pointermove', (e) => send('move', e)); el.addEventListener('pointerup', (e) => send('up', e)); el.addEventListener('pointercancel', (e) => send('cancel', e));
  el.addEventListener('pointerleave', (e) => send('leave', e)); el.addEventListener('dblclick', (e) => send('double', e)); el.addEventListener('contextmenu', (e) => { e.preventDefault(); send('context', e); }); el.addEventListener('wheel', (e) => { e.preventDefault(); send('wheel', e, e.deltaY); }, { passive: false });
  addEventListener('keydown', (e) => { if (table.key(e, frame)) e.preventDefault(); });
  const loop = (): void => {
    const now = performance.now() / 1000; frame.dt = Math.min(0.25, now - last); frame.now = now; last = now; game.update(frame.dt); frame.alpha = game.alpha; table.update(frame); el.style.cursor = table.cursor;
    renderer.info.reset(); renderer.render(scene, cam); requestAnimationFrame(loop);
  };
  /** One hit by the simulation's own hand, in the middle of a room. */
  const hit = (comp: string, kind: StrikeKind = 'missile', energy = 1): void => { const d = compDef(comp); strikeShip(game.state, { x: (d.x0 + d.x1) / 2 + 3, y: (d.y0 + d.y1) / 2, level: d.level, energy, kind, because: null }); };
  Object.assign(window, { __dc: { game, table, hit, order: (o: Order) => game.order(o), skip: (s: number) => game.skip(s), stats: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, stepMs: game.stepMs }) } }); loop();
}
