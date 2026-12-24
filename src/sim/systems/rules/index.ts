/**
 * The standing rules at work. A few times a second every rule looks round: what sets it off becomes a
 * task, tasks give orders like the player does, and what a rule has taken hold of nobody below it in
 * the book may change. The highest rule that wants a thing has it. The player is above all of them.
 */
import { emit, reason, report } from '../../core/log.ts';
import { airborne, DT, findDrone, onBoard } from '../../core/state.ts';
import { ACTIONS, CONDITIONS, RULES, TRIGGERS } from '../../data/rules.ts';
import { BUS_NAME } from '../../data/power.ts';
import { applyOrder } from '../../orders.ts';
import type { BusId, Drone, Reason, Ref, Rule, RuleHold, RuleTask, SimState } from '../../types.ts';
import { tell } from '../crew/auto.ts';
import { ACTION, byRule, world, type Deal, type Step, type Want } from './actions.ts';
import { chipText } from './make.ts';
import { release } from './orders.ts';
import { inScope, SCOPE_KIND, Subjects, type Subject } from './subjects.ts';
import { holds, onCatapult, TRIGGER } from './words.ts';

const refOf = (r: Rule): Ref => ({ kind: 'rule', id: r.id });
const base = (key: string): string => key.split(/[@#]/)[0]!;
interface Look { view: Subjects; hands: number }

export function rulesSystem(s: SimState): void {
  const L = s.ruleLoad; if (!s.rules.length || s.tick < L.next) return;
  const on = s.rules.filter((r) => r.enabled).length, extra = Math.max(0, on - L.capacity), was = L.delay;
  L.delay = !on ? 0 : L.capacity <= 0 ? RULES.slowest : Math.min(RULES.slowest, extra * RULES.perExtra); L.next = s.tick + RULES.every + Math.round(L.delay / DT); if (!on) return;
  if (L.delay > was && tell(s, `rules:load:${L.delay}`, RULES.quiet)) report(s, 'warn', 'Operations', L.capacity <= 0 ? `Nobody is at the desks in operations. The rules only get a look every ${RULES.slowest} seconds.` : `${on} rules, and we can follow ${L.capacity}. Every rule acts ${L.delay} seconds later.`, { ref: { kind: 'comp', id: 'OPS' } });
  const look: Look = { view: new Subjects(s), hands: RULES.hands };
  let recent = 0; for (let i = s.ruleLog.length - 1; i >= 0 && s.ruleLog[i]!.t > s.time - 60; i--) recent++;
  if (recent >= RULES.busiest) { look.hands = 0; if (tell(s, 'rules:busy', RULES.quiet)) report(s, 'warn', 'Rules', `The rules gave ${recent} orders in a minute, more than the ship can follow. The rest has to wait.`); }
  for (const a of s.ruleAsks) if (a.until <= s.time) { const t = s.rules.find((r) => r.id === a.rule)?.tasks.find((x) => x.key === a.task); if (t?.state === 'asked') t.state = 'yielded'; }
  s.ruleAsks = s.ruleAsks.filter((a) => a.until > s.time);
  for (const r of s.rules) if (r.enabled) refresh(s, r, look.view);
  for (const r of [...s.rules]) if (r.enabled) { if (r.restUntil > s.time) continue; r.restWhy = null; for (const t of [...r.tasks]) tend(s, r, t, look); }
}

// ---------------------------------------------------------------- what sets rules off, and when it is over

const newTask = (s: SimState, key: string): RuleTask => ({ key, since: s.time, tries: 0, next: 0, state: 'open', act: null, why: null, waiting: false, over: null });
function refresh(s: SimState, r: Rule, view: Subjects): void {
  const word = TRIGGERS[r.when.kind]!, test = TRIGGER[r.when.kind]!, now: string[] = [];
  for (const x of view.all(SCOPE_KIND[r.scope.kind]!)) {
    if (!inScope(r.scope, x)) continue; const v = test(s, x, r.when.args, r.latched.includes(x.key)); if (v === false || v === '') continue;
    const key = typeof v === 'string' ? `${x.key}#${v}` : x.key; now.push(key);
    if (!word.falls && !r.latched.includes(key) && (r.primed || !word.event)) r.tasks.push(newTask(s, key));
  }
  if (word.falls) for (const k of r.latched) if (!now.includes(k) && view.get(k)) r.tasks.push(newTask(s, k));
  r.latched = now; r.primed = true;
  r.tasks = r.tasks.filter((t) => { const x = view.get(t.key), stay = !!x && (word.event ? pending(s, r, t, x) : now.includes(t.key)); if (!stay) { drop(s, r, t, true); s.ruleAsks = s.ruleAsks.filter((a) => a.rule !== r.id || a.task !== t.key); } return stay; });
  for (const h of [...r.holds]) check(s, r, h);
}
/** Is a moment that has passed still worth acting on? */
function pending(s: SimState, r: Rule, t: RuleTask, x: Subject): boolean {
  const d = x.drone, m = d && s.deck.moves.find((y) => y.drone === d.id);
  // Under the player's hand it waits. Once the player has decided where the drone goes, there is nothing left to do.
  if (d?.manual) { if (onBoard(d) && (m?.source.by === 'player' || d.plan.length || d.job)) return false; if (t.state === 'open') t.since = s.time; }
  if (t.state === 'kept') return s.time - t.since < RULES.stay; if (s.time - t.since < RULES.patience) return true;
  if (t.why && !t.waiting && t.tries) report(s, 'warn', 'Rules', `${r.name}: gave up on ${x.name}. ${t.why.text}.`, { cause: byRule(r.id), ref: x.ref }); return false;
}
/** Let go of what a task keeps. A tow or a landing under way is finished all the same. */
function drop(s: SimState, r: Rule, t: RuleTask, all = false): void { release(s, r, (h) => h.task === t.key && h.until === 'reason'); if (!all) { t.state = 'open'; t.act = null; } }

const droneOf = (s: SimState, h: { key: string; value: string }): Drone | null => { const [k, id] = h.key.split(':'); return k === 'spot' ? findDrone(s, Number(h.value)) : ['trip', 'mission', 'clear', 'launch', 'charge', 'wings'].includes(k!) ? findDrone(s, Number(id)) : null; };
/** Is what this hold was for done? */
function done(s: SimState, r: Rule, h: RuleHold): boolean {
  const d = droneOf(s, h), id = h.key.split(':')[1];
  switch (h.until) {
    case 'reason': return !r.tasks.some((t) => t.key === h.task);
    case 'home': return !d || !airborne(d);
    case 'trip': return !d || !onBoard(d) || (!s.deck.moves.some((m) => m.drone === d.id) && !d.plan.some((p) => p.do === 'goto' || (p.do === 'launch' && !onCatapult(d))));
    case 'job': return !d || (!d.job && !d.plan.some((p) => p.do === 'load' || p.do === 'repair'));
    case 'wings': return !d || Math.abs(d.fold - d.foldTarget) < 0.01;
    case 'launch': return !d || airborne(d) || (d.phase !== 'launch' && !onCatapult(d) && !d.plan.some((p) => p.do === 'launch'));
    case 'land': return !d || !airborne(d) || (!d.cleared && d.phase !== 'final');
    case 'lift': { const l = s.deck.lifts.find((x) => x.id === id); return !l || l.pos === l.target || String(l.target) !== h.value; }
    case 'team': { const t = s.teams.find((x) => String(x.id) === id); return !t || t.taskSource.by !== 'rule' || `${t.task.kind}:${'comp' in t.task ? t.task.comp : ''}` !== h.value; }
    default: return true;
  }
}
function check(s: SimState, r: Rule, h: RuleHold): void {
  const t = r.tasks.find((x) => x.key === h.task), d = droneOf(s, h), off = (): void => { r.holds = r.holds.filter((x) => x !== h); };
  if (d?.manual) { off(); if (t && t.state === 'kept') { t.state = 'open'; t.act = null; t.next = s.time + 1; } if (h.until !== 'reason' && !done(s, r, h)) clash(s, 'player', r, { kind: 'drone', id: d.id }, `You took ${d.tail} over from "${r.name}"`); return; }
  if (h.world && world(s, h.key) !== h.world) {
    off(); if (h.key === 'push' && s.power.scram > 0) { if (t) drop(s, r, t); return; } if (!t) return;
    t.state = 'yielded'; t.over = { by: 'player', since: s.time }; r.overridden++; const what = thing(s, h.key);
    clash(s, 'player', r, what.ref, `You changed ${what.name} yourself. "${r.name}" leaves it alone until its reason is over`, true); return;
  }
  if (done(s, r, h)) release(s, r, (x) => x === h);
}

// ---------------------------------------------------------------- acting

function tend(s: SimState, r: Rule, t: RuleTask, look: Look): void {
  if (t.state === 'asked' || t.state === 'yielded') return; const x = look.view.get(t.key); if (!x) return;
  const bad = r.ifs.find((c) => !holds(s, x, c, t.state === 'kept'));
  if (bad) { if (t.state !== 'open') drop(s, r, t); t.waiting = true; t.tries = 0; t.why = reason('if', `Not now: ${chipText(CONDITIONS, { ...bad, ...(bad.not ? { not: false } : { not: true }) })}`, [x.ref]); return; }
  if (t.next > s.time || look.hands <= 0) return;
  if (t.state === 'kept' && !ACTIONS[r.then[t.act!]!.kind]!.keep) return;
  const last = r.cooldown && t.state !== 'kept' ? s.ruleLog.findLast((a) => a.rule === r.id && base(a.on) === base(x.key)) : undefined;
  if (last && s.time - last.t < r.cooldown) { t.waiting = true; t.why = reason('cooldown', `Waits ${Math.ceil(r.cooldown - s.time + last.t)} more seconds before it does this to ${x.name} again`, [x.ref]); return; }

  let why: Reason | null = null, over: Rule | null = null, idle = false;
  const deal: Deal = { rule: r.id, taken: (key, value) => s.rules.some((o) => o.holds.some((h) => h.key === key && h.value !== value)) };
  for (const [i, chip] of r.then.entries()) {
    if (t.state === 'kept' && i !== t.act) continue;
    const step = ACTION[chip.kind]!(s, x, chip.args, deal); if ('code' in step) { why ??= step; continue; }
    if (step.tell && look.hands <= 0) return;
    const mine = step.wants.map((w) => droneOf(s, w)).find((d) => d?.manual); if (mine && (step.parts.length || step.wants.length)) { why ??= reason('manual', `${mine.tail} is under your orders`, [{ kind: 'drone', id: mine.id }], { fix: { type: 'releaseManual', drone: mine.id } }); idle = true; continue; }
    const rv = step.wants.map((w) => rival(s, r, t, w)).find((v) => v); if (rv) { if (rv.rule === r) why ??= reason('kept', `${thing(s, rv.hold.key, true).name} is kept for something else by the same rule`, [thing(s, rv.hold.key).ref]); else { over ??= rv.rule; lost(s, r, t, rv.rule, rv.hold.key); } continue; }
    if (r.ask && t.state === 'open' && (step.parts.length || step.tell)) { ask(s, r, t, step); return; }
    let did = 0, refused: Reason | null = null; const before = s.nextId, first = step.parts.find((p) => p.want)?.want ?? step.wants[0] ?? { key: `say:${base(x.key)}`, value: '', until: 'reason' as const };
    for (const p of step.parts) {
      if (look.hands <= 0) break; const pv = p.want ? rival(s, r, t, p.want) : null; if (pv) { if (pv.rule !== r) { over ??= pv.rule; lost(s, r, t, pv.rule, pv.hold.key); } continue; }
      const old = p.want ? world(s, p.want.key) : '', olds = step.wants.map((w) => world(s, w.key)), res = applyOrder(s, p.order, byRule(r.id)); if (!res.ok) { refused ??= res.reason; continue; }
      did++; look.hands--; if (p.want) take(s, r, t, p.want, old); step.wants.forEach((w, k) => take(s, r, t, w, olds[k]!));
    }
    if (step.parts.length && !did) { why ??= refused; continue; }
    if (!step.parts.length) for (const w of step.wants) take(s, r, t, w, world(s, w.key));
    if (step.adopt) { step.adopt.cause = byRule(r.id); for (const m of s.deck.moves) if (m.drone === step.adopt.id) m.source = byRule(r.id); }
    if (step.tell) look.hands--;
    if (did || step.tell || step.adopt) acted(s, r, x, step, first, before);
    t.why = null; t.over = null; t.tries = 0; t.waiting = false; t.act = i; t.next = s.time + (step.again ?? RULES.recheck);
    if (TRIGGERS[r.when.kind]!.event && !ACTIONS[chip.kind]!.keep) r.tasks = r.tasks.filter((y) => y !== t); else t.state = 'kept'; return;
  }
  if (t.state === 'kept') drop(s, r, t); t.why = why; t.waiting = idle || !!over; if (!over) t.over = null;
  if (t.waiting) { t.next = s.time + 1; return; }
  // Nothing worked. Try again, less and less often, and say so once.
  t.tries++; t.next = s.time + Math.min(RULES.retryMost, RULES.retry * (1 << Math.min(8, t.tries - 1)));
  if (t.tries === RULES.sayAfter && why && tell(s, `rules:stuck:${r.id}:${why.code}`, RULES.quiet)) report(s, 'warn', 'Rules', `${r.name}: ${x.kind === 'ship' ? 'has to wait' : `nothing to be done for ${x.name} yet`}. ${why.text}.`, { cause: byRule(r.id), ref: x.ref });
}

/** Who above this rule, or which other task of the same rule, has it already and wants it otherwise. */
function rival(s: SimState, r: Rule, t: RuleTask, w: Want): { rule: Rule; hold: RuleHold } | null {
  for (const o of s.rules) { for (const h of o.holds) if (h.key === w.key && h.value !== w.value && (o !== r || h.task !== t.key)) return { rule: o, hold: h }; if (o === r) return null; } return null;
}
/** Take hold of something. Rules further down lose it and may try again later. */
function take(s: SimState, r: Rule, t: RuleTask, w: Want, old: string): void {
  let was = old; const place = s.rules.indexOf(r);
  for (const o of s.rules.slice(place + 1)) for (const h of [...o.holds]) {
    if (h.key !== w.key || h.value === w.value) continue; if (h.was) was = h.was; o.holds = o.holds.filter((y) => y !== h);
    const y = o.tasks.find((k) => k.key === h.task); if (y) { y.state = 'open'; y.act = null; y.next = s.time + RULES.retry; lost(s, o, y, r, h.key); } else { o.overridden++; const what = thing(s, h.key); clash(s, r, o, what.ref, `"${r.name}" took ${what.name} from "${o.name}"`); }
  }
  const now = world(s, w.key), h = r.holds.find((y) => y.key === w.key && y.task === t.key); if (h) { h.value = w.value; h.until = w.until; h.world = now; } else r.holds.push({ key: w.key, value: w.value, until: w.until, task: t.key, since: s.time, world: now, was });
}
function lost(s: SimState, r: Rule, t: RuleTask, to: Rule, key: string): void {
  if (t.over?.by === to.id) return; t.over = { by: to.id, since: s.time }; r.overridden++; const what = thing(s, key); clash(s, to, r, what.ref, `"${to.name}" has ${what.name}. "${r.name}" wanted it too`);
}
function clash(s: SimState, winner: Rule | 'player', loser: Rule, ref: Ref, text: string, say = false): void {
  const id = winner === 'player' ? winner : winner.id, same = s.clashes.find((c) => c.winner === id && c.loser === loser.id && c.ref.kind === ref.kind && c.ref.id === ref.id && s.time - c.t < RULES.quiet); if (same) { same.t = s.time; same.text = text; return; }
  s.clashes.push({ t: s.time, winner: id, loser: loser.id, ref, text }); if (s.clashes.length > RULES.clashes) s.clashes.shift(); emit(s, 'clash', refOf(loser));
  if (say || (winner !== 'player' && tell(s, `rules:clash:${id}:${loser.id}`, RULES.quiet))) report(s, 'info', 'Rules', `${text}.`, { cause: winner === 'player' ? { by: 'player' } : byRule(winner.id), ref });
}
/** What a key stands for, in words. */
export function thing(s: SimState, key: string, start = false): { name: string; ref: Ref } {
  const [k, id] = key.split(':') as [string, string?], ship: Ref = { kind: 'ship', id: 0 }, out = ((): { name: string; ref: Ref } => {
    switch (k) {
      case 'bus': return { name: `power for ${BUS_NAME[id as BusId]}`, ref: { kind: 'bus', id: id! } }; case 'spot': return { name: id!, ref: { kind: 'spot', id: id! } }; case 'door': return { name: `door ${id}`, ref: { kind: 'door', id: id! } };
      case 'team': return { name: s.teams.find((t) => String(t.id) === id)?.callsign ?? 'a team', ref: { kind: 'team', id: Number(id) } }; case 'lift': return { name: `lift ${id!.slice(1)}`, ref: { kind: 'lift', id: id! } };
      case 'heading': return { name: 'the course', ref: ship }; case 'speed': return { name: 'the speed', ref: ship }; case 'push': return { name: 'the reactor', ref: { kind: 'comp', id: 'RCT' } }; case 'priority': return { name: 'the power list', ref: ship };
      case 'stack': return { name: 'the stack', ref: ship }; case 'ballast': return { name: 'the trim tanks', ref: ship }; case 'tasking': return { name: s.taskings.find((x) => String(x.id) === id)?.title ?? 'a tasking', ref: { kind: 'tasking', id: Number(id) } };
      default: return { name: findDrone(s, Number(id))?.tail ?? 'it', ref: { kind: 'drone', id: Number(id) } };
    }
  })(); return start ? { ...out, name: out.name.charAt(0).toUpperCase() + out.name.slice(1) } : out;
}

function ask(s: SimState, r: Rule, t: RuleTask, step: Step): void {
  if (s.ruleAsks.length >= RULES.asks) { t.waiting = true; t.why = reason('asks', 'Other questions are waiting for you first'); return; }
  t.state = 'asked'; t.why = null; s.ruleAsks.push({ id: s.nextId++, rule: r.id, task: t.key, text: step.text, ref: step.ref, until: s.time + RULES.ask }); report(s, 'warn', 'Rules', `${r.name} asks: ${step.text}?`, { cause: byRule(r.id), ref: step.ref });
}
/** Remember it, say so once with the name of the rule, and watch for rules running in circles. */
function acted(s: SimState, r: Rule, x: Subject, step: Step, w: { key: string; value: string }, before: number): void {
  r.fired++; r.lastFired = s.time; s.ruleLog.push({ t: s.time, rule: r.id, key: w.key, value: w.value, on: x.key, text: step.text, ref: step.ref }); if (s.ruleLog.length > RULES.log) s.ruleLog.splice(0, s.ruleLog.length - RULES.log);
  emit(s, 'rule', refOf(r), { x: 0, y: 0, mag: step.tell === 'pause' ? 2 : step.tell ? 1 : 0.5 });
  // The station that carries it out may have said so already. Then only the name of the rule is missing.
  const said = s.reports.findLast((p) => p.id >= before && p.cause?.by === 'rule' && p.cause.ruleId === r.id);
  if (said) said.text += ` Rule: ${r.name}.`; else if (step.tell || tell(s, `rules:did:${r.id}:${step.text}`, RULES.quiet)) report(s, step.tell ? 'warn' : 'info', 'Rules', `${r.name}: ${step.text}.`, { cause: byRule(r.id), ref: step.ref });
  circles(s, r, x, w.key);
}
function circles(s: SimState, r: Rule, x: Subject, key: string): void {
  const F = RULES.fight, same = s.ruleLog.filter((a) => a.key === key && a.t > s.time - F.window && (!a.on.startsWith('drone:') || a.on === x.key)), who = new Set(same.map((a) => a.rule)); let turns = 0;
  same.forEach((a, i) => { if (i && a.rule !== same[i - 1]!.rule && a.value !== same[i - 1]!.value) turns++; });
  if (same.length >= F.acts && turns >= F.acts - 1) {
    const both = s.rules.filter((o) => who.has(o.id)), low = both[both.length - 1]!, top = both.find((o) => o !== low); if (!top) return; const what = thing(s, key);
    rest(s, low, reason('fight', `"${top.name}" and "${low.name}" keep undoing each other over ${what.name}`, [refOf(top), refOf(low), what.ref])); clash(s, top, low, what.ref, `"${top.name}" and "${low.name}" keep undoing each other over ${what.name}`); return;
  }
  if (key !== 'stack' && same.filter((a) => a.rule === r.id && a.on === x.key && a.t > s.time - RULES.window).length >= RULES.repeats) rest(s, r, reason('loop', `"${r.name}" did the same ${RULES.repeats} times in ${RULES.window / 60} minutes for ${x.name}`, [refOf(r), x.ref]));
}
/** A rule that goes round in circles stands down for a while, longer every time. */
function rest(s: SimState, r: Rule, why: Reason): void {
  if (s.time - r.restUntil > RULES.restMost * 2) r.rests = 0; const sec = Math.min(RULES.restMost, RULES.rest * (r.rests + 1)); r.rests++; r.restUntil = s.time + sec; r.restWhy = why;
  for (const t of r.tasks) drop(s, r, t); report(s, 'warn', 'Rules', `${why.text}. "${r.name}" stands down for ${sec} seconds.`, { cause: byRule(r.id), ref: refOf(r) });
}
