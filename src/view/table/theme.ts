/**
 * Colour tokens of the table. "Fine" has no hue: colour is spent only on wind, things that need a
 * decision, losses under way, and selection. The same values become CSS variables for the panels.
 */
export const C = {
  ground: 0x0a1114, sea: 0x0f1a1f, panel: 0x121b1f, deck: 0x2a3538, deckLine: 0x5e6f73, edge: 0x93a3a4,
  dim: 0x8b9a9b, ink: 0xd5deda, wind: 0x7fb2cc, caution: 0xe9b04a, bad: 0xe4573d, select: 0xffffff,
} as const;

export const css = (c: number, a = 1): string => a >= 1 ? '#' + c.toString(16).padStart(6, '0') : `rgba(${c >> 16},${(c >> 8) & 255},${c & 255},${a})`;

/** Mix two token colours, t = 0 gives a. */
export function mix(a: number, b: number, t: number): number {
  const f = (s: number): number => Math.round(((a >> s) & 255) + (((b >> s) & 255) - ((a >> s) & 255)) * t);
  return (f(16) << 16) | (f(8) << 8) | f(0);
}

export function applyTokens(el: HTMLElement): void {
  for (const [k, v] of Object.entries(C)) el.style.setProperty('--' + k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()), css(v));
}
