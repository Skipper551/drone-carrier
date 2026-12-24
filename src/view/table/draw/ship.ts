import type { Vec2 } from '../../../sim/index.ts';
import { CATS, DECK, HANGAR, ISLAND, LIFTS, SPOTS, STRIP } from '../../../sim/data/layout.ts';
import type { HoloBatch } from '../batch.ts';
import { onStrip, STRIP_LEN } from '../ctx.ts';
import type { Layout, LevelView } from '../layout.ts';
import { C } from '../theme.ts';

const pts = (v: LevelView, ps: readonly (readonly [number, number])[]): Vec2[] => ps.map(([x, y]) => ({ x: v.x + x * v.s, y: v.y + y * v.s }));
const HULL: Vec2[] = DECK.outline.map(([x, y]) => ({ x, y }));
/** Waterline shape of the levels below the flight deck: fuller aft, a sharp bow. */
const LOWER: [number, number][] = [[-83, -14.5], [-72, -22], [40, -22], [58, -19], [72, -14.5], [82, -5], [84, 0], [82, 5], [72, 14.5], [58, 19], [50, 26], [-72, 26], [-83, 22]];
const LOWEST: [number, number][] = [[-82, -13], [-70, -21.5], [40, -21], [58, -14], [74, -12.6], [82, -3], [84, 0], [82, 3], [74, 12.6], [58, 14], [40, 21], [-22, 22.6], [-70, 21.5], [-82, 13]];

/** Glass: the plain ground with a few hairline scratches, so it reads as a surface and not as a void. */
export function glass(b: HoloBatch, L: Layout): void {
  b.rect(0, 0, L.W, L.H, C.ground);
  let r = 1234567; const n = (): number => { r = (r * 1103515245 + 12345) & 0x7fffffff; return r / 0x7fffffff; };
  for (let i = 0; i < 46; i++) { const x = n() * L.W, y = n() * L.H, a = n() * 0.7 - 0.2, l = 14 + n() * n() * 190; b.line(x, y, x + Math.cos(a) * l, y + Math.sin(a) * l, 0.7, C.edge, 0.035 + n() * 0.05); }
}

/** Everything on the flight deck that is paint or steel and never moves. */
export function flightDeck(b: HoloBatch, v: LevelView): void {
  const X = (x: number): number => v.x + x * v.s, Y = (y: number): number => v.y + y * v.s, k = v.s, big = k > 3.6;
  const hull = pts(v, DECK.outline);
  // Water shadow under the overhang, then the plate.
  b.polyline(hull, 9, C.sea, 1, true); b.poly(hull, C.deck, 1, 'solid', HULL);
  // Plate seams: barely there, they give the eye a scale.
  for (let x = -72; x < 84; x += 12) b.line(X(x), Y(x < -30 ? -24 : -26), X(x), Y(26.5), 1, C.ground, 0.22);
  for (const y of [-13, 13]) b.line(X(-82), Y(y), X(82), Y(y), 1, C.ground, 0.16);
  // Catapult tracks.
  for (const id of ['C1', 'C2'] as const) {
    const c = CATS[id], y = c.from.y;
    b.rect(X(c.from.x - 1), Y(y) - 2.5, (c.to.x - c.from.x + 1) * k, 5, C.ground, 0.55);
    b.line(X(c.from.x - 1), Y(y) - 3, X(c.to.x), Y(y) - 3, 1, C.deckLine, 1); b.line(X(c.from.x - 1), Y(y) + 3, X(c.to.x), Y(y) + 3, 1, C.deckLine, 1);
    // Blast deflector behind the start.
    b.line(X(c.from.x - 5), Y(y - 4), X(c.from.x - 5), Y(y + 4), 3, C.deckLine, 0.9);
    if (big) b.text(id, X(c.from.x - 6.4), Y(y), C.dim, { size: 13, face: 'bold', align: 'r', base: 'middle' });
  }
  // The pad lies over catapult 2: a broken ring with the letter helicopters are used to.
  const pad = SPOTS.find((s) => s.id === 'PAD')!;
  for (let i = 0; i < 4; i++) b.arc(X(pad.x), Y(pad.y), 8.4 * k, i * Math.PI / 2 + 0.22, (i + 1) * Math.PI / 2 - 0.22, 1, C.deckLine, 0.9);
  if (big) { b.line(X(pad.x - 1.6), Y(pad.y - 2.4), X(pad.x + 1.6), Y(pad.y - 2.4), 1.5, C.deckLine, 0.7); b.line(X(pad.x - 1.6), Y(pad.y + 2.4), X(pad.x + 1.6), Y(pad.y + 2.4), 1.5, C.deckLine, 0.7); }
  // Strip numbers and the four wires, spaced around touchdown.
  for (let i = 0; i < 4; i++) { const a = STRIP.touchdown - 7 + i * 5, p = onStrip(a, -STRIP.width / 2), q = onStrip(a, STRIP.width / 2); b.line(X(p.x), Y(p.y), X(q.x), Y(q.y), 1, C.deckLine, 0.75); }
  // Piano keys at the stern end.
  for (let i = -3; i <= 3; i++) { if (!i) continue; const p = onStrip(2, i * 1.75), q = onStrip(8, i * 1.75); b.line(X(p.x), Y(p.y), X(q.x), Y(q.y), Math.max(1.5, k * 0.5), C.deckLine, 0.75); }
  const end = onStrip(STRIP_LEN - 1), e0 = onStrip(STRIP_LEN, -7), e1 = onStrip(STRIP_LEN, 7); void end; b.line(X(e0.x), Y(e0.y), X(e1.x), Y(e1.y), 1, C.deckLine);
  // Island: a solid block with its bridge and mast.
  b.rect(X(ISLAND.x0), Y(ISLAND.y0), (ISLAND.x1 - ISLAND.x0) * k, (ISLAND.y1 - ISLAND.y0) * k, C.ground, 0.72);
  b.frame(X(ISLAND.x0), Y(ISLAND.y0), (ISLAND.x1 - ISLAND.x0) * k, (ISLAND.y1 - ISLAND.y0) * k, 1, C.edge, 0.8);
  if (big) {
    b.frame(X(16), Y(19.6), 8.6 * k, 5.6 * k, 1, C.deckLine, 0.8); b.ring(X(8.6), Y(22.6), 2 * k, 1, C.deckLine, 0.9); b.line(X(8.6), Y(20.6), X(8.6), Y(24.6), 1, C.deckLine, 0.9); b.line(X(6.6), Y(22.6), X(10.6), Y(22.6), 1, C.deckLine, 0.9);
    b.text('BRIDGE', X(20.3), Y(22.4), C.dim, { size: 10, align: 'c', base: 'middle', track: 0.5, a: 0.9 });
  }
  b.polyline(hull, 2, C.edge, 1, true);
  if (big) for (const w of MOUNT_BLISTERS) { b.ring(X(w[0]), Y(w[1]), 1.7 * k, 1, C.edge, 0.75); }
}
const MOUNT_BLISTERS: [number, number][] = [[-34, -26.4], [30, 27], [6, -27], [-22, 27]];

export function hangarDeck(b: HoloBatch, v: LevelView): void {
  const X = (x: number): number => v.x + x * v.s, Y = (y: number): number => v.y + y * v.s, k = v.s, big = k > 3.6;
  const hull = pts(v, LOWER);
  b.poly(hull, C.sea, 1, 'solid', LOWER); b.polyline(hull, 1.5, C.edge, 0.55, true);
  b.rect(X(HANGAR.x0), Y(HANGAR.y0), (HANGAR.x1 - HANGAR.x0) * k, (HANGAR.y1 - HANGAR.y0) * k, C.deck, 0.82);
  // Rooms fore and aft of the hangar, only outlined here: the compartment layer opens them up.
  for (const [x0, y0, x1, y1, name] of [[-82, -14, -70, 22, 'SHOP'], [50, -18, 64, 18, 'SENSORS'], [64, -14, 80, 14, 'CAPACITORS']] as const) {
    b.frame(X(x0), Y(y0), (x1 - x0) * k, (y1 - y0) * k, 1, C.deckLine, 0.6);
    if (big) b.text(name, X((x0 + x1) / 2), Y((y0 + y1) / 2), C.dim, { size: 10, align: 'c', base: 'middle', track: 0.8, a: 0.55, angle: -Math.PI / 2 });
  }
  b.frame(X(HANGAR.x0), Y(HANGAR.y0), (HANGAR.x1 - HANGAR.x0) * k, (HANGAR.y1 - HANGAR.y0) * k, 1.5, C.edge, 0.85);
  // Bay lines: painted dividers along the port row.
  const bays = SPOTS.filter((s) => s.level === 1 && s.kind === 'bay' && s.y < 0).sort((a, b2) => a.x - b2.x);
  for (let i = 0; i + 1 < bays.length; i++) { const x = (bays[i]!.x + bays[i + 1]!.x) / 2; b.line(X(x), Y(-21.6), X(x), Y(-10.2), 1, C.deckLine, 0.75); }
  // Towing lane down the middle.
  b.dashed([{ x: X(-68), y: Y(-1.5) }, { x: X(48), y: Y(-1.5) }], 1, C.deckLine, 0.6, 10, 8);
}

/** The engineering deck is only drawn on the compartment layer. */
export function lowerDeck(b: HoloBatch, v: LevelView): void { const h = pts(v, LOWEST); b.poly(h, C.sea, 1, 'solid', LOWEST); b.polyline(h, 1.5, C.edge, 0.7, true); }

/** Two hairlines join each lift to itself on the deck below. */
export function shafts(b: HoloBatch, a: LevelView, h: LevelView): void {
  for (const l of Object.values(LIFTS)) for (const side of [-1, 1]) {
    const x0 = a.x + (l.x + (side * l.l) / 2) * a.s, x1 = h.x + (l.x + (side * l.l) / 2) * h.s, top = a.y + (l.y + l.w / 2) * a.s, floor = h.y + HANGAR.y0 * h.s, low = h.y + (l.y - l.w / 2) * h.s;
    b.line(x0, top, x1, floor, 1, C.edge, 0.7); b.dashed([{ x: x1, y: floor }, { x: x1, y: low }], 1, C.edge, 0.22, 3, 5);
  }
}
