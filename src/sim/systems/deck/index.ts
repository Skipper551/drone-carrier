import { no, OK, type Handlers } from '../../core/orders.ts';
import { emit, reason } from '../../core/log.ts';
import { approach } from '../../core/math.ts';
import { DT, findDrone, frameOf, onBoard } from '../../core/state.ts';
import { LIFTS } from '../../data/layout.ts';
import type { Drone, SimState } from '../../types.ts';
import { stripFoul } from './api.ts';
import { advanceBots, advanceLifts, advanceMoves, cancelMove, grantMoves, keepPoses, liftObstructed, startMove } from './moves.ts';
import { liftJam, liftOf, moveOf, moveRefusal, occupant, outsideKey } from './trip.ts';

/** Called once per step, in the order given in step.ts. */
export function deckSystem(s: SimState): void {
  const key = outsideKey(s); if (key !== s.deck.seen) { s.deck.seen = key; s.deck.rev++; }
  keepPoses(s);
  advanceLifts(s); advanceBots(s); advanceMoves(s); grantMoves(s);
  for (const d of s.drones) if (onBoard(d)) foldWings(s, d);
  s.deck.strip.foul = stripFoul(s);
}

function foldWings(s: SimState, d: Drone): void {
  if (d.fold === d.foldTarget || !frameOf(d).folds) return;
  const was = d.fold; d.fold = approach(d.fold, d.foldTarget, DT / frameOf(d).foldSeconds); if (Math.abs(d.fold - d.foldTarget) < 1e-9) d.fold = d.foldTarget;
  if (was < 0.5 !== d.fold < 0.5 || d.fold === d.foldTarget) s.deck.rev++;
}

export const deckOrders: Handlers = {
  move(s, o, src) {
    const d = findDrone(s, o.drone), r = moveRefusal(s, d, o.to, o.via ?? null); if (r || !d) return no(r!);
    startMove(s, d, o.to, o.via ?? null, src); return OK;
  },
  cancel(s, o, src) {
    const d = findDrone(s, o.drone), m = d ? moveOf(s, d.id) : null;
    if (!d || !m) return no(reason('noMove', `${d?.tail ?? 'It'} is not on the move`, d ? [{ kind: 'drone', id: d.id }] : []));
    return cancelMove(s, m, d, src) ? OK : no(reason('noWayBack', `${d.tail} has nowhere else to go, the tow goes on`, [{ kind: 'drone', id: d.id }]));
  },
  liftSend(s, o, src) {
    const l = s.deck.lifts.find((x) => x.id === o.lift); if (!l) return no(reason('noLift', 'There is no such lift'));
    const ref = { kind: 'lift' as const, id: l.id }, name = LIFTS[l.id].name, jam = liftJam(s, l); if (jam) return no(jam);
    if (l.target === o.level) return no(reason('already', l.pos === o.level ? `${name} is already there` : `${name} is on its way`, [ref]));
    if (l.claim !== null) { const m = s.deck.moves.find((x) => x.id === l.claim), d = m ? findDrone(s, m.drone) : null; return no(reason('liftBusy', `${name} is carrying ${d?.tail ?? 'a tow'}`, [ref, ...(d ? [{ kind: 'drone' as const, id: d.id }] : [])])); }
    if ((l.pos === 0 || l.pos === 1) && liftObstructed(s, l)) return no(reason('liftBlocked', `Something is standing on the edge of ${name}`, [ref]));
    l.target = o.level; l.cause = src; s.deck.rev++; return OK;
  },
};
void emit; void liftOf; void occupant;
