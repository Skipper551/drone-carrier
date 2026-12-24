import { DECK_DRILL } from '../../bots/rulesOnly.ts';
import type { Game } from '../../game/game.ts';
import { records } from '../../game/record.ts';
import { savedWatch } from '../../game/save.ts';
import { SCENARIOS, type SimState } from '../../sim/index.ts';
import type { ScenarioDef } from '../../sim/data/scenario.ts';
import { mmss } from '../table/ctx.ts';
import { button, h } from './dom.ts';
import './title.css';

/** What goes on behind the title: a real ship at dusk whose standing rules keep the drones flying. Nobody gives an order. */
export const BACKDROP: ScenarioDef = {
  id: 'title', name: 'Title', blurb: '', minutes: 0,
  env: { windFrom: 250, windSpeed: 17, seaState: 1.1, waveFrom: 255, hour: 17.1 }, ship: { heading: 245, speed: 11 },
  power: { propulsion: 5, catapults: 4, charging: 5, sensors: 2, weapons: 0, life: 2 }, capacitor: 1,
  airgroup: [
    { type: 'interceptor', num: 7, spot: 'C2', battery: 1 }, { type: 'scout', num: 3, spot: 'C1', spread: true, battery: 1 }, { type: 'interceptor', num: 4, spot: 'S1', battery: 0.97 }, { type: 'interceptor', num: 9, spot: 'S2', battery: 0.93 },
    { type: 'relay', num: 2, spot: 'A3', battery: 0.9 }, { type: 'lifter', num: 1, spot: 'PAD', battery: 1 }, { type: 'scout', num: 1, spot: 'A5', battery: 0.7 }, { type: 'strike', num: 1, spot: 'A4', battery: 0.9 },
  ],
  rules: DECK_DRILL, beats: [], win: { when: [], title: '' }, lose: [],
};
const ORDER = ['firstWatch', 'badWeather', 'saturation', 'nightWatch', 'endless'], NOTE: Record<string, string> = { firstWatch: 'Start here' };

/** The first thing anybody sees: which watch to take. */
export class Title {
  readonly el = h('div', 'dc-title'); private list = h('div', 'watches'); private on = h('div', 'goOn');
  constructor(private game: Game, root: HTMLElement, private play: (def: ScenarioDef, seed: number, state?: SimState) => void) {
    const sound = button('', 'quiet', () => { const s = game.settings; s.muted = !s.muted; label(); }), label = (): void => { sound.textContent = game.settings.muted ? 'Sound is off' : 'Sound is on'; sound.setAttribute('aria-pressed', String(!game.settings.muted)); }; label();
    const code = h('a', '', 'Source code'); code.setAttribute('href', 'https://github.com/skipper551/drone-carrier'); code.setAttribute('target', '_blank'); code.setAttribute('rel', 'noopener');
    this.el.append(h('header', '', h('h1', '', 'Drone Carrier'), h('p', '', 'One ship, sixty people and a deck full of drones. You decide who flies, who lands and which way she points.'), this.on), this.list,
      h('footer', '', button('Quiet deck to practise on', 'quiet', () => this.go('sandbox')), sound, code)); root.append(this.el); this.el.hidden = true;
    this.el.setAttribute('role', 'dialog'); this.el.setAttribute('aria-label', 'Choose a watch');
  }
  get open(): boolean { return !this.el.hidden; }
  private go(id: string): void { const d = SCENARIOS[id]; if (d) this.play(d, 1 + Math.floor(Math.random() * 99999)); }
  show(on: boolean): void {
    this.el.hidden = !on; if (!on) return; const done = records(), old = savedWatch(); this.on.replaceChildren();
    if (old) { const d = SCENARIOS[old.scenario]!; this.on.append(button(`Go on with ${d.name}, ${mmss(old.state.time)} into the watch`, 'go', () => this.play(d, old.state.seed, old.state))); }
    this.list.replaceChildren(...ORDER.map((id) => SCENARIOS[id]).filter((d): d is ScenarioDef => !!d).map((d) => {
      const r = done[d.id], b = button('', '', () => this.go(d.id)), note = r ? (d.endless ? `Best ${r.best}, ${mmss(r.t)}` : r.won ? `Won, best ${r.best}` : 'Not won yet') : NOTE[d.id] ?? '';
      b.append(h('span', 'top', h('b', '', d.name), h('i', '', d.endless ? 'No end' : `${d.minutes} min`)), h('span', 'blurb', d.blurb)); if (note) b.append(h('span', r?.won ? 'note won' : 'note', note)); return b;
    }));
    ((this.on.firstElementChild ?? this.list.firstElementChild) as HTMLElement | null)?.focus({ preventScroll: true });
  }
}
