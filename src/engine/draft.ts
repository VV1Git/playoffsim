// STUB — owned by the rules builder (keep the signature).
import type { GameResult, LeagueSeeding, TeamId } from './types'
import { ALL_TEAMS } from './divisions'

/**
 * Full draft order, pick 1..32.
 * @param playoffRoundReached for playoff teams: 1 = lost wild card, 2 = lost divisional,
 *   3 = lost conference title, 4 = lost Super Bowl, 5 = won Super Bowl. Non-playoff teams omitted.
 */
export function draftOrder(results: GameResult[], seeding: LeagueSeeding, playoffRoundReached: Record<TeamId, number>): TeamId[] {
  const r = seeding.records
  return [...ALL_TEAMS].sort((a, b) => (playoffRoundReached[a] ?? 0) - (playoffRoundReached[b] ?? 0) || r[a].pct - r[b].pct || a.localeCompare(b))
}
