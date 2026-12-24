import { SWARM } from '../../sim/data/missions.ts';
import type { CrewTask, Drone, FireMode, Order, Ref, SimState, SpotId } from '../../sim/index.ts';
import { loaded } from '../../sim/systems/deck/work.ts';
import { compDef, findDrone, frameOf, mountDef, q, spotDef } from '../../sim/index.ts';
import { LIFTS, SPOTS } from '../../sim/data/layout.ts';
import { TEAMS } from '../../sim/data/crew.ts';
import { MAGAZINE } from '../../sim/data/damage.ts';
import { healthCap } from '../../sim/systems/crew/api.ts';
import { mmss } from './ctx.ts';
import { placeOf } from './rulewords.ts';
import { bestTeam, doorEffect, MAG_ROOM, openDoors, watch } from './damage.ts';

/** One thing the player can do to one object. Menus, cards, keys and right click all use this list. */
export interface Action { id: string; label: string; /** Opens the rule book at this rule. */ open?: number; key?: string; orders: Order[]; /** Why it cannot be done right now. */ off?: string; /** What right click and double click do. */ main?: boolean; danger?: boolean; /** Already in effect. */ on?: boolean; /** Costly by accident: its button has to be held. */ hold?: boolean; /** What comes of it. Changes as time goes on, the label does not. */ note?: string }

const freeSpot = (s: SimState, id: SpotId): boolean => !q.occupantOf(s, id) && !s.deck.moves.some((m) => m.to === id) && !(id in s.deck.closedSpots) && !s.drones.some((d) => d.recoverTo === id);
export function freeSpots(s: SimState, d: Drone, level: 0 | 1): SpotId[] {
  const big = frameOf(d).big, p = d.pose;
  return SPOTS.filter((x) => x.level === level && (level === 1 ? (big ? x.kind === 'heavy' : x.kind !== 'lift') : x.kind === 'park') && freeSpot(s, x.id))
    .sort((a, b) => Number(a.kind === 'heavy') - Number(b.kind === 'heavy') || (a.x - p.x) * (a.x - p.x) + (a.y - p.y) * (a.y - p.y) - (b.x - p.x) * (b.x - p.x) - (b.y - p.y) * (b.y - p.y)).map((x) => x.id);
}

/** Whatever a rule drives can be taken back, and the rule switched off, from the thing itself. */
export function ruleActions(s: SimState, ref: Ref): Action[] {
  const r = ref.kind === 'rule' ? s.rules.find((x) => x.id === ref.id) ?? null : q.ruleDriving(s, ref); if (!r) return []; const n = placeOf(s, r.id), see: Action = { id: 'ruleSee', label: ref.kind === 'rule' ? 'Change it' : `See rule ${n}`, orders: [], open: r.id };
  if (ref.kind === 'rule') return [see, { id: 'ruleOff', label: r.enabled ? 'Switch it off' : 'Switch it on', orders: [{ type: 'ruleSwitch', rule: r.id, on: !r.enabled }] }];
  return [...(['drone', 'bus', 'door', 'team', 'lift', 'ship'].includes(ref.kind) ? [{ id: 'ruleTake', label: 'Take over', note: `Rule ${n} leaves ${ref.kind === 'drone' || ref.kind === 'team' ? nameOf(s, ref) : 'it'} to you`, orders: [{ type: 'ruleTake', ref }] } as Action] : []), { id: 'ruleOff', label: `Switch rule ${n} off`, note: r.name, orders: [{ type: 'ruleSwitch', rule: r.id, on: false }] }, see];
}
export const actionsFor = (s: SimState, ref: Ref): Action[] => [...ownActions(s, ref), ...ruleActions(s, ref)];
function ownActions(s: SimState, ref: Ref): Action[] {
  switch (ref.kind) {
    case 'drone': { const d = findDrone(s, Number(ref.id)); return d ? droneActions(s, d) : []; }
    case 'lift': { const l = s.deck.lifts.find((x) => x.id === ref.id); return l ? [{ id: 'send', label: l.target === 0 ? 'Send to hangar' : 'Bring to flight deck', main: true, orders: [{ type: 'liftSend', lift: l.id, level: l.target === 0 ? 1 : 0 }], ...(l.claim !== null ? { off: `${LIFTS[l.id].name} is working` } : {}) }] : []; }
    case 'contact': {
      const c = s.contacts.find((x) => x.id === ref.id); if (!c) return [];
      return (['hostile', 'neutral', 'friendly'] as const).map((as) => ({ id: as, label: `Mark ${as}`, orders: [{ type: 'identify', contact: c.id, as }], on: c.playerId === as }) as Action)
        .concat(c.playerId ? [{ id: 'clear', label: 'Clear your mark', orders: [{ type: 'identify', contact: c.id, as: null }] }] : []);
    }
    case 'team': return teamActions(s, Number(ref.id));
    case 'door': return doorActions(s, String(ref.id));
    case 'mount': { const m = s.mounts.find((x) => x.id === ref.id); return m ? (['hold', 'ask', 'free'] as FireMode[]).map((mode) => ({ id: mode, label: MODE_NAME[mode], orders: [{ type: 'fireMode', mount: m.id, mode }], on: m.mode === mode }) as Action) : []; }
    case 'comp': return compActions(s, String(ref.id));
    case 'tasking': { const t = s.taskings.find((x) => x.id === ref.id); return t?.status === 'offered' ? [{ id: 'accept', label: 'Accept', main: true, orders: [{ type: 'tasking', tasking: t.id, accept: true }] }, { id: 'decline', label: 'Decline', orders: [{ type: 'tasking', tasking: t.id, accept: false }] }] : []; }
    default: return [];
  }
}
export const MODE_NAME: Record<FireMode, string> = { hold: 'Hold fire', ask: 'Ask me', free: 'Free to fire' };

function compActions(s: SimState, id: string): Action[] {
  const c = s.comps.find((x) => x.id === id); if (!c) return []; const out: Action[] = [], w = watch(s), mag = s.magazines.find((m) => MAG_ROOM[m.id] === id);
  const send = (task: CrewTask, to: string, none: string): void => { const t = bestTeam(s, task); out.push({ id: task.kind, label: t ? `Send ${t.name} ${to}` : none, main: !out.some((x) => x.main), orders: t ? [{ type: 'team', team: t.id, task }] : [], ...(t ? { note: `There in ${mmss(t.p.seconds)}. ${t.p.warn[0]?.text ?? t.p.effect}` } : { off: 'Nobody free can get there' }) }); };
  if (mag) { const m = w.mags[id], left = Math.ceil((1 - mag.flooding) * MAGAZINE.flood), lost = `Takes ${left} s and ruins the ammunition`; if (mag.flooding < 1) out.push(c.flooding ? { id: 'flood', label: 'Stop flooding', orders: [{ type: 'floodMag', magazine: mag.id, on: false }], note: `${left} s until it is all under water` } : { id: 'flood', label: 'Flood the magazine', danger: !m, main: !!m && m.seconds !== null, hold: !m, orders: [{ type: 'floodMag', magazine: mag.id, on: true }], note: lost }); }
  if (c.fire > 0 || c.heat > 0.3) send({ kind: 'firefight', comp: id }, c.fire > 0 ? 'to the fire' : 'to cool it', 'Fight the fire');
  if (c.breach > 0) send({ kind: 'patch', comp: id }, 'to the hole', 'Close the hole');
  if (w.hurt.some((h) => h.comp === id)) send({ kind: 'treat', comp: id }, 'to the wounded', 'Help the wounded');
  if (c.fire <= 0 && c.health < healthCap(c) - 0.005) send({ kind: 'fix', comp: id }, 'to repair it', 'Repair it');
  const open = openDoors(s, id); if (open.length && (c.fire > 0 || c.smoke > 0.2)) out.push({ id: 'doors', label: open.length === 1 ? 'Shut its door' : `Shut its ${open.length} doors`, orders: open.map((door) => ({ type: 'door', door, state: 'shut' }) as Order), note: 'Slows fire and smoke. People still get through' });
  return out;
}
function doorActions(s: SimState, id: string): Action[] {
  const d = s.doors.find((x) => x.id === id); if (!d) return [];
  return (['open', 'shut', 'sealed'] as const).map((state): Action => {
    const on = d.state === state, off = on ? null : q.doorRefusal(s, id, state), cut = state === 'sealed' && !on ? q.sealCheck(s, id) : null, effect = on ? '' : doorEffect(s, id, state), usual = state === 'open' ? 'Air and people pass freely' : state === 'shut' ? 'People still get through, a little slower' : 'Nobody gets through, and no air';
    return { id: state, label: state === 'open' ? 'Open' : state === 'shut' ? 'Shut' : 'Seal', on, orders: on ? [] : [{ type: 'door', door: id, state }], main: (d.state === 'open' ? 'shut' : 'open') === state, note: [cut?.text, effect || (cut ? '' : usual)].filter(Boolean).join('. '), ...(off ? { off: off.text } : {}), ...(cut ? { hold: true, danger: true } : {}) };
  });
}
function teamActions(s: SimState, id: number): Action[] {
  const t = s.teams.find((x) => x.id === id), post = TEAMS[id - 1]?.post; if (!t || !post) return []; const out: Action[] = [];
  const add = (a: string, label: string, task: CrewTask, main = false): void => { const p = q.teamPreview(s, id, task), on = t.task.kind === task.kind && ('comp' in task ? 'comp' in t.task && t.task.comp === task.comp : true); out.push({ id: a, label, main, on, orders: on ? [] : [{ type: 'team', team: id, task }], ...(p.ok ? { note: `${p.seconds > 0.5 ? `There in ${mmss(p.seconds)}. ` : ''}${p.warn[0]?.text ?? p.effect}` } : { off: p.why?.text ?? 'Not possible' }) }); };
  if (post.kind !== 'standby') add('post', 'Back to the usual post', post); add('rest', 'Rest', { kind: 'rest' }); add('standby', 'Wait here', { kind: 'standby' });
  const c = s.comps.find((x) => x.id === t.comp); if (c && (c.fire > 0 || c.smoke > 0.2 || c.water > 0.2 || c.air < 0.6)) add('abandon', 'Get out of there', { kind: 'abandon' }, true); return out;
}

/** The rest of a swarm can be left in the sea to save the time in the net. */
function leaveUnits(d: Drone): Action[] {
  if (d.type !== 'swarm' || d.units < 2) return []; const leave = (n: number, label: string): Action => ({ id: `abandon${n}`, label, danger: true, hold: true, orders: [{ type: 'abandon', drone: d.id, units: n }], note: `${(d.units - n) * SWARM.perUnit} s in the net instead of ${d.units * SWARM.perUnit}. Costs confidence` });
  const half = Math.floor(d.units / 2); return [...(d.units > 5 ? [leave(half, `Leave ${half} units behind`)] : []), leave(d.units - 1, 'Bring only the leader home')];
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
    out.push(...leaveUnits(d)); return out;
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
  if (sp?.charger && d.battery < 0.995) { out.push({ id: 'charge', label: 'Charge', on: d.charge === 1, orders: d.charge === 1 ? [] : [{ type: 'charge', drone: id, rate: 1 }] }, { id: 'fast', label: 'Charge fast', on: d.charge === 2, orders: [{ type: 'charge', drone: id, rate: d.charge === 2 ? 1 : 2 }] }); if (d.charge) out.push({ id: 'unplug', label: 'Unplug', orders: [{ type: 'charge', drone: id, rate: 0 }] }); }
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
    case 'door': { const n = q.doorName(String(r.id)); return n.charAt(0).toUpperCase() + n.slice(1); }
    case 'strip': return 'Landing strip'; case 'ship': return 'Halcyon'; case 'rule': return s.rules.find((x) => x.id === r.id)?.name ?? 'Rule';
    default: return String(r.id);
  }
}
const spotName = (id: string): string => { const sp = SPOTS.find((x) => x.id === id); return !sp ? id : sp.kind === 'park' || sp.kind === 'bay' ? `${sp.level ? 'Bay' : 'Spot'} ${sp.name}` : sp.name; };
