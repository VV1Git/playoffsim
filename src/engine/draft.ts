// NFL draft order ("Tie-Breaking Procedure for Selection Meeting").
//  1. Non-playoff clubs pick 1-18 in reverse standings order (win % ascending).
//  2. Playoff clubs: wild card losers 19-24, divisional losers 25-28, conference losers 29-30,
//     Super Bowl loser 31, winner 32; within each group by win % ascending.
//  3. Ties: lower strength of schedule picks earlier.
//  4. Then divisional / conference / interconference tiebreakers decide the LOWEST-ranked club,
//     which picks first: for 3+ clubs, find the lowest club of each division (division
//     tiebreakers), then of each conference (wild-card tiebreakers), then across conferences
//     (interconference tiebreakers: H2H, common games min 4, SOV, league points rank, net
//     points, coin toss). Repeat until all tied clubs are placed.
import type { GameResult, LeagueSeeding, TeamId } from './types'
import { CONF_IDX, DIV_IDX, N, TEAM_IDS, TEAM_INDEX, buildTables } from './standings'
import { DIVISION, INTERCONFERENCE, WILDCARD, pickBest, rankTied, strengthOfSchedule, type TbContext } from './tiebreakers'

const SOS = new Float64Array(N)

/** Lowest-ranked club among tied clubs `g` per the draft procedure. */
function findLowest(ctx: TbContext, g: number[]): number {
  if (g.length === 1) return g[0]
  const afc = g.filter((t) => CONF_IDX[t] === 0)
  if (afc.length && afc.length < g.length) {
    const a = findLowest(ctx, afc)
    const b = findLowest(ctx, g.filter((t) => CONF_IDX[t] === 1))
    return pickBest(ctx, INTERCONFERENCE, [a, b]) === a ? b : a
  }
  const divs: number[] = []
  for (const t of g) if (!divs.includes(DIV_IDX[t])) divs.push(DIV_IDX[t])
  if (divs.length === 1) {
    const order = rankTied(ctx, DIVISION, g)
    return order[order.length - 1]
  }
  const lows = divs.map((d) => findLowest(ctx, g.filter((t) => DIV_IDX[t] === d)))
  const order = rankTied(ctx, WILDCARD, lows)
  return order[order.length - 1]
}

/** Order a group worst-first: win % asc, SOS asc, then tiebreakers. */
function orderGroup(ctx: TbContext, teams: number[]): number[] {
  const T = ctx.T
  teams.sort((a, b) => T.pct[a] - T.pct[b] || SOS[a] - SOS[b])
  const out: number[] = []
  let i = 0
  while (i < teams.length) {
    let j = i + 1
    while (j < teams.length && T.pct[teams[j]] === T.pct[teams[i]] && SOS[teams[j]] === SOS[teams[i]]) j++
    const rest = teams.slice(i, j)
    while (rest.length > 1) {
      const lo = findLowest(ctx, rest)
      out.push(lo)
      rest.splice(rest.indexOf(lo), 1)
    }
    out.push(rest[0])
    i = j
  }
  return out
}

/**
 * Full draft order, pick 1..32.
 * @param playoffRoundReached for playoff teams: 1 = lost wild card, 2 = lost divisional,
 *   3 = lost conference title, 4 = lost Super Bowl, 5 = won Super Bowl. Non-playoff teams omitted.
 *   Playoff teams (seeds 1-7) missing from this map are treated as round 1.
 */
export function draftOrder(results: GameResult[], seeding: LeagueSeeding, playoffRoundReached: Record<TeamId, number>): TeamId[] {
  const T = buildTables(results)
  const ctx: TbContext = { T, steps: null }
  for (let i = 0; i < N; i++) SOS[i] = strengthOfSchedule(T, i)
  const groups: number[][] = [[], [], [], [], [], []]
  const playoff = new Set<TeamId>()
  for (const c of ['AFC', 'NFC'] as const) for (const s of seeding[c].seeds) playoff.add(s.team)
  for (let i = 0; i < N; i++) {
    const id = TEAM_IDS[i]
    if (!playoff.has(id)) groups[0].push(i)
    else groups[Math.min(5, Math.max(1, playoffRoundReached[id] ?? 1))].push(i)
  }
  const out: TeamId[] = []
  for (const g of groups) for (const i of orderGroup(ctx, g)) out.push(TEAM_IDS[i])
  return out
}

/** Strength of schedule per team (aggregate opponents' win %), for display. */
export function strengthOfScheduleAll(results: GameResult[]): Record<TeamId, number> {
  const T = buildTables(results)
  const out: Record<TeamId, number> = {}
  for (const [id, i] of TEAM_INDEX) out[id] = strengthOfSchedule(T, i)
  return out
}
