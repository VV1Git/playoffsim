// Clinch / elimination solver: exact results against brute force on small fixtures, plus sanity checks.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { ClinchTag, Conference, DivisionName, Game, GameResult, Pick, Scenario, SeasonData, SimOutput, Team, TeamId, TeamSimResult } from '../../src/engine/types'
import { ALL_TEAMS, DIVISIONS } from '../../src/engine/divisions'
import { decidedResults, emptyScenario, undecidedGames } from '../../src/engine/resolve'
import { seedLeague } from '../../src/engine/seeding'
import { computeClinch } from '../../src/engine/clinch'
import { syntheticSeason } from './simFixture'

interface Fixture { season: number; regular: GameResult[] }
const load = (y: number): Fixture => JSON.parse(readFileSync(new URL(`../fixtures/season-${y}.json`, import.meta.url), 'utf8'))

const TEAMS: Team[] = (Object.keys(DIVISIONS) as DivisionName[]).flatMap((d) =>
  DIVISIONS[d].map((id) => ({
    id, espnId: id, location: id, name: id, displayName: id,
    conference: d.slice(0, 3) as Conference, division: d,
    color: '000000', altColor: 'ffffff', logo: '', logoDark: '',
  })),
)

/** A real season where the games in `open` are scheduled (no score); all others final. */
function seasonFrom(year: number, open: (r: GameResult, idx: number) => boolean): SeasonData {
  const games: Game[] = load(year).regular.map((r, idx) => {
    const g: Game = {
      id: r.gameId, week: r.week, date: new Date(Date.UTC(year, 8, 1 + 7 * r.week)).toISOString(),
      home: r.home, away: r.away, neutral: false, status: 'final', homeScore: r.homeScore, awayScore: r.awayScore,
    }
    if (open(r, idx)) { g.status = 'scheduled'; delete g.homeScore; delete g.awayScore }
    return g
  })
  return { season: year, fetchedAt: new Date(0).toISOString(), teams: TEAMS, games, priorSeasonGames: [] }
}

/** Deterministic pseudo-random subset helper. */
function rand(seed: number) {
  let s = seed >>> 0 || 1
  return () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 2 ** 32)
}

/**
 * Season with weeks >= `fromWeek` scheduled, and a scenario that fixes all but `open` of them
 * to their real result (score pick), leaving exactly `open` undecided games.
 */
function scenarioCase(year: number, fromWeek: number, open: number, seed: number, extra?: (g: Game) => Pick | undefined): { season: SeasonData; scenario: Scenario } {
  const real = new Map(load(year).regular.map((r) => [r.gameId, r]))
  const season = seasonFrom(year, (r) => r.week >= fromWeek)
  const late = season.games.filter((g) => g.status === 'scheduled')
  const rnd = rand(seed)
  const keep = new Set(late.map((g) => ({ g, k: rnd() })).sort((a, b) => a.k - b.k).slice(0, open).map((x) => x.g.id))
  const scenario = emptyScenario()
  for (const g of late) {
    if (keep.has(g.id)) continue
    const p = extra?.(g)
    if (p) { scenario.picks[g.id] = p; continue }
    const r = real.get(g.id)!
    scenario.picks[g.id] = { kind: 'score', home: r.homeScore, away: r.awayScore }
  }
  return { season, scenario }
}

/** Brute force over every win/loss outcome of the undecided games. */
function bruteForce(season: SeasonData, scenario: Scenario): Record<TeamId, ClinchTag> {
  const und = undecidedGames(season, scenario)
  expect(und.length).toBeLessThanOrEqual(16)
  const everIn = new Set<TeamId>(), everOut = new Set<TeamId>(), everNotDiv = new Set<TeamId>(), everNotBye = new Set<TeamId>()
  for (let mask = 0; mask < 1 << und.length; mask++) {
    const picks = { ...scenario.picks }
    und.forEach((g, k) => { picks[g.id] = { kind: 'winner', team: mask & (1 << k) ? g.away : g.home } })
    const s = seedLeague(decidedResults(season, { ...scenario, picks }), { explain: false })
    for (const c of ['AFC', 'NFC'] as const) {
      const seeds = s[c].seeds
      for (const x of seeds) everIn.add(x.team)
      for (const t of s[c].others) { everOut.add(t); everNotDiv.add(t); everNotBye.add(t) }
      for (const x of seeds) {
        if (!x.divisionWinner) everNotDiv.add(x.team)
        if (x.seed !== 1) everNotBye.add(x.team)
      }
    }
  }
  const out: Record<TeamId, ClinchTag> = {}
  for (const t of ALL_TEAMS)
    out[t] = !everIn.has(t) ? 'e' : !everNotBye.has(t) ? 'z' : !everNotDiv.has(t) ? 'y' : !everOut.has(t) ? 'x' : null
  return out
}

function solve(season: SeasonData, scenario: Scenario): Record<TeamId, { tag: ClinchTag; exact: boolean }> {
  const res = computeClinch(season, scenario, null, { budgetMsPerTeam: 30000, totalBudgetMs: 600000 })
  return Object.fromEntries(res.map((r) => [r.team, { tag: r.tag, exact: r.exact }]))
}

function expectMatchesBruteForce(season: SeasonData, scenario: Scenario) {
  const expected = bruteForce(season, scenario)
  const got = solve(season, scenario)
  const tags = Object.fromEntries(ALL_TEAMS.map((t) => [t, got[t].tag]))
  expect(tags).toEqual(expected)
  for (const t of ALL_TEAMS) if (got[t].tag !== null) expect(got[t].exact).toBe(true)
  return expected
}

describe('exact solver vs brute force', () => {
  const cases: [number, number, number, number][] = [
    // year, first open week, undecided games, seed
    [2024, 18, 12, 1],
    [2023, 18, 13, 2],
    [2022, 17, 12, 3],
    [2025, 18, 14, 4],
    [2025, 16, 12, 5],
    [2024, 15, 12, 6],
    [2023, 16, 14, 7],
    [2022, 18, 14, 8],
  ]
  for (const [year, from, open, seed] of cases) {
    it(`${year}: ${open} undecided games from week ${from}`, () => {
      const { season, scenario } = scenarioCase(year, from, open, seed)
      expect(undecidedGames(season, scenario)).toHaveLength(open)
      const tags = expectMatchesBruteForce(season, scenario)
      // the fixtures are late enough that some teams are tagged and some are still open
      expect(Object.values(tags).some((t) => t !== null)).toBe(true)
    })
  }

  it('random undecided subsets spread over weeks 12-18, with mixed picks', () => {
    const rnd = rand(2026)
    for (let n = 0; n < 10; n++) {
      const year = [2022, 2023, 2024, 2025][n % 4]
      const { season, scenario } = scenarioCase(year, 12 + (n % 5), 9 + (n % 4), 100 + n, (g) => {
        const u = rnd()
        return u < 0.03 ? { kind: 'tie' } : u < 0.4 ? { kind: 'winner', team: rnd() < 0.5 ? g.home : g.away } : undefined
      })
      expectMatchesBruteForce(season, scenario)
    }
  })

  it('handles tie and winner picks among the decided games', () => {
    let n = 0
    const { season, scenario } = scenarioCase(2024, 17, 12, 11, (g) => {
      n++
      if (n % 7 === 0) return { kind: 'tie' }
      if (n % 5 === 0) return { kind: 'winner', team: g.away }
      return undefined
    })
    expect(Object.values(scenario.picks).some((p) => p.kind === 'tie')).toBe(true)
    expectMatchesBruteForce(season, scenario)
  })

  it('treats prob picks as undecided', () => {
    const { season, scenario } = scenarioCase(2023, 18, 10, 12)
    const und = undecidedGames(season, scenario)
    for (const g of und.slice(0, 3)) scenario.picks[g.id] = { kind: 'prob', homeProb: 0.9 }
    expect(undecidedGames(season, scenario)).toHaveLength(10)
    expectMatchesBruteForce(season, scenario)
  })
})

/** Brute force over every win / loss / tie outcome of the undecided games. */
function bruteForceWithTies(season: SeasonData, scenario: Scenario): Record<TeamId, ClinchTag> {
  const und = undecidedGames(season, scenario)
  expect(und.length).toBeLessThanOrEqual(9)
  const everIn = new Set<TeamId>(), everOut = new Set<TeamId>(), everNotDiv = new Set<TeamId>(), everNotBye = new Set<TeamId>()
  for (let m = 0; m < 3 ** und.length; m++) {
    const picks = { ...scenario.picks }
    let x = m
    for (const g of und) {
      const o = x % 3
      x = Math.floor(x / 3)
      picks[g.id] = o === 2 ? { kind: 'tie' } : { kind: 'winner', team: o === 0 ? g.home : g.away }
    }
    const s = seedLeague(decidedResults(season, { ...scenario, picks }), { explain: false })
    for (const c of ['AFC', 'NFC'] as const) {
      for (const q of s[c].seeds) {
        everIn.add(q.team)
        if (!q.divisionWinner) everNotDiv.add(q.team)
        if (q.seed !== 1) everNotBye.add(q.team)
      }
      for (const t of s[c].others) { everOut.add(t); everNotDiv.add(t); everNotBye.add(t) }
    }
  }
  const out: Record<TeamId, ClinchTag> = {}
  for (const t of ALL_TEAMS)
    out[t] = !everIn.has(t) ? 'e' : !everNotBye.has(t) ? 'z' : !everNotDiv.has(t) ? 'y' : !everOut.has(t) ? 'x' : null
  return out
}

describe('tied outcomes', () => {
  it('a team that only gets in through a tie is not eliminated', () => {
    // 2022, weeks 16-18 open with 8 undecided games: DET is the NFC #7 only if WSH-SF ends tied
    // (WSH 8-7-2 level with DET at .529, DET wins on conference record).
    const { season, scenario } = scenarioCase(2022, 16, 8, 1076)
    const got = solve(season, scenario)
    expect(got.DET.tag).toBeNull()
    expect(Object.fromEntries(ALL_TEAMS.map((t) => [t, got[t].tag]))).toEqual(bruteForceWithTies(season, scenario))
  })

  it('matches a brute force that includes ties', () => {
    for (let k = 0; k < 6; k++) {
      const { season, scenario } = scenarioCase([2022, 2023, 2024, 2025][k % 4], [18, 17, 16][k % 3], 7, 300 + k)
      const got = solve(season, scenario)
      expect(Object.fromEntries(ALL_TEAMS.map((t) => [t, got[t].tag]))).toEqual(bruteForceWithTies(season, scenario))
      for (const t of ALL_TEAMS) if (got[t].tag !== null) expect(got[t].exact).toBe(true)
    }
  })
})

describe('sanity', () => {
  it('with every game decided, each team is exactly z, y, x or e matching the seeding', () => {
    for (const year of [2022, 2023, 2024, 2025]) {
      const season = seasonFrom(year, () => false)
      const res = computeClinch(season, emptyScenario(), null)
      const s = seedLeague(decidedResults(season, emptyScenario()), { explain: false })
      const want: Record<TeamId, ClinchTag> = {}
      for (const c of ['AFC', 'NFC'] as const) {
        for (const x of s[c].seeds) want[x.team] = x.seed === 1 ? 'z' : x.divisionWinner ? 'y' : 'x'
        for (const t of s[c].others) want[t] = 'e'
      }
      for (const r of res) {
        expect(r.exact).toBe(true)
        expect(r.tag).toBe(want[r.team])
      }
    }
  })

  it('early in the season nobody is tagged, and it is fast', () => {
    const season = syntheticSeason(3)
    const t0 = performance.now()
    const res = computeClinch(season, emptyScenario(), null)
    const ms = performance.now() - t0
    expect(res).toHaveLength(32)
    for (const r of res) expect(r.tag).toBeNull()
    expect(ms).toBeLessThan(3000)
  })

  it('week 14 of a real season: tags agree with what actually happened', () => {
    // Weeks 15-18 open (64 games). Any exact tag must be consistent with the real final seeding.
    for (const year of [2022, 2023, 2024, 2025]) {
      const season = seasonFrom(year, (r) => r.week >= 15)
      const res = computeClinch(season, emptyScenario(), null, { budgetMsPerTeam: 100 })
      const final = seedLeague(load(year).regular, { explain: false })
      for (const r of res) {
        if (!r.exact || r.tag === null) continue
        const c = TEAMS.find((t) => t.id === r.team)!.conference
        const seed = final[c].seeds.find((x) => x.team === r.team)
        if (r.tag === 'e') expect(seed).toBeUndefined()
        else expect(seed).toBeDefined()
        if (r.tag === 'y') expect(seed!.divisionWinner).toBe(true)
        if (r.tag === 'z') expect(seed!.seed).toBe(1)
      }
    }
  })

  it('sim witnesses skip searches, and timeouts fall back to sim tags with exact=false', () => {
    const season = syntheticSeason(10)
    const zero: Omit<TeamSimResult, 'team'> = {
      meanWins: 8, pPlayoffs: 0.5, pDivision: 0.25, pBye: 0.1, pSeed: [0, 0, 0, 0, 0, 0, 0],
      pWinWildCard: 0, pWinDivisional: 0, pWinConference: 0, pWinSuperBowl: 0, pFirstPick: 0, meanDraftPick: 16,
    }
    const teams: Record<TeamId, TeamSimResult> = {}
    for (const t of ALL_TEAMS) teams[t] = { team: t, ...zero }
    teams.KC = { ...teams.KC, pPlayoffs: 1, pDivision: 1, pBye: 1 }
    teams.NYG = { ...teams.NYG, pPlayoffs: 0, pDivision: 0, pBye: 0 }
    const sim = { iterations: 1000, teams } as unknown as SimOutput

    // with sim witnesses, every 0 < p < 1 team is settled immediately as null
    const res = computeClinch(season, emptyScenario(), sim)
    for (const r of res) if (r.team !== 'KC' && r.team !== 'NYG') expect(r).toEqual({ team: r.team, tag: null, exact: true })

    // no budget at all: searches that are not settled at the root fall back to the sim
    const fast = computeClinch(season, emptyScenario(), sim, { budgetMsPerTeam: 0, useSimWitnesses: false })
    const kc = fast.find((r) => r.team === 'KC')!
    const nyg = fast.find((r) => r.team === 'NYG')!
    // (y or z may be refuted exactly within the first few nodes; the fake sim is not a real one)
    if (!kc.exact) expect(['z', 'y', 'x']).toContain(kc.tag)
    if (!nyg.exact) expect(nyg.tag).toBe('e')
    for (const r of fast) if (!r.exact && r.team !== 'KC' && r.team !== 'NYG') expect(r.tag).toBeNull()
    expect(fast.some((r) => !r.exact)).toBe(true)
  })

  it('without a sim and without budget, undetermined teams are null (exact=false)', () => {
    const season = syntheticSeason(12)
    const res = computeClinch(season, emptyScenario(), null, { budgetMsPerTeam: 0 })
    for (const r of res) if (!r.exact) expect(r.tag).toBeNull()
  })
})
