import type { Level, Vec2 } from '../../sim/index.ts';
import { DECK } from '../../sim/data/layout.ts';
import type { LayerId } from '../../game/game.ts';

export interface Rect { x: number; y: number; w: number; h: number }
export const inRect = (r: Rect, x: number, y: number, pad = 0): boolean => x >= r.x - pad && y >= r.y - pad && x <= r.x + r.w + pad && y <= r.y + r.h + pad;

/** Where everything sits on the sheet. Zones are fixed: nothing reflows while playing. */
export interface Layout {
  W: number; H: number;
  compact: boolean; portrait: boolean;
  /** Sheet pixels per metre on the two decks. */
  s: number;
  top: Rect; stack: Rect;
  /** Both deck plans, or the chart, or the compartments. */
  main: Rect;
  right: Rect; dock: Rect; helm: Rect; sea: Rect; power: Rect; slot: Rect;
  decks: Record<Level, LevelView>;
}
/** Sheet position of the ship's origin on one level, its scale, and how lit it is. */
export interface LevelView { x: number; y: number; s: number; lum: number; a: number }

const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const LEN = DECK.x1 - DECK.x0, DECK_H = 54, HANGAR_TOP = 22, HANGAR_H = 48, ENG_TOP = 22, ENG_H = 44, GAP = 24, PAD = 12;

/** Narrowest side columns, and all the width the plan does not get. */
const STACK_W = 108, RIGHT_W = 284, SIDES = STACK_W + RIGHT_W + 4 * PAD;

export function computeLayout(W: number, H: number): Layout {
  const compact = W < 900 || H < 500, portrait = H > W;
  if (compact) return compactLayout(W, H, portrait);
  const topH = W >= 1800 ? 44 : 40, y0 = topH + PAD;
  const s = Math.max(2, Math.min((W - SIDES) / LEN, (H - 300) / 102)), deckW = LEN * s, free = W - deckW - 4 * PAD, spare = STACK_W + RIGHT_W;
  const stackW = clamp(STACK_W + (free - spare) * 0.48, STACK_W, 190), rightW = clamp(free - stackW, RIGHT_W, clamp(W * 0.235, RIGHT_W, 404));
  const rightX = W - PAD - rightW, bottom = y0 + 102 * s + GAP, dockY = bottom + PAD, dockH = H - PAD - dockY;
  const mainX = PAD + stackW + PAD, main = { x: mainX, y: y0, w: rightX - PAD - mainX, h: bottom - y0 };
  const dock = { x: PAD, y: dockY, w: rightX - 2 * PAD, h: dockH }, g = 8;
  // On narrow windows the chart inset goes first: layer 4 shows the same thing.
  // The dial takes all the height there is. A tall, not very wide dock has power above the crew slot.
  const roomy = dock.w >= 980, stacked = roomy && dockH >= 300 && dock.w < 1300, helmW = clamp(dockH + 118, 316, 440), seaW = roomy ? clamp(dockH, 180, 300) : 0, rest = dock.w - helmW - (roomy ? seaW + g : 0) - (stacked ? g : 2 * g), powerW = stacked ? rest : clamp(rest * 0.5, 200, 400), powerH = stacked ? Math.round((dockH - g) * 0.57) : dockH;
  const at = (x: number, w: number): Rect => ({ x, y: dockY, w, h: dockH }), px = PAD + helmW + (roomy ? seaW + g : 0) + g;
  const deckX = main.x + (main.w - deckW) / 2 + (LEN / 2) * s;
  return {
    W, H, compact, portrait, s, top: { x: 0, y: 0, w: W, h: topH }, stack: { x: PAD, y: y0, w: stackW, h: bottom - y0 }, main,
    right: { x: rightX, y: y0, w: rightW, h: H - PAD - y0 }, dock,
    helm: at(PAD, helmW), sea: at(PAD + helmW + g, seaW), power: { ...at(px, powerW), h: powerH }, slot: stacked ? { x: px, y: dockY + powerH + g, w: rest, h: dockH - powerH - g } : at(px + powerW + g, rest - powerW),
    decks: {
      0: { x: deckX, y: y0 + (DECK_H / 2) * s, s, lum: 1, a: 1 },
      1: { x: deckX, y: y0 + DECK_H * s + GAP + HANGAR_TOP * s, s, lum: 1, a: 1 },
      2: { x: deckX, y: y0 + (DECK_H + HANGAR_H) * s + GAP, s, lum: 1, a: 0 },
    },
  };
}

/** Phones: both decks stay on screen so one drag still goes from hangar to catapult; the rest becomes tabs. */
function compactLayout(W: number, H: number, portrait: boolean): Layout {
  const topH = 40, y0 = topH + 4, gap = 14, zero = { x: -9999, y: 0, w: 0, h: 0 };
  const s = portrait ? (W - 16) / LEN : Math.min((W * 0.62) / LEN, (H - y0 - gap - 6) / 102), dw = LEN * s;
  const main = { x: 8, y: y0, w: dw, h: 102 * s + gap };
  const side = portrait ? { x: 8, y: main.y + main.h + 8, w: W - 16, h: H - main.y - main.h - 16 } : { x: 16 + dw, y: y0, w: W - dw - 24, h: H - y0 - 8 };
  return {
    W, H, compact: true, portrait, s, top: { x: 0, y: 0, w: W, h: topH }, stack: zero, main, right: side, dock: side, helm: side, sea: zero, power: side, slot: side,
    decks: {
      0: { x: 8 + dw / 2, y: y0 + (DECK_H / 2) * s, s, lum: 1, a: 1 }, 1: { x: 8 + dw / 2, y: y0 + DECK_H * s + gap + HANGAR_TOP * s, s, lum: 1, a: 1 },
      2: { x: 8 + dw / 2, y: y0 + 102 * s, s, lum: 1, a: 0 },
    },
  };
}

/** Where the three levels go for a layer. Moving between layers slides them there. */
export function levelViews(L: Layout, layer: LayerId): Record<Level, LevelView> {
  const m = L.main;
  if (layer === 'comps') {
    // The rooms below are what this layer is about, so they get the full width. The decks above shrink to what is left.
    const gap = L.compact ? 8 : 14, big = Math.min(m.w / LEN, (m.h * 0.5) / ENG_H), s = Math.min(big, (m.h - 2 * gap - ENG_H * big) / (DECK_H + HANGAR_H)), x = m.x + m.w / 2;
    return {
      0: { x, y: m.y + (DECK_H / 2) * s, s, lum: 1, a: 1 }, 1: { x, y: m.y + DECK_H * s + gap + HANGAR_TOP * s, s, lum: 1, a: 1 },
      2: { x, y: m.y + (DECK_H + HANGAR_H) * s + 2 * gap + ENG_TOP * big, s: big, lum: 1, a: 1 },
    };
  }
  if (layer === 'sea') {
    const w = Math.min(L.compact ? 230 : 420, m.w * 0.46), s = (w - 12) / LEN, x = m.x + 8 + w / 2, y = m.y + 8;
    return { 0: { x, y: y + 6 + (DECK_H / 2) * s, s, lum: 1, a: 1 }, 1: { x, y: y + 12 + (DECK_H + HANGAR_TOP) * s, s, lum: 0.8, a: 1 }, 2: { x, y: y + 12 + (DECK_H + HANGAR_H) * s, s, lum: 1, a: 0 } };
  }
  const d = L.decks, hang = layer === 'hangar';
  return { 0: { ...d[0], lum: hang ? 0.6 : 1 }, 1: { ...d[1], lum: hang ? 1 : 0.6 }, 2: { ...d[2], a: 0 } };
}
/** The live deck inset on the chart. */
export function insetRect(L: Layout): Rect { const v = levelViews(L, 'sea'), w = LEN * v[0].s + 12; return { x: v[0].x - w / 2, y: L.main.y + 8, w, h: 102 * v[0].s + 18 }; }

export const toSheet = (v: LevelView, x: number, y: number): Vec2 => ({ x: v.x + x * v.s, y: v.y + y * v.s });
export const toShip = (v: LevelView, px: number, py: number): Vec2 => ({ x: (px - v.x) / v.s, y: (py - v.y) / v.s });
export const LEVEL_BOX: Record<Level, { x0: number; y0: number; x1: number; y1: number }> = { 0: { x0: DECK.x0, y0: -27, x1: DECK.x1, y1: 27 }, 1: { x0: DECK.x0, y0: -22, x1: DECK.x1, y1: 26 }, 2: { x0: DECK.x0, y0: -22, x1: DECK.x1, y1: 22 } };
