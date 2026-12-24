# Drone Carrier

You are on the bridge of a carrier with a deck full of drones. You command from a table with a live plan of your own ship, and look up through the glass to see it happen. Turn into the wind to launch, bring the last one home before its battery runs out, and find room for it when the deck is full.

**Play it in the browser:** https://skipper551.github.io/drone-carrier/

It is being built in the open and grows step by step. [PROGRESS.md](PROGRESS.md) says what works today and what does not.

## Controls

Everything can be done with the mouse or a finger: click to choose, drag to move. Drag a drone to a parking spot, a lift or a catapult. Drag the marker on the wind dial to steer and set speed.

| Key | What it does |
|---|---|
| Hold or tap `E` | Look up from the table and back down |
| `V` | Step to the window |
| `Esc` | Back to the table, or close what is open |
| `Space` | Pause. You can still give orders |
| `,` `.` | Slower, faster (1x, 2x, 4x) |
| `1` `2` `3` `4` | Deck, hangar, compartments, sea |
| `W` `A` `S` `D` | Speed and heading in small steps |
| `L` `C` `R` | Launch, clear to land, recall the chosen drone |
| `F` | Go to the most urgent problem |
| `Ctrl` + `Z` | Take back an order given while paused |

## Run it yourself

Needs Node 22 or newer.

```bash
npm ci
npm run dev
```

`npm run check` runs the types, the tests and the production build. `npm run build` writes a static site to `dist/` that works from any web server.

The simulation in `src/sim` runs without a screen, always gives the same result for the same seed, and never knows anything about the drawing code. `scripts/` has tools that play it from the command line.

## Known problems

- Sound has been measured but not yet judged by many ears.
- On a phone, hold it sideways. Portrait is not supported.
- See the "Broken or missing" list in [PROGRESS.md](PROGRESS.md) for the rest.

## A better name?

"Drone Carrier" is a working title. Three candidates:

1. **Wind Over Deck**: the number everything in the game depends on.
2. **Three Wire**: the perfect landing, and what deck crews call it.
3. **Ready Deck**: the thing you are always trying to have, and never quite do.

## Vibe coded, on purpose

> When it comes to apps that are genuinely useful, free, and open source, that don't handle sensitive data, and that their creators actually use to make their own lives easier rather than to make money, vibe coding is an incredible tool.

This one is a game, so "useful" means fun on a rainy evening. It is free, collects nothing, stores only your settings in your own browser, and asks for no account. It started as one person's written brief, [BRIEF.md](BRIEF.md), and was built with a lot of help from AI tools. Every choice made on the way is in [DECISIONS.md](DECISIONS.md).

## Taking part

See [CONTRIBUTING.md](CONTRIBUTING.md). Fonts and other borrowed work are listed in [CREDITS.md](CREDITS.md). The code is under the [MIT licence](LICENSE).
