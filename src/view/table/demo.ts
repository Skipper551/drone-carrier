import type { Game } from '../../game/game.ts';
import type { ScenarioDef } from '../../sim/index.ts';
import { findDrone } from '../../sim/index.ts';

/** Development only: a deck with many things going on at once, to judge drawing without playing for ten minutes. */
export const BUSY: ScenarioDef = {
  id: 'busy', name: 'Busy deck', blurb: '', minutes: 0,
  env: { windFrom: 60, windSpeed: 14, seaState: 1.2, hour: 9 }, ship: { heading: 35, speed: 14 },
  power: { propulsion: 5, catapults: 3, charging: 5, sensors: 3, weapons: 2, life: 2 },
  airgroup: [
    { type: 'scout', num: 3, spot: 'C1', spread: true }, { type: 'interceptor', num: 7, spot: 'C2' }, { type: 'relay', num: 2, spot: 'A5', battery: 0.62 },
    { type: 'interceptor', num: 12, spot: 'A4', battery: 0.18 }, { type: 'strike', num: 21, spot: 'A3' }, { type: 'jammer', num: 6, spot: 'S1', battery: 0.5 }, { type: 'subhunter', num: 8, spot: 'S2' },
    { type: 'swarm', num: 1, spot: 'J1' }, { type: 'scout', num: 1, spot: 'H5' }, { type: 'interceptor', num: 9, spot: 'H6', battery: 0.4 }, { type: 'interceptor', num: 4, spot: 'H8' },
    { type: 'relay', num: 5, spot: 'H2' }, { type: 'lifter', num: 1, spot: 'HV1' }, { type: 'strike', num: 22, spot: 'H3', hull: 0.55 }, { type: 'jammer', num: 9, spot: 'H9' },
    { type: 'scout', num: 14, air: { x: -2600, y: -3100, z: 200, phase: 'return' }, battery: 0.24 }, { type: 'interceptor', num: 15, air: { x: 4200, y: 5200, z: 300, phase: 'station' }, battery: 0.55 },
    { type: 'relay', num: 7, air: { x: 2500, y: 3000, z: 400, phase: 'station' }, battery: 0.7 }, { type: 'scout', num: 16, air: { x: 7000, y: 2500, z: 300, phase: 'station' }, battery: 0.8 },
  ],
  beats: [], win: { when: [], title: '' }, lose: [],
};

export function dress(g: Game): void {
  const s = g.state, by = (tail: string) => s.drones.find((d) => d.tail === tail)!;
  const a = by('N-12'); a.charge = 1; a.chargeRate = 0.005; const b = by('R-02'); b.charge = 2; b.chargeRate = 0;
  const k = by('K-22'); k.job = { kind: 'repair', progress: 40, need: 100, loadout: null };
  const r = by('S-14'); r.mission = null; s.deck.stack.push(r.id); void findDrone;
  for (const [tail, x, y] of [['N-15', 4200, 5200], ['S-16', 9000, 4000]] as const) by(tail).mission = { kind: 'patrol', x, y, r: 1500 };
  by('R-07').mission = { kind: 'relay', x: 2500, y: 3000 };
  const fire = s.comps.find((c) => c.id === 'CHG')!; fire.fire = 0.55; fire.smoke = 0.8; fire.heat = 0.6; s.comps.find((c) => c.id === 'LIF')!.smoke = 0.35; const p = s.comps.find((c) => c.id === 'PMP')!; p.water = 0.45; p.breach = 0.01;
  s.doors.find((d) => d.id === 'CHG-LIF')!.state = 'shut'; s.doors.find((d) => d.id === 'PMP-MGA')!.state = 'sealed';
  const con = (id: number, domain: 'air' | 'surface', x: number, y: number, vx: number, vy: number, guess: 'unknown' | 'hostile' | 'neutral' | 'friendly', confidence: number, label: string, err: number): void => { s.contacts.push({ id, domain, x, y, z: 0, px: x, py: y, vx, vy, err, guess, confidence, label, playerId: null, seenAt: 0, firstSeen: 0, jammed: false, looks: null, by: null, how: 'radar', told: { seen: true, as: null, lost: false } }); };
  con(901, 'surface', 4800, -2200, -4, 3, 'unknown', 0.35, 'Contact A', 600); con(902, 'air', 9800, 6000, -45, -30, 'hostile', 0.8, 'Fast mover', 250); con(903, 'surface', -5200, 4100, 5, 1, 'neutral', 0.95, 'Marta Lund', 60);
  s.taskings.push({ id: 801, kind: 'identify', title: 'Identify contact A', brief: 'Something slow without a transponder, six kilometres south east.', status: 'active', issuedAt: 0, deadline: 412, area: { x: 4800, y: -2200, r: 1200 }, target: 901, progress: 0.3, need: 1, reward: 8, penalty: 20, data: {} });
  s.taskings.push({ id: 802, kind: 'escort', title: 'Escort Marta Lund', brief: 'Freighter bound south west. Stay within 3 km.', status: 'offered', issuedAt: 0, deadline: 95, area: { x: -5200, y: 4100, r: 3000 }, target: 903, progress: 0, need: 1, reward: 10, penalty: 15, data: {} });
  const rep = (id: number, t: number, level: 'info' | 'good' | 'warn' | 'bad', from: string, text: string): void => { s.reports.push({ id, t, level, from, text, cause: null, because: null, ref: null }); };
  rep(701, 0, 'info', 'Deck', 'N-07 on catapult two.'); rep(702, 1, 'good', 'Air ops', 'S-14 inbound, 24 percent.'); rep(703, 2, 'warn', 'Engineering', 'Charging is two notches short.'); rep(704, 3, 'bad', 'Damage control', 'Fire in the charger room.');
}
