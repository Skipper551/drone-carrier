import { compDef, type Order, type Ref, type SimState } from '../sim/index.ts';

/** The lamps on the warning panel over the windows, left to right. */
export const LAMPS = ['fire', 'flood', 'magazine', 'list', 'power', 'raid'] as const;
export type LampId = (typeof LAMPS)[number];
/** 0 dark, 1 known to the crew, 2 new and not answered yet. */
export type LampState = 0 | 1 | 2;
interface Trouble { key: string; lamp: LampId; text: string; ref: Ref; /** Rings even when the bell has just rung. */ grave: boolean }

const DEG = Math.PI / 180, name = (id: string): string => { const n = compDef(id).name; return n.charAt(0).toLowerCase() + n.slice(1); };
/** Seconds the bell rings by itself, the least time between two rings, and how long a trouble must be gone to count as new again. */
export const BELL = { rings: 6, grave: 11, gap: 14, forget: 25, blink: 40 };

/** Everything on board that deserves an alarm right now. Reads only what the crew would know. */
export function troublesNow(s: Readonly<SimState>): Trouble[] {
  const out: Trouble[] = [];
  for (const c of s.comps) {
    const ref: Ref = { kind: 'comp', id: c.id };
    if (c.fire > 0.03) out.push({ key: 'fire:' + c.id, lamp: 'fire', text: `Fire, ${name(c.id)}`, ref, grave: false });
    if (!c.flooding && (c.breach > 0.0008 || c.water > 0.3)) out.push({ key: 'flood:' + c.id, lamp: 'flood', text: `Flooding, ${name(c.id)}`, ref, grave: false });
  }
  for (const m of s.magazines) if (m.danger > 0.04 && m.flooding < 1) { const id = m.id === 'magFwd' ? 'MGF' : 'MGA', hot = s.damage.told[`warn:${m.id}`] !== undefined; out.push({ key: `mag:${m.id}:${hot ? 2 : 1}`, lamp: 'magazine', text: `${compDef(id).name} ${hot ? 'is about to go' : 'is warm'}`, ref: { kind: 'comp', id }, grave: hot }); }
  const lean = Math.abs(s.ship.list) / DEG, side = s.ship.list > 0 ? 'starboard' : 'port'; for (const at of [4, 9, 15]) if (lean > at) out.push({ key: 'list:' + at, lamp: 'list', text: `${at} degrees of list to ${side}`, ref: { kind: 'ship', id: 0 }, grave: at > 10 });
  if (s.power.scram > 0) out.push({ key: 'scram', lamp: 'power', text: 'Reactor tripped', ref: { kind: 'bus', id: 'propulsion' }, grave: false });
  const at = (x: number, y: number): number => Math.hypot(x - s.ship.x, y - s.ship.y); if (s.contacts.some((c) => c.domain === 'missile' && (c.playerId ?? c.guess) !== 'friendly' && at(c.x, c.y) < 20000)) out.push({ key: 'raid', lamp: 'raid', text: 'Missiles inbound', ref: { kind: 'ship', id: 0 }, grave: true });
  return out;
}

/**
 * The alarm on the bridge. It rings once for each new thing that goes wrong, for a few seconds, and
 * then trusts the player to know. Any order that deals with damage answers it, and so does the button.
 */
export class Alarm {
  readonly lamps: Record<LampId, LampState> = { fire: 0, flood: 0, magazine: 0, list: 0, power: 0, raid: 0 };
  /** What it is ringing for, null when quiet. Shown beside the button. */
  text: string | null = null; ref: Ref | null = null;
  /** The kind that can lose the ship. Rings faster. */
  grave = false;
  private left = 0; private quiet = 99; private time = -1; private fresh = new Map<string, number>(); private known = new Map<string, number>();

  get ringing(): boolean { return this.left > 0; }
  /** Something is new and nobody has answered it. */
  get open(): boolean { return this.fresh.size > 0; }
  /** Silence it. The lamps stay on for as long as the trouble lasts. */
  hush(): void { for (const k of this.fresh.keys()) this.known.set(k, 0); this.fresh.clear(); this.left = 0; this.text = null; this.ref = null; for (const l of LAMPS) if (this.lamps[l] === 2) this.lamps[l] = 1; }
  /** An order that shows the player has seen it. */
  heard(o: Order): void { if (this.open && ['team', 'door', 'floodMag', 'counterFlood'].includes(o.type)) this.hush(); }

  /** `dt` in real seconds: bells are for people, not for the simulation. Zero while paused. */
  update(s: Readonly<SimState>, dt: number): void {
    const back = s.time < this.time - 0.01, far = this.time >= 0 && s.time - this.time > 20, first = this.time < 0 || (back && s.time < 1); this.time = s.time; if (first) { this.known.clear(); this.fresh.clear(); this.left = 0; this.quiet = 99; }
    const now = s.outcome ? [] : troublesNow(s), keys = new Set(now.map((t) => t.key)); this.quiet += dt; this.left = Math.max(0, this.left - dt);
    for (const [k, gone] of this.known) if (keys.has(k)) this.known.set(k, 0); else if (gone + dt > BELL.forget) this.known.delete(k); else this.known.set(k, gone + dt);
    for (const [k, age] of this.fresh) if (!keys.has(k)) { this.fresh.delete(k); this.known.set(k, 0); } else if (age + dt > BELL.blink) { this.fresh.delete(k); this.known.set(k, 0); } else this.fresh.set(k, age + dt);
    // After a jump in time, or when opening on a ship already in trouble, there is nothing to announce.
    for (const t of now) if (!this.known.has(t.key) && !this.fresh.has(t.key)) {
      if ((first && s.time > 5) || far) { this.known.set(t.key, 0); continue; } this.fresh.set(t.key, 0);
      if (t.grave || this.quiet > BELL.gap || this.left > 0) { const n = t.grave ? BELL.grave : BELL.rings; if (this.left <= 0 || t.grave) { this.text = t.text; this.ref = t.ref; this.grave = t.grave; } this.left = Math.max(this.left, n); this.quiet = 0; }
    }
    if (this.left <= 0) { this.text = null; this.ref = null; } for (const l of LAMPS) this.lamps[l] = 0;
    for (const t of now) this.lamps[t.lamp] = Math.max(this.lamps[t.lamp], this.fresh.has(t.key) ? 2 : 1) as LampState;
  }
}
