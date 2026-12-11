// FiveThirtyEight-style NFL Elo ratings, plus probability <-> spread conversions.
import type { Game, Scenario, SeasonData, TeamId } from './types'
import { ALL_TEAMS } from './divisions'
import { resolveGame } from './resolve'

export const ELO_MEAN = 1505
/** Home-field advantage in Elo points (~1.9 points of spread). 0 on neutral sites. */
export const HOME_FIELD_ELO = 48
export const ELO_K = 20
/** Elo points per point of spread. */
export const ELO_PER_POINT = 25
/** Fraction of the distance to the mean removed between seasons. */
export const SEASON_REGRESSION = 1 / 3

const clampProb = (p: number) => Math.min(1 - 1e-9, Math.max(1e-9, p))

/** P(team A wins) for an Elo difference A - B (home field already included). */
export function eloDiffToProb(diff: number): number {
  return 1 / (1 + Math.pow(10, -diff / 400))
}

/** Inverse of eloDiffToProb. */
export function probToEloDiff(p: number): number {
  const q = clampProb(p)
  return -400 * Math.log10(1 / q - 1)
}

/** P(home wins) given both ratings. Neutral site removes home field. */
export function winProb(homeElo: number, awayElo: number, neutral = false): number {
  return eloDiffToProb(homeElo - awayElo + (neutral ? 0 : HOME_FIELD_ELO))
}

/** Expected home margin in points (positive = home favored) for a home win probability. */
export function probToSpread(p: number): number {
  return probToEloDiff(p) / ELO_PER_POINT
}

/** P(home wins) for an expected home margin in points (positive = home favored). */
export function spreadToProb(homeSpread: number): number {
  return eloDiffToProb(homeSpread * ELO_PER_POINT)
}

/** Margin-of-victory multiplier. `winnerEloDiff` = winner's Elo minus loser's (incl. home field). */
export function movMultiplier(margin: number, winnerEloDiff: number): number {
  if (margin === 0) return 1
  return Math.log(Math.abs(margin) + 1) * (2.2 / (winnerEloDiff * 0.001 + 2.2))
}

/** Updates `ratings` in place with one game result. Returns the home team's rating change. */
export function updateElo(
  ratings: Record<TeamId, number>,
  home: TeamId,
  away: TeamId,
  homeScore: number,
  awayScore: number,
  neutral = false,
): number {
  const rh = ratings[home] ?? ELO_MEAN
  const ra = ratings[away] ?? ELO_MEAN
  const diff = rh - ra + (neutral ? 0 : HOME_FIELD_ELO)
  const pHome = eloDiffToProb(diff)
  const margin = homeScore - awayScore
  const result = margin > 0 ? 1 : margin < 0 ? 0 : 0.5
  const winnerDiff = margin > 0 ? diff : margin < 0 ? -diff : 0
  const shift = ELO_K * movMultiplier(margin, winnerDiff) * (result - pHome)
  ratings[home] = rh + shift
  ratings[away] = ra - shift
  return shift
}

const byDate = (a: Game, b: Game) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/**
 * Ratings before scenario strength adjustments: every team starts at 1505 the year before,
 * plays through the prior season, is regressed 1/3 to the mean, then plays through this
 * season's final games (with scenario overrides of final games applied).
 * Picks on unplayed games do not move ratings.
 */
export function baseRatings(season: SeasonData, scenario?: Scenario): Record<TeamId, number> {
  const r: Record<TeamId, number> = {}
  for (const t of ALL_TEAMS) r[t] = ELO_MEAN
  for (const t of season.teams ?? []) r[t.id] = ELO_MEAN

  const prior = (season.priorSeasonGames ?? []).filter((g) => g.homeScore != null && g.awayScore != null).sort(byDate)
  for (const g of prior) updateElo(r, g.home, g.away, g.homeScore!, g.awayScore!, g.neutral)

  for (const t of Object.keys(r)) r[t] = r[t] + (ELO_MEAN - r[t]) * SEASON_REGRESSION

  const current = season.games.filter((g) => g.status === 'final').sort(byDate)
  for (const g of current) {
    const res = resolveGame(g, scenario?.picks[g.id])
    if (res) updateElo(r, g.home, g.away, res.homeScore, res.awayScore, g.neutral)
  }
  return r
}

/** Ratings used for predictions: baseRatings plus the scenario's team-strength deltas. */
export function ratings(season: SeasonData, scenario?: Scenario): Record<TeamId, number> {
  const r = baseRatings(season, scenario)
  if (scenario) for (const [t, d] of Object.entries(scenario.strength ?? {})) if (Number.isFinite(d)) r[t] = (r[t] ?? ELO_MEAN) + d
  return r
}

/** P(home wins) for a scheduled game from Elo ratings. */
export function eloGameProb(game: Game, r: Record<TeamId, number>): number {
  return winProb(r[game.home] ?? ELO_MEAN, r[game.away] ?? ELO_MEAN, game.neutral)
}

/**
 * Expected |margin| for a game, used for generated scores of picked-winner games.
 * Shared by the simulator and the worker's standings so both produce identical points.
 */
export function eloMarginFor(r: Record<TeamId, number>): (g: Game) => number {
  return (g) => Math.max(1, Math.round(Math.abs(probToSpread(eloGameProb(g, r)))))
}
