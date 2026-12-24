import { emit, reason, report } from '../../core/log.ts';
import { clamp, clamp01, dirWorld, hypot, lerp, smooth, TAU } from '../../core/math.ts';
import { no, OK, type Handlers } from '../../core/orders.ts';
import { rnd, rndRange, roll } from '../../core/rng.ts';
import { airborne, DT } from '../../core/state.ts';
import { ACTORS, hostileKind, OWN_RADAR, OWN_VISUAL, THINGS } from '../../data/actors.ts';
import { CLUTTER, JAM, SENSORS, TRACK } from '../../data/sensors.ts';
import type { Contact, Looks, Projectile, SimState } from '../../types.ts';
import { signatureNow } from '../hostiles/api.ts';
import { addEcho, contactById, dropContact, newContact, rangeTo, type Truth } from './api.ts';
import { lookAt, makeScan, type Scan, type Target } from './look.ts';
import { tell } from './words.ts';

/** What is really there, for the crew to get right or wrong. */
interface Facts { truth: Truth; looks: Looks; side: Contact['guess']; doubt: number; confuse: readonly Looks[]; vx: number; vy: number; start: number; answers: boolean }

/**
 * The picture. Every target gets a look a few times a second, targets take turns. Contacts are
 * carried on along their course between looks and grow vague when nobody sees them.
 */
export function sensorsSystem(s: SimState): void {
  s.sensors.signature = signatureNow(s);
  carryOn(s);
  const k = makeScan(s), tracks = new Map<number, Contact>();
  for (const c of s.contacts) { const t = s.contactTruth[c.id]; if (t && t.kind !== 'none') tracks.set(t.id, c); }
  for (const a of s.actors) {
    if (a.dead || (s.tick + a.id) % SENSORS.every !== 0) continue;
    const d = ACTORS[a.kind], p = a.pose;
    visit(s, k, tracks.get(a.id) ?? null, { id: a.id, x: p.x, y: p.y, z: p.z, domain: d.domain, radar: d.radar, visual: d.visual, lit: d.lit, noise: d.domain === 'sub' ? 0.6 + a.speed / 8 : 0 },
      { truth: { kind: 'actor', id: a.id }, looks: a.kind, side: a.side, doubt: d.doubt, confuse: d.confuse, vx: (p.x - p.px) / DT, vy: (p.y - p.py) / DT, start: TRACK.start, answers: d.answers && !a.stores.silent }, SENSORS.every * DT);
  }
  for (const d of s.drones) if (airborne(d) && (s.tick + d.id) % SENSORS.every === 0) {
    const c = tracks.get(d.id) ?? null, p = d.pose;
    // With a good link it tells us itself where it is. Without one it is just another echo.
    if (!strange(s, d.id, d.link)) { if (c) dropContact(s, c.id); continue; }
    visit(s, k, c, { id: d.id, x: p.x, y: p.y, z: p.z, domain: 'air', radar: OWN_RADAR[d.type], visual: OWN_VISUAL, lit: false, noise: 0 },
      { truth: { kind: 'drone', id: d.id }, looks: 'own', side: 'friendly', doubt: TRACK.strangerDoubt, confuse: ['recon', 'loiter', 'surveyDrone'], vx: (p.x - p.px) / DT, vy: (p.y - p.py) / DT, start: TRACK.start, answers: false }, SENSORS.every * DT);
  }
  for (const q of s.projectiles) if (q.side === 'hostile' && (s.tick + q.id) % 2 === 0) visitWeapon(s, k, tracks.get(q.id) ?? null, q);
  echoes(s, k);
  if (s.tick % 10 === 0) tell(s);
}

/** Weak links drop out now and then, and then our own drone looks like a stranger. */
function strange(s: SimState, id: number, link: 'good' | 'weak' | 'lost'): boolean {
  return link === 'lost' || (link === 'weak' && roll(s.seed, 'combat', id, 300 + Math.floor(s.time / TRACK.weakWindow)) < TRACK.weakStranger);
}

const WEAPON: Partial<Record<Projectile['kind'], 'missile' | 'seeker' | 'torpedo'>> = { missile: 'missile', sam: 'missile', bomb: 'missile', seeker: 'seeker', torpedo: 'torpedo' };
function visitWeapon(s: SimState, k: Scan, c: Contact | null, q: Projectile): void {
  const kind = WEAPON[q.kind]; if (!kind) return; const p = q.pose, T = THINGS[kind];
  visit(s, k, c, { id: q.id, x: p.x, y: p.y, z: p.z, domain: 'missile', radar: T.radar, visual: T.visual, lit: false, noise: kind === 'torpedo' ? 1 : 0 },
    { truth: { kind: 'projectile', id: q.id }, looks: kind, side: 'hostile', doubt: 0, confuse: [], vx: q.vx, vy: q.vy, start: TRACK.sure, answers: false }, 2 * DT);
}

/** Dead reckoning between looks. The circle of doubt grows, the crew grows less sure, and in the end the track is dropped. */
function carryOn(s: SimState): void {
  for (const c of [...s.contacts]) {
    c.px = c.x; c.py = c.y; c.x += c.vx * DT; c.y += c.vy * DT;
    const age = s.time - c.seenAt; if (age <= 1) continue;
    c.err = Math.min(TRACK.errMax, c.err + (TRACK.grow + TRACK.growSpeed * hypot(c.vx, c.vy)) * DT);
    if (age > TRACK.lost[c.domain]) c.confidence = Math.max(TRACK.start, c.confidence - TRACK.fade * DT);
    if (age > TRACK.drop[c.domain]) dropContact(s, c.id);
  }
}

/** One look at one target by everybody who can see it. */
function visit(s: SimState, k: Scan, c: Contact | null, t: Target, f: Facts, dt: number): void {
  const look = lookAt(s, k, t, c !== null); if (!look) return;
  // The error wanders slowly, so a rough track slides about instead of jittering.
  const n = Math.floor(s.time / TRACK.biasSeconds), u = smooth(s.time / TRACK.biasSeconds - n), wob = (i: number): number => 2 * lerp(roll(s.seed, 'combat', t.id, i + 2 * n), roll(s.seed, 'combat', t.id, i + 2 * n + 2), u) - 1;
  const mx = t.x + wob(20000) * look.err * TRACK.bias, my = t.y + wob(20001) * look.err * TRACK.bias;
  if (!c) {
    c = newContact(s, { x: mx, y: my, z: t.z, domain: t.domain, err: look.err }, f.truth, look.by, look.src); if (!c) return;
    c.confidence = f.start; c.vx = f.vx; c.vy = f.vy;
  } else {
    // A track nobody has seen for a while jumps to where it really is, a held one is nudged.
    const g = s.time - c.seenAt > 4 ? 1 : TRACK.follow; c.x += (mx - c.x) * g; c.y += (my - c.y) * g; c.z += (t.z - c.z) * Math.max(g, 0.5); c.err += (look.err - c.err) * g;
    const h = Math.max(g === 1 ? 0.6 : 0, TRACK.velocity); c.vx += (f.vx - c.vx) * h; c.vy += (f.vy - c.vy) * h;
  }
  c.seenAt = s.time; c.by = look.by; c.how = look.src; c.told.lost = false; c.jammed = k.jamTotal > 0.25 && look.src === 'radar';
  if (c.confidence < look.cap) c.confidence = Math.min(look.cap, c.confidence + look.rate * dt);
  judge(s, c, t, f);
}

/** Turn looking into an opinion, which may be wrong until somebody is close enough. */
function judge(s: SimState, c: Contact, t: Target, f: Facts): void {
  if (f.answers && c.confidence < TRACK.answered && rangeTo(s, c) < TRACK.answerRange && s.time - c.firstSeen > lerp(TRACK.answerMin, TRACK.answerMax, roll(s.seed, 'combat', t.id, 2))) { c.confidence = TRACK.answered; c.how = 'radio'; }
  const before = c.guess;
  if (c.confidence >= TRACK.sure) { c.looks = f.looks; c.guess = f.side; }
  else if (c.looks === null && c.confidence >= TRACK.guess) {
    const p = Math.min(TRACK.doubtMax, f.doubt * (1 + TRACK.doubtRain * s.env.rain + (c.jammed ? TRACK.doubtJam : 0)));
    c.looks = f.confuse.length && roll(s.seed, 'combat', c.id, 3) < p ? f.confuse[Math.floor(roll(s.seed, 'combat', c.id, 4) * f.confuse.length)]! : f.looks;
    c.guess = c.looks === 'own' ? 'friendly' : hostileKind(c.looks) ? 'hostile' : 'neutral';
  }
  // Whatever it is, something fast and close that comes straight at us is treated as an attack.
  const C = TRACK.charge, r = rangeTo(s, c), v = hypot(c.vx, c.vy);
  if (c.guess !== 'hostile' && c.confidence < C.confidence && c.domain === 'air' && r < C.range && v > C.speed && s.time - c.firstSeen > C.after && ((s.ship.x - c.x) * c.vx + (s.ship.y - c.y) * c.vy) / (r * v) > C.aim) { c.guess = 'hostile'; c.confidence = C.confidence - 0.05; }
  if (c.playerId !== null && c.playerId !== c.guess && c.confidence >= TRACK.contradict && c.guess !== 'unknown') {
    report(s, 'warn', 'Sensors', `${c.label} is ${c.guess}, we are certain. Your mark is taken off.`, { ref: { kind: 'contact', id: c.id } }); c.playerId = null;
  }
  if (c.guess !== before && c.guess !== 'unknown') emit(s, 'identified', { kind: 'contact', id: c.id }, { x: c.x, y: c.y, z: c.z, frame: 'world', mag: c.guess === 'hostile' ? 2 : 1 });
}

// ---------------------------------------------------------------- things that are not there

function echoes(s: SimState, k: Scan): void {
  let n = 0;
  for (const c of [...s.contacts]) {
    const t = s.contactTruth[c.id]; if (!t || t.kind !== 'none') continue; n++;
    if (k.radar <= 0) continue; // Nobody is looking: it fades like any other.
    if (s.tick >= t.id) { dropContact(s, c.id); continue; }
    c.seenAt = s.time; const cap = c.jammed ? JAM.echoCap : CLUTTER.cap; if (c.confidence < cap) c.confidence = Math.min(cap, c.confidence + JAM.echoGrow * DT);
    if (c.looks === null && c.confidence >= TRACK.guess) { c.looks = c.domain === 'air' ? 'recon' : 'raider'; c.guess = 'hostile'; }
    if ((s.tick + c.id) % SENSORS.every === 0) expose(s, k, c);
  }
  if (s.tick % 10 !== 5 || k.radar <= 0) return;
  // The combat stream, so that false echoes never change the weather or a landing.
  const E = s.env, rough = clamp01(CLUTTER.rain * E.rain + CLUTTER.perSea * Math.max(0, E.seaState - CLUTTER.calm)), S = s.ship;
  if (k.jamTotal > JAM.echoFloor && n < JAM.maxEchoes && rnd(s, 'combat') < JAM.echoes * k.jamTotal) {
    const b = rnd(s, 'combat') * TAU, r = rndRange(s, 'combat', 3000, Math.max(4000, k.radar)), v = rndRange(s, 'combat', 25, 80), h = rnd(s, 'combat') * TAU;
    addEcho(s, { x: S.x + r * dir(b).x, y: S.y + r * dir(b).y, z: 400, domain: 'air', vx: dir(h).x * v, vy: dir(h).y * v, seconds: rndRange(s, 'combat', JAM.echoMin, JAM.echoMax), jammed: true });
  } else if (rough > CLUTTER.least && n < CLUTTER.most && rnd(s, 'combat') < CLUTTER.rate * rough * clamp(s.power.got.sensors / 2, 0.5, 2)) {
    const b = rnd(s, 'combat') * TAU, r = rndRange(s, 'combat', CLUTTER.near, Math.min(CLUTTER.far, k.radar * 0.7)), v = rndRange(s, 'combat', 0, 3), h = rnd(s, 'combat') * TAU;
    addEcho(s, { x: S.x + r * dir(b).x, y: S.y + r * dir(b).y, domain: 'surface', vx: dir(h).x * v, vy: dir(h).y * v, seconds: rndRange(s, 'combat', CLUTTER.seconds[0], CLUTTER.seconds[1]) });
  }
}
const dir = dirWorld;

/** Somebody looks at the place and sees empty sea. */
function expose(s: SimState, k: Scan, c: Contact): void {
  const near = (x: number, y: number, reach: number): boolean => hypot(c.x - x, c.y - y) < reach * CLUTTER.exposed;
  const d = k.drones.find((e) => e.camera > 0 && near(e.x, e.y, e.camera)), who = d ? s.drones.find((x) => x.id === d.ref.id)?.tail ?? 'A drone' : near(s.ship.x, s.ship.y, k.eyes) ? 'Lookouts' : null;
  if (!who || s.time - c.firstSeen < 6) return;
  if (c.told.seen) report(s, 'info', 'Sensors', `${who}: nothing at ${c.label}, only ${c.jammed ? 'jamming' : 'sea clutter'}.`, d ? { ref: d.ref } : {});
  dropContact(s, c.id);
}

// ---------------------------------------------------------------- orders

export const sensorsOrders: Handlers = {
  radar(s, o, src) {
    if (o.mode !== 'on' && o.mode !== 'silent') return no(reason('badMode', 'The radar is either on or silent'));
    if (s.sensors.radar === o.mode) return OK;
    s.sensors.radar = o.mode; report(s, 'info', 'Sensors', o.mode === 'silent' ? 'Radar silent. We are harder to find, and we see only with our eyes and our drones.' : 'Radar on.', { cause: src }); return OK;
  },
  jam(s, o, src) {
    const got = s.power.got.sensors; if (o.on === s.sensors.jam) return OK;
    if (o.on && got < JAM.notches) return no(reason('power', `Jamming needs ${JAM.notches} notches on sensors, it gets ${Math.floor(got)}`, [{ kind: 'bus', id: 'sensors' }], { actual: got, limit: JAM.notches, fix: { type: 'power', bus: 'sensors', notches: JAM.notches } }));
    s.sensors.jam = !!o.on; report(s, o.on ? 'warn' : 'info', 'Sensors', o.on ? 'Jamming. Their sensors suffer, ours too, and everyone knows where we are.' : 'Jamming off.', { cause: src }); return OK;
  },
  identify(s, o, src) {
    const c = contactById(s, o.contact); if (!c) return no(reason('noContact', 'That contact is gone'));
    if (o.as !== null && o.as !== 'friendly' && o.as !== 'neutral' && o.as !== 'hostile') return no(reason('badMark', 'A contact is friendly, neutral or hostile', [{ kind: 'contact', id: c.id }]));
    if (o.as !== null && c.confidence >= TRACK.contradict && c.guess !== 'unknown' && c.guess !== o.as) return no(reason('certain', `${c.label} is ${c.guess}, we are ${Math.round(c.confidence * 100)} percent sure`, [{ kind: 'contact', id: c.id }], { actual: c.confidence * 100, limit: TRACK.contradict * 100 }));
    c.playerId = o.as; report(s, 'info', 'Sensors', o.as ? `${c.label} marked ${o.as}.` : `${c.label}, mark taken off.`, { cause: src, ref: { kind: 'contact', id: c.id } }); return OK;
  },
};
