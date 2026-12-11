# NFL Playoff Simulator

Pick the rest of the NFL regular season and see the playoff picture update live.

- Pick a winner, a tie, an exact score or your own odds for any game. Games you leave blank are simulated.
- Runs 20,000 simulated seasons in a Web Worker. You get each team's chance of making the playoffs, winning the division, getting each seed and winning each playoff round.
- Applies the full official NFL tiebreaker procedure and shows the reason for each seed.
- Clinch and elimination tags (`z` `y` `x` `e`) are exact when they can be proven. A `~` means the tag comes from the simulations.
- Also includes a clickable bracket, the projected draft order, "what my team needs" rooting help, team-strength sliders and a Polymarket comparison.
- Share a scenario as a link, save named scenarios in the browser, or export the picture as an image.

Live site: <https://vv1git.github.io/playoffsim/>

## Data sources

| Source | Used for | When |
|---|---|---|
| ESPN scoreboard API | Teams, schedule, results, spreads | Build time, and again in the browser on load (polls every 60 s while a game is live) |
| ESPN game summary | In-game win probability for live games | Browser |
| Kalshi (`KXNFLGAME`) | Per-game win probabilities | Build time only, because Kalshi blocks browser requests |
| Polymarket | Make-playoffs and division-winner prices, for comparison | Build time |
| ESPN 2025 results | Elo ratings carried over from last season | Build time |

Each game's win probability comes from the first source that has one: your own odds, then ESPN live win %, then Kalshi, then an Elo model.

`scripts/fetch-data.ts` writes the snapshot to `public/data/season.json` and `public/data/odds.json`. If ESPN fails, the script exits with an error and keeps the old files. If Kalshi or Polymarket fail, it still writes the files, without their odds.

## Scripts

```sh
npm install
npm run fetch-data   # refresh public/data from ESPN, Kalshi and Polymarket
npm run dev          # dev server at http://localhost:5173/playoffsim/
npm test             # Vitest: tiebreakers (2022-2025 seasons replayed), clinch solver, sims, sharing, data
npm run typecheck    # tsc -b --noEmit
npm run build        # type-check and build into dist/ (base path /playoffsim/)
npm run preview      # serve the built site at http://localhost:4173/playoffsim/
```

## Layout

- `src/engine/`: pure TypeScript with no React. Covers standings, tiebreakers, seeding, Elo, odds, the Monte Carlo sim, the clinch solver, the bracket and the draft order.
- `src/worker/`: the Comlink Web Workers. One runs simulations; the other computes standings and clinch tags.
- `src/data/`: loads the snapshot and refreshes ESPN scores live.
- `src/share/`: share links (`#s=...`), saved scenarios and PNG export.
- `src/state/store.ts`: the Zustand store.
- `src/ui/`: the React components.
- `tests/`: the Vitest suites. Real-season fixtures are in `tests/fixtures`.

## Deploy

`.github/workflows/deploy.yml` runs on every push to `main`, every 2 hours, and on manual dispatch. The steps:

1. `npm ci`
2. `npm run fetch-data`. If this fails, the job keeps going with the committed snapshot.
3. `npm test`
4. `npm run build`
5. Publish `dist/` to GitHub Pages.

In the repo settings, set Pages to use "GitHub Actions" as its source.
