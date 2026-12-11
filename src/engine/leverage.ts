// "What does my team need": conditional probabilities from the same simulation batch.
import type { LeverageRow, SimOutput, TeamId } from './types'

/** What a rooting guide is for. */
export type LeverageTarget = 'playoffs' | 'division' | 'bye'

/**
 * Extra leverage tables the simulator returns next to the contract's `leverage` (playoffs):
 * the same rows for winning the division and for the #1 seed.
 */
export interface ExtraLeverage {
  leverageDivision?: Record<TeamId, LeverageRow[]>
  leverageBye?: Record<TeamId, LeverageRow[]>
}

/** Leverage rows for a team and target from a sim output (empty if not available). */
export function leverageFor(sim: SimOutput | null | undefined, team: TeamId, target: LeverageTarget): LeverageRow[] | undefined {
  if (!sim) return undefined
  const x = sim as SimOutput & ExtraLeverage
  const table = target === 'playoffs' ? x.leverage : target === 'division' ? x.leverageDivision : x.leverageBye
  return table?.[team]
}

export interface LeverageGame {
  id: string
  home: TeamId
  away: TeamId
}

/** Outcome codes written per undecided game each iteration. */
export const OUTCOME_HOME = 1
export const OUTCOME_AWAY = -1
export const OUTCOME_TIE = 0

/**
 * Counts, per (team, undecided game), how often the team hit the target (e.g. made the
 * playoffs) when the home side won vs when the away side won.
 * Usage per iteration: write `outcomes[j]`, call `hit(teamIndex)` for each team that hit,
 * then `endIteration()`.
 */
export class LeverageAccumulator {
  readonly outcomes: Int8Array
  private readonly nGames: number
  private readonly homeWins: Float64Array
  private readonly awayWins: Float64Array
  private readonly hitHome: Uint32Array
  private readonly hitAway: Uint32Array

  /** `outcomes` may be shared with another accumulator over the same games. */
  constructor(readonly teams: TeamId[], readonly games: LeverageGame[], outcomes?: Int8Array) {
    this.nGames = games.length
    this.outcomes = outcomes ?? new Int8Array(this.nGames)
    this.homeWins = new Float64Array(this.nGames)
    this.awayWins = new Float64Array(this.nGames)
    this.hitHome = new Uint32Array(teams.length * this.nGames)
    this.hitAway = new Uint32Array(teams.length * this.nGames)
  }

  hit(teamIndex: number): void {
    const G = this.nGames, o = this.outcomes, base = teamIndex * G
    const hh = this.hitHome, ha = this.hitAway
    for (let j = 0; j < G; j++) {
      const v = o[j]
      if (v === OUTCOME_HOME) hh[base + j]++
      else if (v === OUTCOME_AWAY) ha[base + j]++
    }
  }

  endIteration(): void {
    const o = this.outcomes
    for (let j = 0; j < this.nGames; j++) {
      if (o[j] === OUTCOME_HOME) this.homeWins[j]++
      else if (o[j] === OUTCOME_AWAY) this.awayWins[j]++
    }
  }

  /** Top `limit` games by |swing| for each team. Games with no home or no away sample are skipped. */
  result(limit = 12): Record<TeamId, LeverageRow[]> {
    const out: Record<TeamId, LeverageRow[]> = {}
    const G = this.nGames
    this.teams.forEach((team, t) => {
      const rows: LeverageRow[] = []
      for (let j = 0; j < G; j++) {
        const nh = this.homeWins[j], na = this.awayWins[j]
        if (nh === 0 || na === 0) continue
        const pIfHome = this.hitHome[t * G + j] / nh
        const pIfAway = this.hitAway[t * G + j] / na
        const swing = pIfHome - pIfAway
        if (swing === 0) continue
        const g = this.games[j]
        rows.push({ gameId: g.id, swing, rootFor: swing > 0 ? g.home : g.away, pIfHome, pIfAway })
      }
      rows.sort((a, b) => Math.abs(b.swing) - Math.abs(a.swing))
      out[team] = rows.slice(0, limit)
    })
    return out
  }
}
