import * as THREE from 'three';
import type { Game } from '../../game/game.ts';
import { AIRFRAMES } from '../../sim/data/airframes.ts';
import { CATS, DECK, HANGAR, LIFTS, SPOTS, STRIP } from '../../sim/data/layout.ts';
import { placePoly } from '../../sim/core/geom.ts';
import type { TableView } from '../contracts.ts';
import { poseNow } from './frames.ts';

/** Stand-in for the real table until it lands: both decks as plain outlines, redrawn ten times a second. */
export function placeholderTable(_game: Game): TableView {
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d')!, tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, side: THREE.DoubleSide })), object = new THREE.Group(); object.add(mesh);
  const dom = document.createElement('div'); dom.style.cssText = 'position:absolute;inset:0;pointer-events:none;color:#d5deda;font:13px "B612",system-ui;padding:12px';
  let W = 1, H = 1, next = 0;
  const p = { x: 0, y: 0, z: 0, h: 0 };
  return {
    object, dom, cursor: 'default',
    resize(w, h) { W = w; H = h; canvas.width = w; canvas.height = h; tex.dispose(); mesh.scale.set(w, -h, 1); mesh.position.set(w / 2, h / 2, 0); next = 0; },
    update(f) {
      if (f.now < next) return; next = f.now + 0.1;
      const s = Math.min((W - 472) / 168, (H - 300) / 102), st = f.game.state; g.fillStyle = '#0a1114'; g.fillRect(0, 0, W, H);
      const deck = (ox: number, oy: number, level: 0 | 1): void => {
        const X = (x: number): number => ox + (x + 84) * s, Y = (y: number): number => oy + (y + 27) * s;
        g.strokeStyle = '#93a3a4'; g.fillStyle = level ? '#1c2629' : '#2a3538'; g.lineWidth = 2; g.beginPath();
        if (level === 0) DECK.outline.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); else g.rect(X(HANGAR.x0), Y(HANGAR.y0), (HANGAR.x1 - HANGAR.x0) * s, (HANGAR.y1 - HANGAR.y0) * s);
        g.closePath(); g.fill(); g.stroke(); g.strokeStyle = '#5e6f73'; g.lineWidth = 1;
        if (level === 0) { g.lineWidth = 1.5; for (const l of [[STRIP.from, STRIP.to], [CATS.C1.from, CATS.C1.to], [CATS.C2.from, CATS.C2.to]] as const) { g.beginPath(); g.moveTo(X(l[0].x), Y(l[0].y)); g.lineTo(X(l[1].x), Y(l[1].y)); g.stroke(); } }
        for (const L of Object.values(LIFTS)) g.strokeRect(X(L.x - L.l / 2), Y(L.y - L.w / 2), L.l * s, L.w * s);
        g.fillStyle = '#8b9a9b'; g.font = '11px "B612 Mono",monospace'; g.textAlign = 'center';
        for (const q of SPOTS) if (q.level === level && q.kind !== 'cat') g.fillText(q.id, X(q.x), Y(q.y) + 3);
        for (const d of st.drones) if (d.level === level && d.frame === 'ship') {
          poseNow(d.pose, f.alpha, p); const a = AIRFRAMES[d.type], poly = placePoly(d.fold < 0.5 ? a.spread : a.parked, p.x, p.y, p.h);
          g.fillStyle = '#d5deda'; g.beginPath(); poly.forEach((q, i) => (i ? g.lineTo(X(q.x), Y(q.y)) : g.moveTo(X(q.x), Y(q.y)))); g.fill();
          g.fillStyle = '#d5deda'; g.fillText(d.tail, X(p.x), Y(p.y) + 7 * s + 4);
        }
      };
      deck(132, 52, 0); deck(132, 52 + 54 * s + 24, 1); tex.needsUpdate = true;
      dom.textContent = `${new Date(st.time * 1000).toISOString().slice(11, 19)}   ${f.game.paused ? 'paused' : f.game.speed + 'x'}`;
    },
    pointer: () => false, key: () => false,
  };
}
