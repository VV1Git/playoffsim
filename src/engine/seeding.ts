// Division standings and playoff seeding (seeds 1-7 per conference) with the official NFL
// tie-breaking procedures. See tiebreakers.ts for the step lists.
import type { Conference, ConferenceSeeding, DivisionName, GameResult, LeagueSeeding, TeamId, TeamRecord, TiebreakStep } from './types'
import { DIVISIONS } from './divisions'
import { CONF_TEAMS, DIV_IDX, DIV_TEAMS, N, TEAM_IDS, buildTables, recordFromTables, type Tables } from './standings'
import { DIVISION, WILDCARD, pickBest, sortByPct, type Procedure, type TbContext } from './tiebreakers'

export interface SeedOptions {
  /** build human-readable TiebreakStep reasons (slower). Sims pass false. Default true. */
  explain?: boolean
}

const DIV_NAMES = Object.keys(DIVISIONS) as DivisionName[]
const CONFS: Conference[] = ['AFC', 'NFC']
/** position of each team within its division order (0 = division winner) */
const DIV_POS = new Int8Array(N)

/**
 * Order `teams` by win percentage, breaking each tied run with `proc` (pick the best club, then
 * restart for the rest). When `pickSteps` is given, pushes the explanation steps for each position.
 */
function orderByRecord(ctx: TbContext, proc: Procedure, teams: number[], pickSteps: TiebreakStep[][] | null): number[] {
  const T = ctx.T
  sortByPct(T, teams)
  const out: number[] = []
  let i = 0
  while (i < teams.length) {
    let j = i + 1
    while (j < teams.length && T.pct[teams[j]] === T.pct[teams[i]]) j++
    if (j - i === 1) {
      out.push(teams[i])
      if (pickSteps) pickSteps.push([])
    } else {
      const rest = teams.slice(i, j)
      while (rest.length) {
        const s0 = ctx.steps ? ctx.steps.length : 0
        const b = rest.length === 1 ? rest[0] : pickBest(ctx, proc, rest)
        out.push(b)
        rest.splice(rest.indexOf(b), 1)
        if (pickSteps) pickSteps.push(ctx.steps!.slice(s0))
      }
    }
    i = j
  }
  return out
}

/**
 * Wild-card order of non-division-winners: take the best-record group, reduce it to the
 * highest-ranked club of each division (original division order), break the tie with the
 * wild-card procedure, select one club, repeat for the rest.
 */
function orderWildCards(ctx: TbContext, teams: number[], pickSteps: TiebreakStep[][] | null): number[] {
  const T = ctx.T
  const rest = sortByPct(T, teams)
  const out: number[] = []
  while (rest.length) {
    let j = 1
    while (j < rest.length && T.pct[rest[j]] === T.pct[rest[0]]) j++
    let b: number
    const s0 = ctx.steps ? ctx.steps.length : 0
    if (j === 1) b = rest[0]
    else {
      const reduced: number[] = []
      for (let k = 0; k < j; k++) {
        const t = rest[k]
        let top = true
        for (let m = 0; m < j; m++) {
          const u = rest[m]
          if (u !== t && DIV_IDX[u] === DIV_IDX[t] && DIV_POS[u] < DIV_POS[t]) { top = false; break }
        }
        if (top) reduced.push(t)
      }
      // record the division reduction for the club that ends up chosen, before its wild-card steps
      const marker = ctx.steps ? ctx.steps.length : 0
      b = reduced.length === 1 ? reduced[0] : pickBest(ctx, WILDCARD, reduced)
      if (ctx.steps) {
        const mates: number[] = []
        for (let k = 0; k < j; k++) if (rest[k] !== b && DIV_IDX[rest[k]] === DIV_IDX[b]) mates.push(rest[k])
        if (mates.length) {
          const ids = mates.sort((x, y) => DIV_POS[x] - DIV_POS[y]).map((x) => TEAM_IDS[x])
          ctx.steps.splice(marker, 0, {
            rule: 'Division tiebreaker',
            teams: [TEAM_IDS[b], ...ids],
            winner: TEAM_IDS[b],
            detail: `${TEAM_IDS[b]} ranks ahead of ${ids.join(', ')} in division`,
          })
        }
      }
    }
    out.push(b)
    rest.splice(rest.indexOf(b), 1)
    if (pickSteps) pickSteps.push(ctx.steps!.slice(s0))
  }
  return out
}

/** Fast internal seeding on prepared tables. Returns per-conference order (16 team indices: seeds 1..7 then others). */
export function seedTables(T: Tables, explain: boolean): {
  divOrder: number[][]
  divSteps: TiebreakStep[][]
  titleSteps: TiebreakStep[][]
  confOrder: number[][]
  confSteps: (TiebreakStep[][] | null)[]
} {
  const ctx: TbContext = { T, steps: explain ? [] : null }
  const divOrder: number[][] = []
  const divSteps: TiebreakStep[][] = []
  const titleSteps: TiebreakStep[][] = []
  for (let d = 0; d < DIV_TEAMS.length; d++) {
    const s0 = ctx.steps ? ctx.steps.length : 0
    const pick: TiebreakStep[][] | null = explain ? [] : null
    const order = orderByRecord(ctx, DIVISION, DIV_TEAMS[d].slice(), pick)
    for (let k = 0; k < order.length; k++) DIV_POS[order[k]] = k
    divOrder.push(order)
    divSteps.push(ctx.steps ? ctx.steps.slice(s0) : [])
    titleSteps.push(pick ? pick[0] : [])
  }
  const confOrder: number[][] = []
  const confSteps: (TiebreakStep[][] | null)[] = []
  for (let c = 0; c < 2; c++) {
    const winners: number[] = []
    const others: number[] = []
    for (const t of CONF_TEAMS[c]) (DIV_POS[t] === 0 ? winners : others).push(t)
    const pick: TiebreakStep[][] | null = explain ? [] : null
    const w = orderByRecord(ctx, WILDCARD, winners, pick)
    const o = orderWildCards(ctx, others, pick)
    confOrder.push(w.concat(o))
    confSteps.push(pick)
  }
  return { divOrder, divSteps, titleSteps, confOrder, confSteps }
}

export function seedLeague(results: GameResult[], opts: SeedOptions = {}): LeagueSeeding {
  const explain = opts.explain !== false
  const T = buildTables(results)
  const { divOrder, divSteps, titleSteps, confOrder, confSteps } = seedTables(T, explain)

  const records: Record<TeamId, TeamRecord> = {}
  for (let i = 0; i < N; i++) records[TEAM_IDS[i]] = recordFromTables(T, i, explain)

  const divisions = {} as LeagueSeeding['divisions']
  for (let d = 0; d < DIV_NAMES.length; d++)
    divisions[DIV_NAMES[d]] = { order: divOrder[d].map((i) => TEAM_IDS[i]), reasons: divSteps[d] }

  const conf = (c: number): ConferenceSeeding => {
    const order = confOrder[c]
    const steps = confSteps[c]
    const seeds = []
    for (let k = 0; k < 7; k++) {
      const t = order[k]
      const dw = k < 4
      const reasons = steps ? (dw ? titleSteps[DIV_IDX[t]].concat(steps[k]) : steps[k]) : []
      seeds.push({ seed: k + 1, team: TEAM_IDS[t], divisionWinner: dw, reasons })
    }
    const others: TeamId[] = []
    for (let k = 7; k < order.length; k++) others.push(TEAM_IDS[order[k]])
    return { conference: CONFS[c], seeds, others }
  }
  return { AFC: conf(0), NFC: conf(1), divisions, records }
}

/** Conference rank order (1..16) of a conference, from a LeagueSeeding. */
export function conferenceOrder(s: LeagueSeeding, c: Conference): TeamId[] {
  return [...s[c].seeds.map((x) => x.team), ...s[c].others]
}
