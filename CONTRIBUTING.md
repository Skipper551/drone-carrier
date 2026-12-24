# Taking part

Bug reports, ideas and pull requests are welcome. Playing it and saying what annoyed you is the most useful thing of all.

## Reporting a problem

Say what you did, what you expected and what happened. Add the address from the browser bar, because it holds the scenario and the seed, and the clock time at the top left. With those the same moment can be replayed exactly.

## Changing the code

1. Read [BRIEF.md](BRIEF.md) for what the game wants to be, and [docs/agent-guide.md](docs/agent-guide.md) for the house rules. They apply to people as well.
2. `npm ci`, then `npm run dev`.
3. Before you open a pull request, run `npm run check`. It must pass.

A few rules matter more than the rest:

- `src/sim` stays free of drawing code, clocks and `Math.random`. The same seed must always give the same game.
- Odds shown to the player are the odds the simulation rolls. No hidden dice.
- A refused order says why, with numbers, and offers a way out if there is one.
- Tuning numbers live in `src/sim/data`, ship positions only in `src/sim/data/layout.ts`.
- A test is never weakened to make it pass.
- No tracking, no accounts, no ads.

Contributions are accepted under the MIT licence. Only add pictures, sounds or fonts with a licence that allows it, and list them in [CREDITS.md](CREDITS.md).
