# Guide for builders

Read first: `BRIEF.md`, `DECISIONS.md`, `PLAN.md`, `src/sim/types.ts`, `src/view/contracts.ts`, then the parts of `docs/` that concern your track.

## Working rules

- You work in your own git worktree. Touch only the files your track owns. If you need something in a file you do not own (`types.ts`, `step.ts`, `orders.ts`, `create.ts`, `game.ts`, `contracts.ts`, `core/*`), a small additive change is fine: keep it to a few lines so rebases stay easy, and mention it in your final report. Never rename or reshape shared things.
- `node_modules` is found in the parent folder. Do not install packages without a strong reason, and never another browser.
- Commit often. Land early and often with `bash scripts/land.sh` (needs a clean tree; it rebases, checks, pushes to `main`, and waits for its turn). `main` must always build, run and be playable. Do not leave long-lived unlanded work.
- End every commit message with these two lines:
  ```
  Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_018Fkw9n1D6KjJCP613xG6FT
  ```
  No model names anywhere else in the repository.
- Do not edit PLAN, DECISIONS or PROGRESS. Put design decisions worth recording in your final report, the lead writes them down.
- Never weaken, skip or delete a test to make it pass. If a test is wrong, say why in the commit message and replace it with a stricter or corrected one.
- The machine has 4 cores shared by several agents. Keep any one command under about a minute, run independent checks side by side, do not run heavy bot tournaments while others work unless that is your track. Stop only processes you started.
- Do not ask questions. Decide, note it, go on.

## Code rules

- TypeScript, strict. `src/sim` is pure: no three.js, DOM, clocks, `Math.random`, `Math.sin`, `**`. Use `src/sim/core`. `tests/purity.test.ts` enforces it.
- State is plain JSON: no Maps, classes, functions, `undefined`, NaN or Infinity. Cap arrays that grow.
- Tuning numbers go in `src/sim/data/<system>.ts`, not in the code.
- Refused orders change nothing. Every refusal has a `Reason` with a code, a plain sentence with numbers and units a player understands (knots, percent, seconds), refs to the culprits, and a `fix` order if one exists.
- Everything automatic records who caused it (`OrderSource`).
- Report text is short radio style, plain words, no em dashes, no jargon without need. Example: "S-03 aboard, three wire." British spelling.
- Comment the why, not the what. Prefer small functions with clear names.

## Seeing your work

Passing tests does not mean it is good. For anything visible, build and look at it:

```bash
npx vite build && node scripts/play.mjs open "?scenario=sandbox" --name yourname -- wait 2 -- shot /absolute/path/a.png
```

`scripts/play.mjs` keeps a browser open between commands (usage at the top of the file). Close it (`play.mjs close --name yourname`) as soon as you stop looking: each open browser draws in software and takes most of a processor core, which turns everybody's tests into timeouts. Always pass `--name` with your own name, take screenshots into your scratch folder, open them with the Read tool, and look at them critically. Close the browser when done. Software rendering is slow here: never judge frame rate, track `window.__dc.stats()` (draw calls, triangles, step time).

URL parameters: `scenario`, `seed`, `speed`, `paused=1`, `view=table|bridge|window`, `layer`, `quality=low`, `skip=SECONDS` (jump ahead). In the page, `__dc.game` is the Game, `__dc.order({...})` gives an order, `__dc.skip(seconds)` advances time.

## Ship positions

Never write a ship coordinate as a number outside `src/sim/data/layout.ts`. Use `DECK`, `STRIP`, `CATS`, `LIFTS`, `ISLAND`, `HANGAR`, `spotDef(id)`, and `AIR.wires` for the wires. Copies drift apart: when the ship grew from 168 to 220 m, five copies of the wire positions disagreed with the simulation.
