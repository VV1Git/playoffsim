// Replays real NFL seasons (ESPN results in tests/fixtures, from tests/fixtures/fetch-espn.ts) and
// checks the engine's seeds and draft order against what actually happened.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { GameResult, TeamId } from '../../src/engine/types'
import { seedLeague } from '../../src/engine/seeding'
import { draftOrder } from '../../src/engine/draft'

interface Fixture { season: number; regular: GameResult[]; postseason: GameResult[] }
const load = (y: number): Fixture => JSON.parse(readFileSync(new URL(`../fixtures/season-${y}.json`, import.meta.url), 'utf8'))

/** Actual playoff seeds 1-7. */
const REAL_SEEDS: Record<number, { AFC: TeamId[]; NFC: TeamId[] }> = {
  2022: { AFC: ['KC', 'BUF', 'CIN', 'JAX', 'LAC', 'BAL', 'MIA'], NFC: ['PHI', 'SF', 'MIN', 'TB', 'DAL', 'NYG', 'SEA'] },
  2023: { AFC: ['BAL', 'BUF', 'KC', 'HOU', 'CLE', 'MIA', 'PIT'], NFC: ['SF', 'DAL', 'DET', 'TB', 'PHI', 'LAR', 'GB'] },
  2024: { AFC: ['KC', 'BUF', 'BAL', 'HOU', 'LAC', 'PIT', 'DEN'], NFC: ['DET', 'PHI', 'TB', 'LAR', 'MIN', 'WSH', 'GB'] },
  2025: { AFC: ['DEN', 'NE', 'JAX', 'PIT', 'HOU', 'BUF', 'LAC'], NFC: ['SEA', 'CHI', 'PHI', 'CAR', 'LAR', 'SF', 'GB'] },
}

/** Actual draft order (original owner of each pick, ignoring trades and forfeits). */
const REAL_DRAFT: Record<number, TeamId[]> = {
  // 2023 NFL Draft
  2022: ['CHI', 'HOU', 'ARI', 'IND', 'DEN', 'LAR', 'LV', 'ATL', 'CAR', 'NO', 'TEN', 'CLE', 'NYJ', 'NE', 'GB', 'WSH', 'PIT', 'DET'],
  // 2024 NFL Draft
  2023: ['CAR', 'WSH', 'NE', 'ARI', 'LAC', 'NYG', 'TEN', 'ATL', 'CHI', 'NYJ', 'MIN', 'DEN', 'LV', 'NO', 'IND', 'SEA', 'JAX', 'CIN'],
  // 2025 NFL Draft (all 32)
  2024: [
    'TEN', 'CLE', 'NYG', 'NE', 'JAX', 'LV', 'NYJ', 'CAR', 'NO', 'CHI', 'SF', 'DAL', 'MIA', 'IND', 'ATL', 'ARI', 'CIN', 'SEA',
    'TB', 'DEN', 'PIT', 'LAC', 'GB', 'MIN', 'HOU', 'LAR', 'BAL', 'DET', 'WSH', 'BUF', 'KC', 'PHI',
  ],
  // 2026 NFL Draft
  2025: ['LV', 'NYJ', 'ARI', 'TEN', 'NYG', 'CLE', 'WSH', 'NO', 'KC', 'CIN', 'MIA', 'DAL', 'ATL', 'BAL', 'TB', 'IND', 'DET', 'MIN'],
}

const winner = (g: GameResult) => (g.homeScore > g.awayScore ? g.home : g.away)
const loser = (g: GameResult) => (g.homeScore > g.awayScore ? g.away : g.home)

/** Playoff round reached from the postseason results (ESPN weeks 1-3 and 5 = Super Bowl). */
function roundsReached(f: Fixture): Record<TeamId, number> {
  const r: Record<TeamId, number> = {}
  for (const g of f.postseason) {
    if (g.week === 5) { r[loser(g)] = 4; r[winner(g)] = 5 } else r[loser(g)] = g.week
  }
  return r
}

describe.each([2022, 2023, 2024, 2025])('real season %i', (year) => {
  const f = load(year)
  const real = REAL_SEEDS[year]

  it('fixture is complete', () => {
    expect(f.regular.length).toBeGreaterThanOrEqual(271) // 2022 had one no-contest (BUF-CIN)
    expect(f.postseason.length).toBe(13)
  })

  it('expected seeds agree with the real wild-card and divisional matchups', () => {
    const wc = f.postseason.filter((g) => g.week === 1)
    for (const c of ['AFC', 'NFC'] as const) {
      const s = real[c]
      const pairs = wc.filter((g) => s.includes(g.home)).map((g) => [s.indexOf(g.home) + 1, s.indexOf(g.away) + 1].join('v')).sort()
      expect(pairs).toEqual(['2v7', '3v6', '4v5'])
      // the #1 seed hosts the lowest remaining seed in the divisional round
      const div1 = f.postseason.find((g) => g.week === 2 && g.home === s[0])!
      const remaining = wc.filter((g) => s.includes(g.home)).map((g) => s.indexOf(winner(g)) + 1)
      expect(s.indexOf(div1.away) + 1).toBe(Math.max(...remaining))
    }
  })

  it('engine seeds 1-7 match the real seeds', () => {
    const s = seedLeague(f.regular)
    expect(s.AFC.seeds.map((x) => x.team)).toEqual(real.AFC)
    expect(s.NFC.seeds.map((x) => x.team)).toEqual(real.NFC)
    expect(seedLeague(f.regular, { explain: false }).AFC.seeds.map((x) => x.team)).toEqual(real.AFC)
  })

  it('engine draft order matches the real draft order', () => {
    const s = seedLeague(f.regular, { explain: false })
    const order = draftOrder(f.regular, s, roundsReached(f))
    expect(order.slice(0, REAL_DRAFT[year].length)).toEqual(REAL_DRAFT[year])
  })
})

describe('real-season explanations', () => {
  it('2023 NFC: SF, DAL, DET 12-5 three-way tie on conference record', () => {
    const s = seedLeague(load(2023).regular)
    expect(s.NFC.seeds[0].reasons[0]).toMatchObject({ rule: 'Conference record', winner: 'SF', detail: 'SF 10-2, DAL 9-3, DET 8-4 in conference' })
    expect(s.NFC.seeds[1].reasons[0]).toMatchObject({ rule: 'Head-to-head', winner: 'DAL', detail: 'DAL 1-0 vs DET 0-1' })
  })

  it('2023 AFC East: BUF over MIA by head-to-head', () => {
    const s = seedLeague(load(2023).regular)
    expect(s.divisions['AFC East'].order.slice(0, 2)).toEqual(['BUF', 'MIA'])
    expect(s.divisions['AFC East'].reasons[0].detail).toBe('BUF 2-0 vs MIA 0-2')
  })

  it('2025 NFC South: three-way tie at 8-9 decided by head-to-head among them', () => {
    const s = seedLeague(load(2025).regular)
    expect(s.divisions['NFC South'].order[0]).toBe('CAR')
    expect(s.NFC.seeds[3].reasons[0].detail).toBe('CAR 3-1, TB 2-2, ATL 1-3 in games among them')
  })
})
