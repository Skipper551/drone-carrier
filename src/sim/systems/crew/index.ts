/** Teams walk, work, tire, get hurt and are carried out. What they decide by themselves is in auto.ts. */
import { reason, report } from '../../core/log.ts';
import { clamp01, hypot } from '../../core/math.ts';
import { no, OK, type Handlers } from '../../core/orders.ts';
import { rnd } from '../../core/rng.ts';
import { compDef, DT, keepPrev } from '../../core/state.ts';
import { HURT, JUDGE, TIRED, WALK, WORKING } from '../../data/crew.ts';
import { AIR } from '../../data/damage.ts';
import type { CompState, CrewTask, OrderSource, SimState, Team } from '../../types.ts';
import { brokenGear } from '../damage/gear.ts';
import { roomIndex } from '../damage/rooms.ts';
import { arrived, bleedRate, clock, closeOf, closeTo, coolTo, count, harmRate, healthCap, mustPull, opsManned, paceOf, placeOf, refuge, strength, teamDef, teamPreview, teamRef, trappedNow, vigour, woundedAt } from './api.ts';
import { decide, flee, needsHelp } from './auto.ts';
import { fitIn, hurtWith, kill, levelZ, standAt, whereIs, wound } from './people.ts';
import { doorBetween, doorIndex, findWay, hasSky, region } from './route.ts';

const room = (s: SimState, id: string): CompState => s.comps[roomIndex[id]!]!;
const low = (id: string): string => { const n = compDef(id).name; return n.charAt(0).toLowerCase() + n.slice(1); };
const SECOND = Math.round(1 / DT);

export function crewSystem(s: SimState): void {
  const slow = s.tick % SECOND === 4;
  if (slow) { trapped(s); if (s.crewAuto) decide(s); else for (const t of s.teams) flee(s, t); s.ruleLoad.capacity = 6 * opsManned(s); }
  for (const t of s.teams) {
    keepPrev(t.pose);
    if (fitIn(t)) { if (slow && !t.pulling && arrived(t) && mustPull(s, t)) pull(s, t); walk(s, t); work(s, t); } else if (t.task.kind !== 'standby' || t.route.length) down(t);
    tire(s, t); if (slow) suffer(s, t);
  }
  if (slow) beds(s);
}

// ---------------------------------------------------------------- orders and assignments

/** Put a team on a task and on its way. False when there is no way there, and then nothing changes. */
export function assign(s: SimState, t: Team, k: CrewTask, source: OrderSource): boolean {
  const to = k.kind === 'abandon' ? refuge(s, t) : placeOf(s, t, k), way = !to || to === t.comp ? { rooms: [] } : findWay(s, t.comp, t.pose, to, { pace: paceOf(s, t, true) });
  if (!way || (k.kind === 'abandon' && !to)) return false;
  // Their own wounded stay where it is safe and wait for a stretcher. Out of a bad room they come along.
  if (hurtWith(t) && k.kind !== 'treat' && way.rooms.length && !mustPull(s, t)) lay(t);
  t.task = k; t.taskSource = source; t.route = way.rooms; t.progress = 0; t.pause = 0; t.pulling = false; return true;
}
/** Nobody of them can stand any more: they do not count as at work. */
function down(t: Team): void { t.task = { kind: 'standby' }; t.taskSource = { by: 'auto', why: 'Nobody left on their feet' }; t.route = []; t.pause = 0; t.pulling = false; }
function lay(t: Team): void { for (const m of t.members) if (m.state === 'hurt' && m.care === 'team' && !m.at) m.at = t.comp; }
/** Their own wounded out of the fire first, to the nearest safe room, then back to the job. */
function pull(s: SimState, t: Team): void {
  const to = refuge(s, t), way = to && findWay(s, t.comp, t.pose, to, { pace: paceOf(s, t, true) }); if (!way) return;
  const n = hurtWith(t); t.pulling = true; t.route = way.rooms; t.pause = 0; report(s, 'info', t.callsign, `Bringing our wounded out to ${low(to)} first${n > 1 ? `, ${n} of them` : ''}.`, { cause: t.taskSource, ref: teamRef(t) });
}
function pulled(s: SimState, t: Team): void {
  t.pulling = false; if (mustPull(s, t)) return; lay(t); const to = placeOf(s, t, t.task); if (!to || to === t.comp) return;
  const way = findWay(s, t.comp, t.pose, to, { pace: paceOf(s, t, true) }); if (way) { t.route = way.rooms; return; }
  report(s, 'warn', t.callsign, `We cannot get back to ${low(to)}, the way is sealed.`, { cause: t.taskSource, ref: teamRef(t) }); t.task = { kind: 'standby' }; t.taskSource = { by: 'auto', why: 'The way is sealed' };
}
/** Fit for ordinary work: no fire to speak of, air to breathe, dry feet. */
export function workable(c: CompState): boolean { return c.fire <= JUDGE.leave[compDef(c.id).level]! * 0.6 && c.smoke <= JUDGE.smoke * 0.8 && c.water <= JUDGE.wet * 0.8 && c.air > JUDGE.air; }
/** Back to the usual post, or as near to it as a sealed door allows. */
export function relieve(s: SimState, t: Team, why: string): void {
  const d = teamDef(t), src: OrderSource = { by: 'auto', why };
  // Nobody walks back into a burning or flooded room to stand at a post: they wait where they are.
  if (t.comp !== d.home && !workable(room(s, d.home))) { t.task = { kind: 'standby' }; t.taskSource = { by: 'auto', why: `Waiting, ${low(d.home)} is not fit to work in` }; t.route = []; t.progress = 0; t.pause = 0; return; }
  if (!assign(s, t, { ...d.post }, src)) { t.task = { kind: 'standby' }; t.taskSource = src; t.route = []; t.progress = 0; return; }
  if (d.post.kind === 'standby' && t.comp !== d.home) t.route = findWay(s, t.comp, t.pose, d.home, { pace: WALK.walk })?.rooms ?? [];
}

export const crewOrders: Handlers = {
  team(s, o, src) {
    const p = teamPreview(s, o.team, o.task); if (!p.ok) return no(p.why!);
    const t = s.teams.find((x) => x.id === o.team)!; if (!assign(s, t, o.task, src)) return no(reason('noWay', `${t.callsign} cannot get there`, [teamRef(t)]));
    return OK;
  },
  teamAuto(s, o) {
    const t = s.teams.find((x) => x.id === o.team); if (!t) return no(reason('noTeam', 'There is no such team'));
    if (t.taskSource.by !== 'player') return no(reason('already', `${t.callsign} already works on its own judgement`, [teamRef(t)]));
    // It finishes what it was told to do. Only a team told to hold goes back to its post.
    if (t.task.kind === 'standby' || t.task.kind === 'rest' || t.task.kind === 'man') relieve(s, t, 'Released by you'); else t.taskSource = { by: 'auto', why: 'Finishing what you ordered' };
    return OK;
  },
  crewAuto(s, o) {
    if (o.on === s.crewAuto) return no(reason('already', o.on ? 'The crew already works on its own judgement' : 'The crew already waits for your orders')); s.crewAuto = o.on; return OK;
  },
};

// ---------------------------------------------------------------- walking

const URGENT: CrewTask['kind'][] = ['firefight', 'patch', 'treat', 'abandon', 'fix'];
function walk(s: SimState, t: Team): void {
  const step = paceOf(s, t, t.pulling || URGENT.includes(t.task.kind)) * DT, next = t.route[0];
  if (next === undefined) { const at = post(s, t), d = hypot(at.x - t.pose.x, at.y - t.pose.y); if (d > 0.05) toward(t, at.x, at.y, d, step); return; }
  const door = doorBetween(t.comp, next); if (!door) { t.route = []; return; }
  const d = hypot(door.x - t.pose.x, door.y - t.pose.y); if (d > 0.3) { toward(t, door.x, door.y, d, step); return; }
  const state = s.doors[doorIndex[door.id]!]!.state;
  if (state === 'sealed') { again(s, t); return; }
  if (t.pause <= 0) { t.pause = (door.ladder ? WALK.ladder : 0) + (state === 'shut' ? WALK.shut : 0); if (t.pause > 0) return; } else { t.pause -= DT; if (t.pause > 0) return; t.pause = 0; }
  t.comp = next; t.route.shift(); t.pose.z = levelZ(compDef(next).level); t.pose.pz = t.pose.z;
}
function toward(t: Team, x: number, y: number, d: number, step: number): void { const k = Math.min(1, step / d); t.pose.x += (x - t.pose.x) * k; t.pose.y += (y - t.pose.y) * k; }
/** At a job in a big room they go to where it burns, otherwise to their usual place. */
function post(s: SimState, t: Team): { x: number; y: number } {
  const p = standAt(t.comp, t.id); if (t.task.kind !== 'firefight' && t.task.kind !== 'patch') return p;
  const d = compDef(t.comp), c = room(s, t.comp); if (d.level === 2) return p;
  return { x: Math.max(d.x0 + 1, Math.min(d.x1 - 1, c.seat.x + ((t.id % 3) - 1) * 7)), y: Math.max(d.y0 + 1, Math.min(d.y1 - 1, c.seat.y + (c.seat.y > (d.y0 + d.y1) / 2 ? -8 : 8))) };
}
/** The door ahead has been sealed in front of them: another way, or none. */
function again(s: SimState, t: Team): void {
  const to = t.route[t.route.length - 1]!, way = findWay(s, t.comp, t.pose, to, { pace: paceOf(s, t, true) });
  if (way) { t.route = way.rooms; t.pause = 0; return; }
  t.route = []; t.pause = 0; t.pulling = false; report(s, 'warn', t.callsign, `We cannot get to ${low(to)}, the way is sealed.`, { cause: t.taskSource, ref: teamRef(t) });
  t.task = { kind: 'standby' }; t.taskSource = { by: 'auto', why: 'The way is sealed' };
}

// ---------------------------------------------------------------- working

const finish = (s: SimState, t: Team, why: string): void => { t.progress = 0; if (s.crewAuto) relieve(s, t, why); else { t.task = { kind: 'standby' }; t.taskSource = { by: 'auto', why }; } };

function work(s: SimState, t: Team): void {
  const k = t.task; if (!arrived(t)) return; if (t.pulling) { pulled(s, t); return; }
  switch (k.kind) {
    case 'firefight': {
      const c = room(s, k.comp); if (c.fire > 0) { t.progress += DT; return; }
      // Out, but hot enough to catch again: they stay and cool it.
      if (c.heat > coolTo(c.id)) return;
      finish(s, t, 'The fire is out'); return;
    }
    case 'patch': {
      const c = room(s, k.comp); if (c.breach <= 0) { finish(s, t, 'The hole is closed'); return; }
      t.progress += DT; c.breach = Math.max(0, c.breach - WORKING.patch * vigour(t, 'patch') * (1 - 0.6 * c.water) * (c.fire > 0.3 ? 0.4 : 1) * DT);
      if (c.breach === 0) { report(s, 'good', t.callsign, `Hole closed, ${low(k.comp)}.`, { cause: t.taskSource, ref: { kind: 'comp', id: k.comp } }); finish(s, t, 'The hole is closed'); }
      return;
    }
    case 'fix': fix(s, t, k.comp); return;
    case 'treat': treat(s, t, k.comp); return;
    case 'abandon': { const c = room(s, t.comp); if (c.fire > 0.1 || c.smoke > 0.4 || c.water > 0.4) { if (s.tick % SECOND === 0) assign(s, t, k, t.taskSource); return; } if (t.taskSource.by !== 'player') finish(s, t, 'Out of danger'); else { t.task = { kind: 'standby' }; } return; }
    default: return;
  }
}
/** Machinery first, then deck gear, until nothing more can be done at sea. */
function fix(s: SimState, t: Team, comp: string): void {
  const c = room(s, comp), cap = healthCap(c), spares = room(s, 'STR').health < 0.2 ? WORKING.noSpares : 1, v = vigour(t, 'fix') * spares * DT;
  if (c.fire > 0) { if (t.taskSource.by !== 'player') assign(s, t, { kind: 'firefight', comp }, { by: 'auto', why: 'It is burning again' }); return; }
  if (c.smoke > WORKING.fixSmoke || c.water > WORKING.fixWater) return;
  t.progress += DT; const g = c.health < Math.min(cap, 0.6) ? null : brokenGear(s, comp, compDef(comp).level)[0];
  if (g) { const h = Math.min(1, g.health + WORKING.gear * v); g.set(h > 0.999 ? 1 : h); if (h > 0.999 || (g.health <= g.dead && h > g.dead)) s.deck.rev++; if (h > 0.999) report(s, 'good', t.callsign, `${g.name} repaired.`, { cause: t.taskSource, ref: g.ref }); return; }
  if (c.health < cap) { c.health = Math.min(cap, c.health + WORKING.fix * v); if (c.health < cap) return; if (cap > 0.995) { c.health = 1; c.worst = 1; } }
  report(s, 'good', t.callsign, c.health > 0.99 ? `${compDef(comp).name} is as good as new.` : `${compDef(comp).name} patched up, ${Math.round(c.health * 100)} percent. The rest needs a yard.`, { cause: t.taskSource, ref: { kind: 'comp', id: comp } });
  finish(s, t, 'Repairs done');
}

/** Pick up, carry to the sick bay, put to bed, and back for the next. */
function treat(s: SimState, t: Team, comp: string): void {
  const carried = s.teams.flatMap((o) => o.members.filter((m) => m.care === t.id && m.state === 'hurt')), own = hurtWith(t);
  if (t.comp === 'SCK' && (carried.length || own)) {
    for (const m of carried) toBed(m); for (const m of t.members) if (m.state === 'hurt' && m.care === 'team') toBed(m);
  }
  if (t.comp === 'SCK' && comp === 'SCK') { if (!woundedAt(s, 'SCK')) finish(s, t, 'Wounded are in bed'); return; }
  const hands = Math.max(1, Math.floor(fitIn(t) / 2)), here = t.comp === comp ? needsHelp(s, comp, t) : null;
  if (here && carried.length < hands) {
    t.progress += DT; if (t.progress < HURT.lift) return; t.progress = 0; here.m.care = t.id; here.m.at = null; return;
  }
  if (carried.length || own) { const way = findWay(s, t.comp, t.pose, 'SCK', { pace: paceOf(s, t, true) }); if (way) { t.route = way.rooms; if (!way.rooms.length) t.route = []; } return; }
  if (woundedAt(s, comp) && t.comp !== comp) { const way = findWay(s, t.comp, t.pose, comp, { pace: paceOf(s, t, true) }); if (way) { t.route = way.rooms; return; } }
  finish(s, t, 'Nobody left to carry');
}
function toBed(m: Team['members'][number]): void { m.care = 'bed'; m.at = null; m.left = HURT.bed; }

/** The sick bay. `left` counts down to being fit again while there is somebody to look after them. */
function beds(s: SimState): void {
  const c = room(s, 'SCK'); let hands = 0; for (const t of s.teams) if (t.comp === 'SCK' && arrived(t)) hands = Math.max(hands, t.kind === 'medical' ? strength(t) : 0.4 * strength(t));
  for (const t of s.teams) for (const m of t.members) {
    if (m.state !== 'hurt' || m.care !== 'bed') continue;
    if (c.fire > 0.35 || c.water > 0.6 || c.air < AIR.faint) { if (rnd(s, 'crew') < 0.02) kill(s, t, m, c.fire > 0.35 ? 'The sick bay is burning' : c.water > 0.6 ? 'The sick bay is under water' : 'No air in the sick bay', c.because); continue; }
    m.left = (m.left ?? HURT.bed) - Math.max(HURT.alone, hands) * (0.3 + 0.7 * c.health);
    // Back on their feet, but only once there is a way back to the team.
    if (m.left > 0 || !fitWay(s, t)) { m.left = Math.max(0, m.left); continue; }
    m.state = 'fit'; m.care = 'team'; m.at = null; m.left = null; m.hurtAt = null; report(s, 'good', 'Sick bay', `${m.name} is back with ${t.callsign}.`, { ref: teamRef(t) });
  }
}
const fitWay = (s: SimState, t: Team): boolean => !!region(s, 'SCK')[t.comp];

// ---------------------------------------------------------------- tiredness and harm

function tire(s: SimState, t: Team): void {
  const k = t.task.kind, busy = arrived(t) ? (k === 'service' || k === 'clear' ? 'handle' : k === 'abandon' ? 'walk' : k) : 'walk'; let r: number = TIRED[busy];
  if (r < 0) r *= k === 'rest' && t.comp === 'QTR' ? Math.max(TIRED.elsewhere, room(s, 'QTR').health) : k === 'rest' ? TIRED.elsewhere : 1; else if (s.power.got.life < 2) r *= TIRED.stale;
  t.fatigue = clamp01(t.fatigue + r * DT);
}

/** Once a second: what the room does to the people in it. Nobody draws dice in a quiet ship. */
function suffer(s: SimState, t: Team): void {
  const c = room(s, t.comp), h = harmRate(c, t.kind, t.task.kind === 'firefight' ? 1 : closeTo(s, t.comp, t.pose.x, t.pose.y));
  for (const m of t.members) {
    if (m.state === 'fit') { if (h.all > 0 && rnd(s, 'crew') < h.all) wound(s, t, m, h.faint > 0 ? 'No air' : h.water > 0 ? 'Water' : h.fire > h.smoke ? 'Burns' : 'Smoke', c.because); continue; }
    if (m.state !== 'hurt' || m.care === 'bed') continue;
    const at = room(s, whereIs(s, t, m)); m.left = (m.left ?? 60) - (m.care === 'team' ? 1 : HURT.stretcher) - bleedRate(at, closeOf(s, t, m));
    if (m.left <= 0) kill(s, t, m, at.water > 0.6 ? 'Drowned' : at.air < AIR.faint ? 'No air left' : at.fire > 0.3 ? 'The fire reached them' : 'Nobody got there in time', at.because ?? c.because);
  }
}

/** Notice who is shut in, and who is out again. */
function trapped(s: SimState): void {
  let any = false; for (const d of s.doors) if (d.state === 'sealed') { any = true; break; }
  for (const t of s.teams) {
    const now = any && !hasSky(region(s, t.comp)) && t.members.some((m) => m.state !== 'dead' && m.care === 'team'); if (now === t.trapped) continue; t.trapped = now;
    if (!now) { if (fitIn(t) + hurtWith(t)) report(s, 'good', t.callsign, 'We can get out again.', { ref: teamRef(t) }); continue; }
    const x = trappedNow(s).find((y) => y.team === t.id)!, by = x.cause;
    report(s, 'bad', t.callsign, `We are shut in, ${low(t.comp)}. ${count(x.people)} ${x.people === 1 ? 'person' : 'people'}, air for ${clock(x.air)}.`, { cause: by, ref: teamRef(t) });
  }
}
