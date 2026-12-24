import * as THREE from 'three';
import type { Game } from '../../game/game.ts';
import { q, type BusId, type Drone, type SimState } from '../../sim/index.ts';
import { BUSES, LINES, POWER } from '../../sim/data/power.ts';
import type { Mesher } from '../models/mesher.ts';
import { stripStatus } from '../table/ctx.ts';
import { C, css } from '../table/theme.ts';
import { BOARD, ROOM, WARN } from './plan.ts';
import { panel, PANEL, PLOT, plot } from './plot.ts';
import { PAINT } from './room.ts';

const TAU = Math.PI * 2, KN = 0.514444, W = 640, H = 256;
type G2 = CanvasRenderingContext2D;
interface Desk { id: 'engineering' | 'air' | 'sensors' | 'helm'; name: string; x: number; z: number; turn: number; draw(g: G2, s: Readonly<SimState>, now: number): void }

const mono = (g: G2, px: number, bold = false): void => { g.font = `${bold ? 700 : 400} ${px}px "B612 Mono", monospace`; };
const txt = (g: G2, t: string, x: number, y: number, col: number = C.ink, align: CanvasTextAlign = 'left'): void => { g.fillStyle = css(col); g.textAlign = align; g.fillText(t, x, y); };
const kn = (v: number): number => Math.round(v / KN), deg3 = (r: number): string => String(((Math.round((r * 180) / Math.PI) % 360) + 360) % 360).padStart(3, '0');
function head(g: G2, name: string): void { g.fillStyle = css(C.ground); g.fillRect(0, 0, W, H); g.fillStyle = css(C.dim); g.fillRect(16, 34, W - 32, 1.5); g.font = '700 17px "B612", sans-serif'; txt(g, name.toUpperCase(), 16, 25, C.dim); }

const SHORT: Record<BusId, string> = { propulsion: 'PROP', catapults: 'CATS', charging: 'CHRG', sensors: 'SENS', weapons: 'WPNS', life: 'LIFE' };
/** Six buses, asked for against supplied, then the capacitor bank and the reactor. */
function engineering(g: G2, s: Readonly<SimState>): void {
  head(g, 'Engineering'); const p = s.power, used = BUSES.reduce((n, b) => n + p.got[b], 0); mono(g, 19, true); txt(g, `${used}/${p.available}`, W - 16, 25, used >= p.available ? C.caution : C.ink, 'right');
  LINES.forEach((b, i) => { const x = 22 + i * 86, n = POWER.max[b], h = 150 / n; for (let k = 0; k < n; k++) { const y = 206 - (k + 1) * h, got = k < p.got[b], want = k < p.want[b]; if (got) { g.fillStyle = css(C.ink, 0.9); g.fillRect(x, y + 2, 46, h - 4); } else { g.strokeStyle = css(want ? C.caution : C.deckLine, want ? 1 : 0.6); g.lineWidth = want ? 2 : 1; g.strokeRect(x + 1, y + 3, 44, h - 6); } } mono(g, 15); txt(g, SHORT[b], x + 23, 230, C.dim, 'center'); });
  const bar = (x: number, v: number, name: string, col: number, mark?: number): void => { g.strokeStyle = css(C.deckLine); g.lineWidth = 1; g.strokeRect(x, 56, 40, 150); g.fillStyle = css(col, 0.9); g.fillRect(x + 3, 203 - 144 * v, 34, 144 * v); if (mark !== undefined) { g.fillStyle = css(C.caution); g.fillRect(x - 5, 203 - 144 * mark, 50, 2); } mono(g, 15); txt(g, name, x + 20, 230, C.dim, 'center'); };
  bar(478, p.capacitor, 'BANK', C.ink); bar(552, p.scram > 0 ? 1 : p.heat, 'HEAT', p.scram > 0 ? C.bad : p.heat > POWER.push.warnAt ? C.caution : C.ink, POWER.push.warnAt); if (p.scram > 0) { mono(g, 18, true); txt(g, `SCRAM ${Math.ceil(p.scram)} s`, W / 2, 25, C.bad, 'center'); }
}
const PHASE: Record<string, string> = { launch: 'climbing', transit: 'outbound', station: 'on station', return: 'returning', marshal: 'holding', final: 'on final', rollout: 'aboard', bolter: 'bolter', waveOff: 'going round', hover: 'hover' };
/** Everyone in the air, next to land first, with what they have to spare. */
function airOps(g: G2, s: Readonly<SimState>): void {
  head(g, 'Air operations'); const air = s.drones.filter((d) => d.place.kind === 'air'), rank = (d: Drone): number => (d.phase === 'final' ? -1 : s.deck.stack.indexOf(d.id) >= 0 ? s.deck.stack.indexOf(d.id) : 50 + d.id); air.sort((a, b) => rank(a) - rank(b));
  mono(g, 20, true); if (!air.length) txt(g, 'Nobody airborne', 16, 70, C.dim);
  air.slice(0, 6).forEach((d, i) => { const y = 64 + i * 30, m = q.marginSeconds(s as SimState, d), bad = m < 0; mono(g, 20, true); txt(g, d.tail, 16, y); mono(g, 17); txt(g, PHASE[d.phase] ?? d.phase, 100, y, C.dim); g.strokeStyle = css(C.deckLine); g.strokeRect(250, y - 13, 92, 12); g.fillStyle = css(bad ? C.bad : d.battery < 0.25 ? C.caution : C.ink); g.fillRect(252, y - 11, 88 * d.battery, 8); txt(g, bad ? 'SHORT' : `${Math.floor(m / 60)}:${String(Math.floor(m % 60)).padStart(2, '0')}`, 412, y, bad ? C.bad : C.dim, 'right'); });
  const st = stripStatus(s as SimState).status, foul = st === 'foul' || st === 'closed', use = st === 'use'; g.fillStyle = css(st === 'closed' ? C.bad : st === 'foul' ? C.caution : use ? C.ink : C.deck); g.fillRect(436, 54, 188, 62); mono(g, 24, true); txt(g, { closed: 'CLOSED', foul: 'FOUL', use: 'IN USE', clear: 'CLEAR' }[st], 530, 93, foul || use ? C.ground : C.ink, 'center'); mono(g, 14); txt(g, 'STRIP', 436, 48, C.dim);
  const last = s.drones.filter((d) => d.landing && d.landing.wire > 0 && d.phase === 'none').sort((a, b) => b.phaseT - a.phaseT)[0]; mono(g, 14); txt(g, 'CATAPULTS', 436, 142, C.dim); s.deck.cats.forEach((c, i) => { mono(g, 17); txt(g, `${c.id} ${c.health <= 0 ? 'OUT' : c.phase === 'idle' ? 'ready' : c.phase}`, 436, 166 + i * 24, c.health <= 0 ? C.bad : C.ink); }); if (last?.landing) { mono(g, 14); txt(g, 'LAST TRAP', 436, 214, C.dim); mono(g, 17); txt(g, `${last.tail} wire ${last.landing.wire}`, 436, 238); }
}
/** The picture as the sensors have it: bow up, blurred by how sure they are. */
function sensors(g: G2, s: Readonly<SimState>, now: number): void {
  head(g, 'Sensors'); const cx = 210, cy = 142, R = 102, range = 16000, sh = s.ship; g.save(); g.beginPath(); g.rect(0, 38, 420, H - 38); g.clip(); g.strokeStyle = css(C.deckLine, 0.8); g.lineWidth = 1; for (const k of [0.33, 0.67, 1]) { g.beginPath(); g.arc(cx, cy, R * k, 0, TAU); g.stroke(); } g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, cy - R); g.stroke();
  if (s.sensors.radar === 'on' && s.power.got.sensors > 0) { const a = (now * 1.1) % TAU; for (let i = 0; i < 14; i++) { g.fillStyle = css(C.ink, 0.075 * (1 - i / 14)); g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R, a - Math.PI / 2 - (i + 1) * 0.055, a - Math.PI / 2 - i * 0.055); g.fill(); } }
  const at = (x: number, y: number): [number, number] => { const dx = x - sh.x, dy = y - sh.y, si = Math.sin(sh.heading), co = Math.cos(sh.heading), f = dx * si + dy * co, r = dx * co - dy * si, l = Math.hypot(f, r), k = (Math.min(l, range) / range) * (R / Math.max(l, 1)); return [cx + r * k, cy - f * k]; };
  for (const c of s.contacts) { const [x, y] = at(c.x, c.y), who = c.playerId ?? c.guess, col = who === 'hostile' ? C.bad : C.ink; g.strokeStyle = css(col, 0.55); g.lineWidth = 1; g.beginPath(); g.arc(x, y, Math.max(4, (c.err / range) * R), 0, TAU); g.stroke(); g.fillStyle = css(col); if (who === 'hostile') { g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 6, y); g.lineTo(x, y + 6); g.lineTo(x - 6, y); g.fill(); } else if (who === 'unknown') { mono(g, 16, true); txt(g, '?', x, y + 6, C.ink, 'center'); } else g.fillRect(x - 4, y - 4, 8, 8); }
  for (const d of s.drones) if (d.place.kind === 'air') { const p = d.link === 'lost' ? d.lastKnown : d.pose, [x, y] = at(p.x, p.y); g.strokeStyle = css(C.ink, d.link === 'lost' ? 0.4 : 1); g.lineWidth = 2; g.beginPath(); g.moveTo(x - 5, y + 4); g.lineTo(x, y - 5); g.lineTo(x + 5, y + 4); g.stroke(); } g.restore();
  mono(g, 14); txt(g, 'CONTACTS', 440, 58, C.dim); mono(g, 26, true); txt(g, String(s.contacts.length), 440, 88); const unk = s.contacts.filter((c) => (c.playerId ?? c.guess) === 'unknown').length; mono(g, 17); txt(g, unk ? `${unk} unknown` : 'all named', 480, 86, unk ? C.caution : C.dim);
  mono(g, 14); txt(g, 'DATA LINKS', 440, 122, C.dim); const n = { good: 0, weak: 0, lost: 0 }; for (const d of s.drones) if (d.place.kind === 'air') n[d.link]++; mono(g, 17); txt(g, `${n.good} good`, 440, 146); txt(g, `${n.weak} weak`, 440, 170, n.weak ? C.caution : C.dim); txt(g, `${n.lost} lost`, 440, 194, n.lost ? C.bad : C.dim); mono(g, 14); txt(g, s.sensors.radar === 'on' ? 'RADAR ON  16 km' : 'RADAR SILENT', 440, 232, C.dim);
}
export const DIAL = { x: 150, y: 146, r: 98 };
/** Bow up: a dial for course and speed that can be pressed, and the wind she feels. */
function helm(g: G2, s: Readonly<SimState>): void {
  head(g, 'Helm'); const S = s.ship, { x: cx, y: cy, r: R } = DIAL; g.strokeStyle = css(C.deckLine); g.lineWidth = 1; for (const k of [10, 20, 30]) { g.beginPath(); g.arc(cx, cy, (R * k) / 30, 0, TAU); g.stroke(); }
  for (let d = 0; d < 360; d += 30) { const a = (d * Math.PI) / 180 - S.heading, c = Math.sin(a), k = -Math.cos(a), l = d % 90 ? 6 : 11; g.strokeStyle = css(C.dim); g.lineWidth = d % 90 ? 1 : 2; g.beginPath(); g.moveTo(cx + c * R, cy + k * R); g.lineTo(cx + c * (R - l), cy + k * (R - l)); g.stroke(); if (d % 90 === 0) { mono(g, 15, true); txt(g, 'NESW'[d / 90]!, cx + c * (R - 22), cy + k * (R - 22) + 5, C.dim, 'center'); } }
  const w = s.env.windFrom - S.heading, wx = cx + Math.sin(w) * R, wy = cy - Math.cos(w) * R; g.strokeStyle = css(C.wind); g.lineWidth = 3; g.beginPath(); g.moveTo(wx, wy); g.lineTo(cx + Math.sin(w) * R * 0.62, cy - Math.cos(w) * R * 0.62); g.stroke(); g.beginPath(); g.arc(wx, wy, 5, 0, TAU); g.fillStyle = css(C.wind); g.fill();
  const o = S.orderedHeading - S.heading, or = (R * S.orderedSpeed) / (30 * KN); g.strokeStyle = css(C.select); g.lineWidth = 2; g.beginPath(); g.arc(cx + Math.sin(o) * or, cy - Math.cos(o) * or, 8, 0, TAU); g.stroke(); g.lineWidth = 4; g.strokeStyle = css(C.ink); g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, cy - (R * S.speed) / (30 * KN)); g.stroke();
  const row = (y: number, a: string, b: string, c?: string, col: number = C.ink): void => { mono(g, 14); txt(g, a, 300, y, C.dim); mono(g, 30, true); txt(g, b, 300, y + 30, col); if (c) { mono(g, 17); txt(g, c, 300 + g.measureText(b).width * 1.78 + 12, y + 28, C.dim); } };
  row(58, 'HEADING', deg3(S.heading), `> ${deg3(S.orderedHeading)}`); row(122, 'SPEED', String(kn(S.speed)).padStart(2, ' '), `> ${kn(S.orderedSpeed)} kn`); row(186, 'HEEL', `${Math.abs((S.roll * 180) / Math.PI).toFixed(1)}`, S.roll > 0.005 ? 'stbd' : S.roll < -0.005 ? 'port' : '');
  mono(g, 14); txt(g, 'STRIP', 486, 58, C.dim); txt(g, 'CATAPULTS', 486, 146, C.dim); const v = (y: number, d: { head: number; cross: number }): void => { mono(g, 17); txt(g, `head  ${String(kn(d.head)).padStart(3)}`, 486, y); txt(g, `cross ${String(Math.abs(kn(d.cross))).padStart(3)}${d.cross > 0.3 ? 'S' : d.cross < -0.3 ? 'P' : ' '}`, 486, y + 24, C.wind); }; v(82, S.wod.strip); v(170, S.wod.cat);
}
/** Ship's time. The hour itself moves with the simulation, so nothing is added to it. */
export function clockText(hour: number): string { const t = Math.floor(hour * 3600 + 1e-3) % 86400, f = (n: number): string => String(Math.floor(n)).padStart(2, '0'); return `${f(t / 3600)}:${f((t / 60) % 60)}:${f(t % 60)}`; }
function overhead(g: G2, s: Readonly<SimState>): void {
  g.fillStyle = css(C.ground); g.fillRect(0, 0, 1024, 72); const f = (n: number): string => String(Math.floor(n)).padStart(2, '0'), S = s.ship; const cell = (x: number, a: string, b: string, col: number = C.ink): void => { mono(g, 15); txt(g, a, x, 45, C.dim); const w = g.measureText(a).width; mono(g, 40, true); txt(g, b, x + w + 12, 52, col); };
  cell(28, 'TIME', clockText(s.env.hour)); cell(330, 'HDG', deg3(S.heading)); cell(488, 'KN', f(kn(S.speed))); const from = S.wod.from, side = Math.sin(from) >= 0 ? 'S' : 'P', a = Math.abs((Math.atan2(Math.sin(from), Math.cos(from)) * 180) / Math.PI); cell(610, 'WIND OVER DECK', `${f(kn(S.wod.speed))} ${side}${f(a / 10)}0`, C.wind);
}

/** Desk positions in the room. `turn` is about the vertical: 0 faces starboard, towards the table. */
export const DESKS: Desk[] = [
  { id: 'engineering', name: 'Engineering', x: -5.47, z: -0.3, turn: Math.PI / 2, draw: engineering }, { id: 'air', name: 'Air operations', x: -2.5, z: -2.98, turn: 0, draw: airOps },
  { id: 'sensors', name: 'Sensors', x: 2.5, z: -2.98, turn: 0, draw: sensors }, { id: 'helm', name: 'Helm', x: 5.47, z: -0.3, turn: -Math.PI / 2, draw: helm },
];
const SW = 1.5, SH = 0.6, FACE = { y: 1.09, z: 0.235, tilt: 0.375 };

/** Desk bodies, merged into the room. */
export function buildDesks(m: Mesher): void {
  for (const d of DESKS) m.at(d.x, ROOM.pit, d.z, () => {
    m.paint(PAINT.console).at(0, 0.36, 0.26, () => m.box(1.98, 0.72, 0.5, 0.03)); m.paint(PAINT.consoleDark).at(0, 0.05, 0.3, () => m.box(1.9, 0.1, 0.46)); m.paint(PAINT.console).at(0, 0.755, 0.48, () => m.box(2.06, 0.055, 0.5, 0.012), 0.06); m.paint(PAINT.edge).at(0, 0.742, 0.735, () => m.box(2.04, 0.03, 0.022, 0.008), 0.06);
    // Display hood, leaning back towards the player's eye.
    m.at(0, FACE.y, FACE.z - 0.055, () => { m.paint(PAINT.console).box(SW + 0.42, SH + 0.12, 0.09, 0.02); m.paint(PAINT.black).at(0, 0, 0.043, () => m.box(SW + 0.07, SH + 0.07, 0.012, 0.004)); for (const s of [-1, 1]) { m.paint(PAINT.consoleDark).at(s * (SW / 2 + 0.115), 0, 0.045, () => m.box(0.11, SH - 0.04, 0.008)); for (let i = 0; i < 6; i++) { m.paint(i === 4 && s > 0 ? { color: 0xd89a3a, glow: 0.7 } : { color: 0x6e7979, rough: 0.5 }).at(s * (SW / 2 + 0.115), 0.21 - i * 0.082, 0.053, () => m.box(0.05, 0.028, 0.012, 0.004)); } } }, -FACE.tilt);
    m.paint(PAINT.consoleDark).at(-0.32, 0.79, 0.52, () => m.box(0.56, 0.018, 0.19, 0.006), 0.06); m.paint({ color: 0x3a4244, rough: 0.7 }); for (let r = 0; r < 4; r++) for (let k = 0; k < 11; k++) m.at(-0.55 + k * 0.046, 0.804 - r * 0.0025, 0.455 + r * 0.043, () => m.box(0.036, 0.01, 0.033), 0.06);
    if (d.id === 'helm') { m.paint(PAINT.black).at(0.38, 0.83, 0.56, () => m.at(0, 0, 0, () => { const N = 18; for (let i = 0; i < N; i++) { const a = (i / N) * TAU, b = ((i + 1) / N) * TAU; m.bar([Math.cos(a) * 0.13, Math.sin(a) * 0.13, 0], [Math.cos(b) * 0.13, Math.sin(b) * 0.13, 0], 0.014, 6); } for (let i = 0; i < 3; i++) m.bar([0, 0, 0], [Math.cos((i / 3) * TAU) * 0.13, Math.sin((i / 3) * TAU) * 0.13, 0], 0.01, 5); }), -0.7); }
    else { m.paint(PAINT.black).at(0.34, 0.79, 0.52, () => m.box(0.3, 0.02, 0.2, 0.006), 0.06); m.paint(PAINT.white).at(0.72, 0.788, 0.5, () => m.box(0.21, 0.006, 0.28), 0.06, 0.2); }
    m.paint(PAINT.cable).pipe([[0.7, 0.75, 0.1], [0.9, 0.5, 0.03], [0.92, 0.05, 0.03]], 0.02, 5);
  }, 0, d.turn);
  // The strip over the port windows.
  m.paint(PAINT.console).at(0, 2.235, -2.86, () => m.box(3.1, 0.26, 0.1, 0.02), 0.3);
}

/** Live displays: each its own small canvas, one upload a frame at most, and only while looked at. */
export class Stations {
  readonly group = new THREE.Group(); readonly helm: THREE.Mesh; readonly warn: THREE.Mesh; readonly board: THREE.Mesh; private next = 0; private due: number[] = []; private list: { mesh: THREE.Mesh; g: G2; tex: THREE.CanvasTexture; draw(g: G2, s: Readonly<SimState>, now: number): void; hz: number }[] = [];
  readonly level = { value: 1 }; private box = new THREE.Box3(); private v = new THREE.Vector3();
  constructor(readonly game: Game) {
    const add = (w: number, h: number, pw: number, ph: number, draw: Desk['draw'], hz: number): THREE.Mesh => { const cv = document.createElement('canvas'); cv.width = pw; cv.height = ph; const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; tex.anisotropy = 4; const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })); this.list.push({ mesh, g: cv.getContext('2d')!, tex, draw, hz }); this.due.push(0); this.group.add(mesh); return mesh; };
    let helmMesh: THREE.Mesh | null = null;
    for (const d of DESKS) { const mesh = add(SW, SH, W, H, d.draw, d.id === 'sensors' ? 6 : 4), o = new THREE.Object3D(); o.rotation.y = d.turn; o.position.set(d.x, ROOM.pit, d.z); mesh.position.set(0, FACE.y, FACE.z); mesh.rotation.x = -FACE.tilt; mesh.name = d.id; o.add(mesh); this.group.add(o); if (d.id === 'helm') helmMesh = mesh; }
    const strip = add(2.9, 0.204, 1024, 72, overhead, 2); strip.position.set(0, 2.219, -2.806); strip.rotation.x = 0.3; strip.name = 'overhead'; this.helm = helmMesh!;
    this.board = add(BOARD.w, BOARD.h, PLOT.w, PLOT.h, plot, 2); this.board.position.set(BOARD.x + 0.008, BOARD.y, BOARD.z); this.board.rotation.y = Math.PI / 2; this.board.name = 'damage';
    this.warn = add(WARN.w, WARN.h, PANEL.w, PANEL.h, (g, _s, now) => panel(g, game.alarm, now), 8); this.warn.position.set(WARN.x, WARN.y - 0.011, WARN.z + 0.036); this.warn.rotation.x = WARN.tilt; this.warn.name = 'warnings'; this.group.updateMatrixWorld(true); this.all();
  }
  private all(): void { for (const l of this.list) { l.draw(l.g, this.game.state, 0); l.tex.needsUpdate = true; } }
  update(now: number, frustum: THREE.Frustum): void {
    // Power short: displays dim with the lamps, but the last to go. The damage plot has its own battery.
    for (const l of this.list) { (l.mesh.material as THREE.MeshBasicMaterial).color.setScalar(l.mesh === this.board ? Math.max(0.5, this.level.value) : this.level.value); }
    for (let i = 0; i < this.list.length; i++) { const k = (this.next + i) % this.list.length, l = this.list[k]!; if (now < this.due[k]!) continue; l.mesh.getWorldPosition(this.v); this.box.setFromCenterAndSize(this.v, new THREE.Vector3(1.4, 0.8, 1.4)); if (!frustum.intersectsBox(this.box)) continue; l.draw(l.g, this.game.state, now); l.tex.needsUpdate = true; this.due[k] = now + 1 / l.hz; this.next = k + 1; return; }
  }
  /** Course and speed for a press on the helm dial, or null outside it. */
  press(uv: { x: number; y: number }): { heading: number; speed: number } | null {
    const x = uv.x * W - DIAL.x, y = DIAL.y - (1 - uv.y) * H, r = Math.hypot(x, y); if (r > DIAL.r * 1.15) return null; const h = this.game.state.ship.heading + Math.atan2(x, y), v = Math.round((Math.min(r, DIAL.r) / DIAL.r) * 30);
    return { heading: ((h % TAU) + TAU) % TAU, speed: v * KN };
  }
}
