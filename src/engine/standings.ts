// STUB — owned by the rules builder, who replaces the implementation (keep the signature).
import type { GameResult, TeamId, TeamRecord } from './types'
import { ALL_TEAMS, CONFERENCE_OF, DIVISION_OF } from './divisions'

export function computeRecords(results: GameResult[], teams: TeamId[] = ALL_TEAMS): Record<TeamId, TeamRecord> {
  const rec: Record<TeamId, TeamRecord> = {}
  for (const t of teams) rec[t] = { team: t, w: 0, l: 0, t: 0, pct: 0, pf: 0, pa: 0, divW: 0, divL: 0, divT: 0, confW: 0, confL: 0, confT: 0, homeW: 0, homeL: 0, homeT: 0, awayW: 0, awayL: 0, awayT: 0, streak: '' }
  for (const g of results) {
    const h = rec[g.home], a = rec[g.away]
    if (!h || !a) continue
    h.pf += g.homeScore; h.pa += g.awayScore; a.pf += g.awayScore; a.pa += g.homeScore
    const div = DIVISION_OF[g.home] === DIVISION_OF[g.away]
    const conf = CONFERENCE_OF[g.home] === CONFERENCE_OF[g.away]
    const res = g.homeScore > g.awayScore ? 1 : g.homeScore < g.awayScore ? -1 : 0
    for (const [r, s] of [[h, res], [a, -res]] as const) {
      if (s > 0) { r.w++; if (div) r.divW++; if (conf) r.confW++ }
      else if (s < 0) { r.l++; if (div) r.divL++; if (conf) r.confL++ }
      else { r.t++; if (div) r.divT++; if (conf) r.confT++ }
    }
  }
  for (const r of Object.values(rec)) { const gp = r.w + r.l + r.t; r.pct = gp ? (r.w + r.t / 2) / gp : 0 }
  return rec
}
