import type { CrewTask, Drone, FireMode, Order, Ref, SimState, SpotId } from '../../sim/index.ts';
import { loaded } from '../../sim/systems/deck/work.ts';
import { compDef, findDrone, frameOf, mountDef, q, spotDef } from '../../sim/index.ts';
import { LIFTS, SPOTS } from '../../sim/data/layout.ts';

/** One thing the player can do to one object. Menus, cards, keys and right click all use this list. */
export interface Action { id: string; label: string; key?: string; orders: Order[]; /** Why it cannot be done right now. */ off?: string; /** What right click and double click do. */ main?: boolean; danger?: boolean; /** Already in effect. */ on?: boolean; /** Costly by accident: its button has to be held. */ hold?: boolean }

const freeSpot = (s: SimState, id: SpotId): boolean => !q.occupantOf(s, id) && !s.deck.moves.some((m) => m.to === id) && !(id in s.deck.closedSpots) && !s.drones.some((d) => d.recoverTo === id);
export function freeSpots(s: SimState, d: Drone, level: 0 | 1): SpotId[] {
  const big = frameOf(d).big, p = d.pose;
  return SPOTS.filter((x) => x.level === level && (level === 1 ? (big ? x.kind === 'heavy' : x.kind !== 'lift') : x.kind === 'park') && freeSpot(s, x.id))
    .sort((a, b) => Number(a.kind === 'heavy') - Number(b.kind === 'heavy') || (a.x - p.x) * (a.x - p.x) + (a.y - p.y) * (a.y - p.y) - (b.x - p.x) * (b.x - p.x) - (b.y - p.y) * (b.y - p.y)).map((x) => x.id);
}

export function actionsFor(s: SimState, ref: Ref): Action[] {
  switch (ref.kind) {
    case 'drone': { const d = findDrone(s, Number(ref.id)); return d ? droneActions(s, d) : []; }
    case 'lift': { const l = s.deck.lifts.find((x) => x.id === ref.id); return l ? [{ id: 'send', label: l.target === 0 ? 'Send to hangar' : 'Bring to flight deck', main: true, orders: [{ type: 'liftSend', lift: l.id, level: l.target === 0 ? 1 : 0 }], ...(l.claim !== null ? { off: `${LIFTS[l.id].name} is working` } : {}) }] : []; }
    case 'contact': {
      const c = s.contacts.find((x) => x.id === ref.id); if (!c) return [];
      return (['hostile', 'neutral', 'friendly'] as const).map((as) => ({ id: as, label: `Mark ${as}`, orders: [{ type: 'identify', contact: c.id, as }], on: c.playerId === as }) as Action)
        .concat(c.playerId ? [{ id: 'clear', label: 'Clear your mark', orders: [{ type: 'identify', contact: c.id, as: null }] }] : []);
    }
    case 'team': { const t = s.teams.find((x) => x.id === ref.id); return t ? [{ id: 'standby', label: 'Stand by', orders: [{ type: 'team', team: t.id, task: { kind: 'standby' } }], on: t.task.kind === 'standby' }, { id: 'rest', label: 'Rest', orders: [{ type: 'team', team: t.id, task: { kind: 'rest' } }], on: t.task.kind === 'rest' }] : []; }
    case 'door': { const d = s.doors.find((x) => x.id === ref.id); return d ? (['open', 'shut', 'sealed'] as const).map((state) => ({ id: state, label: state === 'open' ? 'Open' : state === 'shut' ? 'Shut' : 'Seal', orders: [{ type: 'door', door: d.id, state }], on: d.state === state, main: (d.state === 'open' ? 'shut' : 'open') === state }) as Action) : []; }
    case 'mount': { const m = s.mounts.find((x) => x.id === ref.id); return m ? (['hold', 'ask', 'free'] as FireMode[]).map((mode) => ({ id: mode, label: MODE_NAME[mode], orders: [{ type: 'fireMode', mount: m.id, mode }], on: m.mode === mode }) as Action) : []; }
    case 'comp': return compActions(s, String(ref.id));
    case 'tasking': { const t = s.taskings.find((x) => x.id === ref.id); return t?.status === 'offered' ? [{ id: 'accept', label: 'Accept', main: true, orders: [{ type: 'tasking', tasking: t.id, accept: true }] }, { id: 'decline', label: 'Decline', orders: [{ type: 'tasking', tasking: t.id, accept: false }] }] : []; }
    default: return [];
  }
}
export const MODE_NAME: Record<FireMode, string> = { hold: 'Hold fire', ask: 'Ask me', free: 'Free to fire' };

function compActions(s: SimState, id: string): Action[] {
  const c = s.comps.find((x) => x.id === id); if (!c) return []; const out: Action[] = [], def = compDef(id), cx = (def.x0 + def.x1) / 2, cy = (def.y0 + def.y1) / 2;
  const send = (task: CrewTask, label: string, kinds: string[]): void => {
    const t = s.teams.filter((x) => kinds.includes(x.kind) && !x.trapped && (x.task.kind === 'standby' || x.task.kind === 'rest')).sort((a, b) => Math.hypot(a.pose.x - cx, a.pose.y - cy) - Math.hypot(b.pose.x - cx, b.pose.y - cy))[0];
    out.push({ id: task.kind, label, main: out.length === 0, orders: t ? [{ type: 'team', team: t.id, task }] : [], ...(t ? {} : { off: 'No repair team is free' }) });
  };
  if (c.fire > 0.01) send({ kind: 'firefight', comp: id }, 'Send nearest team to the fire', ['repair', 'deck']);
  if (c.breach > 0) send({ kind: 'patch', comp: id }, 'Send nearest team to patch', ['repair']);
  if (c.health < 0.98 && c.fire <= 0.01) send({ kind: 'fix', comp: id }, 'Send nearest team to repair', ['repair', 'engineering']);
  if (def.system === 'magFwd' || def.system === 'magAft') { const m = s.magazines.find((x) => x.id === def.system), on = !!m && m.flooding > 0; out.push({ id: 'flood', label: on ? 'Stop flooding' : 'Flood magazine', danger: !on, orders: [{ type: 'floodMag', magazine: def.system, on: !on }] }); }
  return out;
}

function droneActions(s: SimState, d: Drone): Action[] {
  const a = frameOf(d), out: Action[] = [], id = d.id, at = d.place.kind === 'spot' ? d.place.spot : null, sp = at ? spotDef(at) : null, move = s.deck.moves.find((m) => m.drone === id);
  if (d.place.kind === 'gone') return out;
  if (d.place.kind === 'air') {
    const homing = d.phase === 'return' || d.phase === 'marshal';
    if (d.phase === 'final') out.push({ id: 'waveOff', label: 'Wave off', key: 'Backspace', hold: true, orders: [{ type: 'waveOff', drone: id }] });
    else {
      out.push({ id: 'recall', label: homing ? 'Coming home' : 'Recall', key: 'R', main: !homing, on: homing, orders: [{ type: 'recall', drone: id }] });
      out.push({ id: 'land', label: d.cleared ? 'Cleared to land' : 'Clear to land', key: 'C', main: homing && !d.cleared, on: d.cleared, orders: d.cleared ? [] : [{ type: 'land', drone: id }] });
    }
    if (d.mission && !homing) out.push({ id: 'hold', label: 'Drop the mission and hold', orders: [{ type: 'mission', drone: id, mission: null }] });
    if (d.type === 'swarm') out.push({ id: 'abandon', label: `Abandon ${d.units} units`, danger: true, orders: [{ type: 'abandon', drone: id }] });
    return out;
  }
  const cat = at === 'C1' || at === 'C2' || at === 'PAD' ? at : null;
  if (cat) {
    const st = s.deck.cats.find((c) => c.id === cat), firing = st?.phase === 'tension' || d.phase === 'launch', chk = q.launchCheck(s, id, cat);
    if (firing) out.push({ id: 'abort', label: 'Stop the launch', key: 'Backspace', main: true, orders: [{ type: 'abortLaunch', drone: id }] });
    else out.push({ id: 'launch', label: 'Launch', key: 'L', main: true, orders: [{ type: 'launch', drone: id, cat }], ...(chk.blocked[0] ? { off: chk.blocked[0].text } : {}) });
  }
  if (move) out.push({ id: 'cancel', label: move.phase === 'waiting' ? 'Cancel this move' : 'Stop and go back', key: 'Backspace', main: true, orders: [{ type: 'cancel', drone: id }] });
  if (!cat && !move) {
    if (a.vertical) out.push({ id: 'pad', label: 'To the pad', key: 'L', orders: [{ type: 'launch', drone: id, cat: 'PAD' }] });
    else for (const c of ['C1', 'C2'] as const) out.push({ id: 'stage' + c, label: `To catapult ${c[1]}`, ...(c === 'C1' ? { key: 'L' } : {}), orders: [{ type: 'launch', drone: id, cat: c }] });
  }
  if (d.level === 0 && !cat) { const bay = freeSpots(s, d, 1)[0]; out.push({ id: 'below', label: 'Strike below to the hangar', orders: bay ? [{ type: 'move', drone: id, to: bay }] : [], ...(bay ? {} : { off: 'Hangar is full' }) }); }
  if (d.level === 1 && !move) { const up = freeSpots(s, d, 0)[0]; if (!a.big) out.push({ id: 'up', label: 'Bring up to the deck park', orders: up ? [{ type: 'move', drone: id, to: up }] : [], ...(up ? {} : { off: 'No free parking on deck' }) }); }
  if (sp?.charger && d.battery < 0.995) { out.push({ id: 'charge', label: 'Charge', on: d.charge === 1, orders: [{ type: 'charge', drone: id, rate: d.charge === 1 ? 0 : 1 }] }, { id: 'fast', label: 'Charge fast', on: d.charge === 2, orders: [{ type: 'charge', drone: id, rate: d.charge === 2 ? 0 : 2 }] }); }
  else if (d.battery < 0.6 && sp && !cat) out.push({ id: 'charge', label: 'Charge', orders: [], off: 'No plug at this spot' });
  if (d.job) out.push({ id: 'cancelJob', label: 'Stop the work on it', orders: [{ type: 'cancelJob', drone: id }] });
  else {
    for (const l of a.loadouts) if (!loaded(d, l)) out.push({ id: 'load' + l.id, label: `${l.id === d.loadout ? 'Reload' : 'Load'} ${l.name.toLowerCase()}`, orders: [{ type: 'loadout', drone: id, loadout: l.id }], ...(sp?.workshop ? {} : { off: 'Only in a hangar bay' }) });
    if (d.hull < 0.995) out.push({ id: 'repair', label: 'Repair', orders: [{ type: 'repair', drone: id }], ...(sp?.workshop ? {} : { off: 'Only in a hangar bay' }) });
  }
  if (a.folds) out.push({ id: 'fold', label: d.foldTarget ? 'Spread wings' : 'Fold wings', orders: [{ type: 'fold', drone: id, folded: !d.foldTarget }] });
  if (d.level === 0 && sp && !cat) out.push({ id: 'lash', label: d.lashed ? 'Take the lashings off' : 'Lash down', on: d.lashed, orders: [{ type: 'lash', drone: id, on: !d.lashed }] });
  if (d.manual) out.push({ id: 'release', label: 'Let the rules decide again', orders: [{ type: 'releaseManual', drone: id }] });
  if (d.armed) out.push({ id: 'drop', label: 'Dump its weapons', danger: true, orders: [{ type: 'dropStores', drone: id }] });
  if (d.level === 0) out.push({ id: 'over', label: 'Push overboard', danger: true, orders: [{ type: 'pushOverboard', drone: id }] });
  return out;
}
export const mainAction = (s: SimState, ref: Ref): Action | null => { const xs = actionsFor(s, ref); return xs.find((a) => a.main && !a.off) ?? xs.find((a) => a.main) ?? null; };

/** A plain name for anything a Ref can point at. */
export function nameOf(s: SimState, r: Ref): string {
  switch (r.kind) {
    case 'drone': return findDrone(s, Number(r.id))?.tail ?? 'Airframe';
    case 'spot': case 'cat': return spotName(String(r.id));
    case 'lift': return LIFTS[r.id as 'L1']?.name ?? String(r.id);
    case 'comp': return compDef(String(r.id)).name;
    case 'mount': return mountDef(String(r.id)).name;
    case 'contact': return s.contacts.find((c) => c.id === r.id)?.label ?? 'Contact';
    case 'team': return s.teams.find((t) => t.id === r.id)?.callsign ?? 'Team';
    case 'tasking': return s.taskings.find((t) => t.id === r.id)?.title ?? 'Tasking';
    case 'door': { const [a, b] = String(r.id).split('-'); return `Door, ${compDef(a!).name.toLowerCase()} to ${compDef(b!).name.toLowerCase()}`; }
    case 'strip': return 'Landing strip'; case 'ship': return 'Halcyon'; case 'rule': return s.rules.find((x) => x.id === r.id)?.name ?? 'Rule';
    default: return String(r.id);
  }
}
const spotName = (id: string): string => { const sp = SPOTS.find((x) => x.id === id); return !sp ? id : sp.kind === 'park' || sp.kind === 'bay' ? `${sp.level ? 'Bay' : 'Spot'} ${sp.name}` : sp.name; };
