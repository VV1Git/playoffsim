// Monte Carlo season + playoff simulator. Pure TS: runs in the Web Worker and in tests.
import type {
  Game,
  GameProb,
  GameResult,
  LeagueSeeding,
  OddsData,
  Scenario,
  SeasonData,
  SimInput,
  SimOutput,
  TeamId,
  TeamSimResult,
} from './types'
import { ALL_TEAMS } from './divisions'
import { resolveGame } from './resolve'
import { seedLeague } from './seeding'
import { draftOrder } from './draft'
import { eloGameProb, eloMarginFor, probToSpread, ratings as eloRatings, winProb } from './elo'
import { mulberry32 } from './rng'
import { simulateBracket, type BracketSeeds } from './playoffs'
import { LeverageAccumulator, OUTCOME_AWAY, OUTCOME_HOME, OUTCOME_TIE, type ExtraLeverage } from './leverage'
import { projectFromSeeding, projectPicture, type ProjectionStats } from './projection'

/** Probability an undecided regular season game ends in a tie. */
export const TIE_PROB = 0.003
/** Standard deviation of the final margin around the spread, in points. */
export const MARGIN_SD = 13.5
export const DEFAULT_ITERATIONS = 20000
/** Fixed default seed: reruns give identical numbers and nearby scenarios share random draws. */
export const DEFAULT_SEED = 20261

const clamp01 = (p: number) => Math.min(1, Math.max(0, p))
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

/**
 * Effective P(home wins) for every game, ignoring winner/tie/score picks on that game.
 * Priority: user 'prob' pick > live ESPN win % > Kalshi market > Elo.
 * Strength sliders only affect Elo-sourced games.
 */
export function computeGameProbs(
  season: SeasonData,
  odds: OddsData | null,
  scenario: Scenario,
  r: Record<TeamId, number> = eloRatings(season, scenario),
): Record<string, GameProb> {
  const out: Record<string, GameProb> = {}
  for (const g of season.games) out[g.id] = gameProb(g, odds, scenario, r)
  return out
}

export function gameProb(g: Game, odds: OddsData | null, scenario: Scenario, r: Record<TeamId, number>): GameProb {
  const pick = scenario.picks[g.id]
  const market = odds?.games?.[g.id]?.homeProb
  let homeProb: number
  let source: GameProb['source']
  if (pick?.kind === 'prob' && Number.isFinite(pick.homeProb)) {
    homeProb = clamp01(pick.homeProb)
    source = 'user'
  } else if (g.status === 'live' && g.live?.homeWinProb != null && Number.isFinite(g.live.homeWinProb)) {
    homeProb = clamp01(g.live.homeWinProb)
    source = 'live'
  } else if (market != null && Number.isFinite(market)) {
    homeProb = clamp01(market)
    source = 'market'
  } else {
    homeProb = eloGameProb(g, r)
    source = 'elo'
  }
  return { gameId: g.id, homeProb, source, homeSpread: probToSpread(homeProb) }
}

interface Undecided {
  res: GameResult
  p: number
  spread: number
}

/** Draws |margin| >= 1 for the given winner from normal(spread, SD) conditioned on the winner's sign. */
function sampleMargin(rng: ReturnType<typeof mulberry32>, spread: number, homeWins: boolean): number {
  for (let k = 0; k < 4; k++) {
    const m = spread + MARGIN_SD * rng.normal()
    if (homeWins ? m >= 0.5 : m <= -0.5) return Math.max(1, Math.round(Math.abs(m)))
  }
  return 1 + Math.round(Math.abs(MARGIN_SD * 0.5 * rng.normal()))
}

export function runSimulation(input: SimInput, onProgress?: (fraction: number) => void): SimOutput & ExtraLeverage {
  const t0 = now()
  const { season, odds, scenario } = input
  const N = Math.max(1, Math.floor(input.iterations || DEFAULT_ITERATIONS))
  const rng = mulberry32(input.seed ?? DEFAULT_SEED)
  // Separate stream for the postseason: bracket picks change how many draws a playoff run uses,
  // and must not shift the regular-season draws (that would reshuffle the projected seeds).
  const playoffRng = mulberry32(((input.seed ?? DEFAULT_SEED) ^ 0x5bd1e995) >>> 0)
  const R = eloRatings(season, scenario)
  const gameProbs = computeGameProbs(season, odds, scenario, R)
  const marginFor = eloMarginFor(R)

  const teams = ALL_TEAMS
  const T = teams.length
  const tIndex: Record<TeamId, number> = {}
  teams.forEach((t, i) => (tIndex[t] = i))

  // Resolved results (fixed) plus reusable slots for undecided games, in week order.
  const ordered = [...season.games].sort((a, b) => a.week - b.week || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  const results: GameResult[] = []
  const undecided: Undecided[] = []
  for (const g of ordered) {
    const r = resolveGame(g, scenario.picks[g.id], marginFor)
    if (r) {
      results.push(r)
    } else {
      const res: GameResult = { gameId: g.id, week: g.week, home: g.home, away: g.away, homeScore: 0, awayScore: 0, generatedScore: true }
      results.push(res)
      const gp = gameProbs[g.id]
      undecided.push({ res, p: gp.homeProb, spread: gp.homeSpread })
    }
  }
  const U = undecided.length
  const exact: LeagueSeeding | null = U === 0 ? seedLeague(results, { explain: true }) : null

  // Playoff win probabilities from Elo (home field except in the Super Bowl).
  const pCache = new Map<string, number>()
  const playoffProb = (home: TeamId, away: TeamId, neutral: boolean) => {
    const k = `${home}|${away}|${neutral ? 1 : 0}`
    let p = pCache.get(k)
    if (p === undefined) {
      p = winProb(R[home] ?? 1505, R[away] ?? 1505, neutral)
      pCache.set(k, p)
    }
    return p
  }
  const bracketPicks = scenario.bracketPicks ?? {}
  const rand = rng.next
  const playoffRand = playoffRng.next

  // Accumulators
  const wins = new Float64Array(T)
  const playoffs = new Float64Array(T)
  const division = new Float64Array(T)
  const seedCount = new Float64Array(T * 7)
  const reachDiv = new Float64Array(T)
  const reachConf = new Float64Array(T)
  const reachSB = new Float64Array(T)
  const champs = new Float64Array(T)
  const firstPick = new Float64Array(T)
  const pickSum = new Float64Array(T)
  const levGames = undecided.map((u) => ({ id: u.res.gameId, home: u.res.home, away: u.res.away }))
  const lev = new LeverageAccumulator(teams, levGames)
  const outcomes = lev.outcomes
  const levDiv = new LeverageAccumulator(teams, levGames, outcomes)
  const levBye = new LeverageAccumulator(teams, levGames, outcomes)

  const progressEvery = Math.max(1, Math.ceil(N / 20))
  const seeds: BracketSeeds = { AFC: new Array(7), NFC: new Array(7) }

  for (let it = 0; it < N; it++) {
    // 1. Sample undecided games
    for (let j = 0; j < U; j++) {
      const u = undecided[j]
      const x = rand()
      if (x < TIE_PROB) {
        const s = 10 + 3 * Math.floor(rand() * 6)
        u.res.homeScore = s
        u.res.awayScore = s
        outcomes[j] = OUTCOME_TIE
        continue
      }
      const homeWins = (x - TIE_PROB) / (1 - TIE_PROB) < u.p
      const margin = sampleMargin(rng, u.spread, homeWins)
      const loser = 10 + Math.floor(rand() * 15)
      if (homeWins) {
        u.res.homeScore = loser + margin
        u.res.awayScore = loser
        outcomes[j] = OUTCOME_HOME
      } else {
        u.res.homeScore = loser
        u.res.awayScore = loser + margin
        outcomes[j] = OUTCOME_AWAY
      }
    }

    // 2. Regular season standings and seeds
    const seeding = seedLeague(results, { explain: false })
    for (let i = 0; i < T; i++) wins[i] += seeding.records[teams[i]]?.w ?? 0
    for (const conf of ['AFC', 'NFC'] as const) {
      const cs = seeding[conf].seeds
      for (let k = 0; k < cs.length && k < 7; k++) {
        const s = cs[k]
        const ti = tIndex[s.team]
        seeds[conf][k] = s.team
        if (ti === undefined) continue
        playoffs[ti]++
        if (s.divisionWinner) { division[ti]++; levDiv.hit(ti) }
        if (k === 0) levBye.hit(ti)
        seedCount[ti * 7 + k]++
        lev.hit(ti)
      }
    }
    lev.endIteration()
    levDiv.endIteration()
    levBye.endIteration()

    // 3. Postseason
    const reached: Record<TeamId, number> = {}
    simulateBracket(seeds, bracketPicks, playoffProb, playoffRand, reached)
    for (const t in reached) {
      const ti = tIndex[t]
      if (ti === undefined) continue
      const r = reached[t]
      if (r >= 2) reachDiv[ti]++
      if (r >= 3) reachConf[ti]++
      if (r >= 4) reachSB[ti]++
      if (r >= 5) champs[ti]++
    }

    // 4. Draft order
    const order = draftOrder(results, seeding, reached)
    for (let k = 0; k < order.length; k++) {
      const ti = tIndex[order[k]]
      if (ti === undefined) continue
      pickSum[ti] += k + 1
      if (k === 0) firstPick[ti]++
    }

    if (onProgress && (it + 1) % progressEvery === 0 && it + 1 < N) onProgress((it + 1) / N)
  }

  // Results
  const out: Record<TeamId, TeamSimResult> = {}
  const stats: ProjectionStats = { pDivision: {}, pWildCard: {}, pSeed: {}, pPlayoffs: {} }
  for (let i = 0; i < T; i++) {
    const t = teams[i]
    const pSeed = Array.from({ length: 7 }, (_, k) => seedCount[i * 7 + k] / N)
    out[t] = {
      team: t,
      meanWins: wins[i] / N,
      pPlayoffs: playoffs[i] / N,
      pDivision: division[i] / N,
      pBye: pSeed[0],
      pSeed,
      pWinWildCard: reachDiv[i] / N,
      pWinDivisional: reachConf[i] / N,
      pWinConference: reachSB[i] / N,
      pWinSuperBowl: champs[i] / N,
      pFirstPick: firstPick[i] / N,
      meanDraftPick: pickSum[i] / N,
    }
    stats.pDivision[t] = division[i] / N
    stats.pWildCard[t] = (playoffs[i] - division[i]) / N
    stats.pSeed[t] = pSeed
    stats.pPlayoffs[t] = playoffs[i] / N
  }

  const projectedDraft = [...teams]
    .sort((a, b) => out[a].meanDraftPick - out[b].meanDraftPick || out[b].pFirstPick - out[a].pFirstPick || a.localeCompare(b))
    .map((team, i) => ({ pick: i + 1, team, pFirst: out[team].pFirstPick }))

  onProgress?.(1)
  return {
    iterations: N,
    teams: out,
    gameProbs,
    projected: exact ? projectFromSeeding(exact) : projectPicture(stats),
    exact,
    ratings: R,
    projectedDraft,
    leverage: lev.result(12),
    leverageDivision: levDiv.result(12),
    leverageBye: levBye.result(12),
    elapsedMs: now() - t0,
  }
}
