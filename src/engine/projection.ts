// Projected ("predicted") playoff picture from simulation frequencies (plan §4).
import type { Conference, DivisionName, LeagueSeeding, ProjectedSeed, TeamId } from './types'
import { DIVISIONS } from './divisions'

export interface ProjectionStats {
  /** P(team wins its division) */
  pDivision: Record<TeamId, number>
  /** P(team is a wild card) = P(playoffs) - P(division) */
  pWildCard: Record<TeamId, number>
  /** P(team holds seed k+1), k = 0..6 */
  pSeed: Record<TeamId, number[]>
  /** tie-break helper */
  pPlayoffs: Record<TeamId, number>
}

function permutations<T>(xs: T[]): T[][] {
  if (xs.length <= 1) return [xs.slice()]
  const out: T[][] = []
  xs.forEach((x, i) => {
    for (const p of permutations([...xs.slice(0, i), ...xs.slice(i + 1)])) out.push([x, ...p])
  })
  return out
}

/** Assigns `teams` to `seeds` maximizing the summed P(team holds seed). Ties keep input order. */
function bestAssignment(teams: TeamId[], seeds: number[], pSeed: Record<TeamId, number[]>): TeamId[] {
  let best = teams
  let bestScore = -Infinity
  for (const perm of permutations(teams)) {
    let score = 0
    perm.forEach((t, i) => (score += pSeed[t]?.[seeds[i] - 1] ?? 0))
    if (score > bestScore + 1e-12) {
      bestScore = score
      best = perm
    }
  }
  return best
}

export function projectConference(conf: Conference, st: ProjectionStats): ProjectedSeed[] {
  const pd = (t: TeamId) => st.pDivision[t] ?? 0
  const pp = (t: TeamId) => st.pPlayoffs[t] ?? 0
  const divs = (Object.keys(DIVISIONS) as DivisionName[]).filter((d) => d.startsWith(conf))
  const winners = divs.map((d) => [...DIVISIONS[d]].sort((a, b) => pd(b) - pd(a) || pp(b) - pp(a) || a.localeCompare(b))[0])
  const rest = divs.flatMap((d) => DIVISIONS[d]).filter((t) => !winners.includes(t))
  const wildCards = rest
    .sort((a, b) => (st.pWildCard[b] ?? 0) - (st.pWildCard[a] ?? 0) || pp(b) - pp(a) || a.localeCompare(b))
    .slice(0, 3)
  // Pre-sort so equal-score permutations favour the more likely playoff team.
  winners.sort((a, b) => pp(b) - pp(a) || a.localeCompare(b))
  const top = bestAssignment(winners, [1, 2, 3, 4], st.pSeed)
  const wc = bestAssignment(wildCards, [5, 6, 7], st.pSeed)
  return [...top, ...wc].map((team, i) => ({ seed: i + 1, team, prob: st.pSeed[team]?.[i] ?? 0 }))
}

export function projectPicture(st: ProjectionStats): { AFC: ProjectedSeed[]; NFC: ProjectedSeed[] } {
  return { AFC: projectConference('AFC', st), NFC: projectConference('NFC', st) }
}

/** Projection for a fully decided season: the exact seeds, each with probability 1. */
export function projectFromSeeding(seeding: LeagueSeeding): { AFC: ProjectedSeed[]; NFC: ProjectedSeed[] } {
  const conv = (c: Conference) => seeding[c].seeds.map((s) => ({ seed: s.seed, team: s.team, prob: 1 }))
  return { AFC: conv('AFC'), NFC: conv('NFC') }
}
