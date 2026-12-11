// Turns season data + a scenario into resolved results for the rules engine.
import type { Game, GameResult, Pick, Scenario, SeasonData } from './types'

/** Default generated score margin when a winner is picked without a score. */
export const DEFAULT_MARGIN = 7

/**
 * Effective decided state of a game, or null if it is undecided (to be simulated).
 * Precedence: user pick (winner/tie/score override real result) > real final score.
 * A 'prob' pick leaves the game undecided (it only sets odds), unless the game is final,
 * in which case the real result stands.
 * @param marginFor expected |margin| used for generated scores (default 7).
 */
export function resolveGame(game: Game, pick: Pick | undefined, marginFor?: (g: Game) => number): GameResult | null {
  const base = { gameId: game.id, week: game.week, home: game.home, away: game.away }
  if (pick && pick.kind === 'score') return { ...base, homeScore: pick.home, awayScore: pick.away }
  if (pick && pick.kind === 'tie') return { ...base, homeScore: 20, awayScore: 20, generatedScore: true }
  if (pick && pick.kind === 'winner') {
    const m = Math.max(1, Math.round(marginFor ? Math.abs(marginFor(game)) : DEFAULT_MARGIN))
    const lose = 17
    return pick.team === game.home
      ? { ...base, homeScore: lose + m, awayScore: lose, generatedScore: true }
      : { ...base, homeScore: lose, awayScore: lose + m, generatedScore: true }
  }
  if (game.status === 'final' && game.homeScore != null && game.awayScore != null)
    return { ...base, homeScore: game.homeScore, awayScore: game.awayScore }
  return null
}

export function decidedResults(season: SeasonData, scenario: Scenario, marginFor?: (g: Game) => number): GameResult[] {
  const out: GameResult[] = []
  for (const g of season.games) {
    const r = resolveGame(g, scenario.picks[g.id], marginFor)
    if (r) out.push(r)
  }
  return out
}

export function undecidedGames(season: SeasonData, scenario: Scenario): Game[] {
  return season.games.filter((g) => resolveGame(g, scenario.picks[g.id]) === null)
}

export const emptyScenario = (): Scenario => ({ picks: {}, strength: {}, bracketPicks: {} })
