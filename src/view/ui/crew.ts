import type { Ref, SimState, Team } from '../../sim/index.ts';
import { q } from '../../sim/index.ts';
import { crewSlow } from '../table/damage.ts';
import { ruleShort } from '../table/rulewords.ts';
import { code } from '../table/draw/comps.ts';
import type { Interact } from '../table/interact.ts';
import { attr, button, h, Rows, show, style, text, toggle } from './dom.ts';
import { teamDoing, teamShape } from './describe.ts';

const AT_WORK = ['firefight', 'patch', 'fix', 'treat', 'clear', 'abandon'];
/** Worth a line of its own: shut in, hurt, on damage, sent by the player, or worn out. */
function news(t: Team): number { const hurt = t.members.some((m) => m.state !== 'fit'); return t.trapped ? 5 : AT_WORK.includes(t.task.kind) ? 4 : hurt ? 3 : t.taskSource.by === 'player' ? 2 : t.fatigue > 0.7 ? 1 : 0; }

/** All twelve teams as pieces to pick up, and below them whoever is not simply at their post. */
export function crewPanel(act: Interact, grip: (el: HTMLElement, ref: () => Ref) => void): { el: HTMLElement; update: (s: SimState) => void } {
  const el = h('div'), toks = h('div', 'toks'), list = h('div'), calm = h('p', 'dim'), slow = h('p', 'warn'), auto = button('', 'quiet', () => { act.order({ type: 'crewAuto', on: !act.s.crewAuto }); }, 'Free teams go to fires, leaks and the hurt by themselves. Your own orders always come first'); el.style.cssText = 'display:flex;flex-direction:column;gap:4px'; list.style.cssText = 'display:flex;flex-direction:column;gap:2px'; slow.style.margin = calm.style.margin = '0'; slow.style.fontSize = calm.style.fontSize = '12px'; auto.style.cssText = 'font-size:11px;align-self:flex-start;padding:1px 7px'; el.append(toks, slow, list, calm, auto);
  const piece = new Rows<Team, { el: HTMLElement; bar: HTMLElement; name: Text }>(toks, (t) => String(t.id), (t) => { const name = document.createTextNode(code(t)), bar = h('i'), e = h('div', 'tok'); e.append(name, bar); grip(e, () => ({ kind: 'team', id: t.id })); return { el: e, bar, name }; },
    (r, t) => { const fit = t.members.filter((m) => m.state === 'fit').length; toggle(r.el, 'busy', AT_WORK.includes(t.task.kind)); toggle(r.el, 'trap', t.trapped); toggle(r.el, 'hurt', fit < t.members.length); toggle(r.el, 'down', !fit); toggle(r.el, 'tired', t.fatigue > 0.7); toggle(r.el, 'sel', act.selected({ kind: 'team', id: t.id })); style(r.bar, 'width', `${Math.round((1 - t.fatigue) * 100)}%`); attr(r.el, 'title', `${t.callsign}: ${teamDoing(act.s, t)}. ${teamShape(act.s, t)}. Drag onto a room`); });
  const rows = new Rows<Team, { el: HTMLElement; name: HTMLElement; does: HTMLElement; why: HTMLElement }>(list, (t) => String(t.id), (t) => { const name = h('b'), does = h('span'), why = h('small'), e = h('div', 'crow', name, ' ', does, why); grip(e, () => ({ kind: 'team', id: t.id })); return { el: e, name, does, why }; },
    (r, t) => { const s = act.s; text(r.name, t.callsign); text(r.does, teamDoing(s, t)); const shape = teamShape(s, t), full = t.members.every((m) => m.state === 'fit') && t.fatigue <= 0.4; text(r.why, [ruleShort(s, t.taskSource) || q.teamNow(s, t).why, full ? '' : shape].filter(Boolean).join('. ')); toggle(r.el, 'trap', t.trapped); toggle(r.el, 'hurt', !t.members.every((m) => m.state === 'fit')); toggle(r.el, 'sel', act.selected({ kind: 'team', id: t.id })); });
  return { el, update: (s) => { piece.set(s.teams); const n = s.teams.filter((t) => news(t) > 0).sort((a, b) => news(b) - news(a) || a.id - b.id); rows.set(n); show(calm, !n.length); text(calm, 'All hands at their stations. Drag a team onto a room to send it.'); const bad = crewSlow(s); show(slow, !!bad.length); text(slow, bad.join(', ')); text(auto, s.crewAuto ? 'Crew acts by itself: on' : 'Crew acts by itself: off'); attr(auto, 'aria-pressed', String(s.crewAuto)); } };
}
