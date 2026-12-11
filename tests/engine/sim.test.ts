import { describe, expect, it } from 'vitest'
import { runSimulation, computeGameProbs } from '../../src/engine/simulate'
import { seedLeague } from '../../src/engine/seeding'
import { decidedResults, undecidedGames } from '../../src/engine/resolve'
import { eloMarginFor, ratings } from '../../src/engine/elo'
import { DIVISIONS, ALL_TEAMS, CONFERENCE_OF } from '../../src/engine/divisions'
import type { OddsData, Scenario } from '../../src/engine/types'
import { allFiftyFifty, pickAll, syntheticSeason, testSeason } from './simFixture'

const season = testSeason()

describe('runSimulation', () => {
  it('every game picked: 0/1 probabilities and exact matches', () => {
    const sc = pickAll(season, (g) => ({ kind: 'winner', team: g.week % 2 ? g.home : g.away }))
    expect(undecidedGames(season, sc)).toHaveLength(0)
    const out = runSimulation({ season, odds: null, scenario: sc, iterations: 200 })
    expect(out.exact).not.toBeNull()
    const exact = seedLeague(decidedResults(season, sc, eloMarginFor(ratings(season, sc))), { explain: true })
    for (const conf of ['AFC', 'NFC'] as const) {
      expect(out.exact![conf].seeds.map((s) => s.team)).toEqual(exact[conf].seeds.map((s) => s.team))
      expect(out.projected[conf].map((s) => s.team)).toEqual(exact[conf].seeds.map((s) => s.team))
      exact[conf].seeds.forEach((s, k) => {
        const r = out.teams[s.team]
        expect(r.pPlayoffs).toBe(1)
        expect(r.pSeed[k]).toBe(1)
        expect(r.pDivision).toBe(s.divisionWinner ? 1 : 0)
      })
      for (const t of exact[conf].others) expect(out.teams[t].pPlayoffs).toBe(0)
    }
    for (const t of ALL_TEAMS) {
      const r = out.teams[t]
      expect(r.meanWins).toBe(exact.records[t].w)
      for (const v of [r.pPlayoffs, r.pDivision, r.pBye, ...r.pSeed]) expect(v === 0 || v === 1).toBe(true)
      expect(out.leverage[t]).toEqual([])
    }
  })

  it('all 50/50: totals add up', () => {
    const sc = allFiftyFifty(season)
    const out = runSimulation({ season, odds: null, scenario: sc, iterations: 2000, seed: 3 })
    expect(out.exact).toBeNull()
    for (const conf of ['AFC', 'NFC']) {
      const ts = ALL_TEAMS.filter((t) => CONFERENCE_OF[t] === conf)
      const sum = (f: (t: string) => number) => ts.reduce((a, t) => a + f(t), 0)
      expect(sum((t) => out.teams[t].pPlayoffs)).toBeCloseTo(7, 9)
      expect(sum((t) => out.teams[t].pBye)).toBeCloseTo(1, 9)
      expect(sum((t) => out.teams[t].pWinWildCard)).toBeCloseTo(4, 9)
      expect(sum((t) => out.teams[t].pWinDivisional)).toBeCloseTo(2, 9)
      expect(sum((t) => out.teams[t].pWinConference)).toBeCloseTo(1, 9)
      for (let k = 0; k < 7; k++) expect(sum((t) => out.teams[t].pSeed[k])).toBeCloseTo(1, 9)
      expect(out.projected[conf as 'AFC'].map((s) => s.seed)).toEqual([1, 2, 3, 4, 5, 6, 7])
      expect(new Set(out.projected[conf as 'AFC'].map((s) => s.team)).size).toBe(7)
    }
    for (const ts of Object.values(DIVISIONS)) {
      expect(ts.reduce((a, t) => a + out.teams[t].pDivision, 0)).toBeCloseTo(1, 9)
    }
    for (const t of ALL_TEAMS) {
      const r = out.teams[t]
      expect(r.pSeed.reduce((a, b) => a + b, 0)).toBeCloseTo(r.pPlayoffs, 9)
      expect(r.pWinSuperBowl).toBeLessThanOrEqual(r.pWinConference)
      expect(r.pWinConference).toBeLessThanOrEqual(r.pWinDivisional)
      expect(r.pWinDivisional).toBeLessThanOrEqual(r.pWinWildCard)
      expect(r.pWinWildCard).toBeLessThanOrEqual(r.pPlayoffs + 1e-12)
      expect(r.meanDraftPick).toBeGreaterThanOrEqual(1)
      expect(r.meanDraftPick).toBeLessThanOrEqual(32)
    }
    expect(ALL_TEAMS.reduce((a, t) => a + out.teams[t].pWinSuperBowl, 0)).toBeCloseTo(1, 9)
    expect(ALL_TEAMS.reduce((a, t) => a + out.teams[t].pFirstPick, 0)).toBeCloseTo(1, 9)
    expect(out.projectedDraft.map((d) => d.pick)).toEqual(Array.from({ length: 32 }, (_, i) => i + 1))
    expect(new Set(out.projectedDraft.map((d) => d.team)).size).toBe(32)
    for (const g of undecidedGames(season, sc)) {
      expect(out.gameProbs[g.id].source).toBe('user')
      expect(out.gameProbs[g.id].homeProb).toBe(0.5)
    }
  })

  it('is reproducible with a seed and reports progress', () => {
    const sc: Scenario = { picks: {}, strength: {}, bracketPicks: {} }
    const fr: number[] = []
    const a = runSimulation({ season, odds: null, scenario: sc, iterations: 400, seed: 11 }, (f) => fr.push(f))
    const b = runSimulation({ season, odds: null, scenario: sc, iterations: 400, seed: 11 })
    expect(a.teams).toEqual(b.teams)
    expect(fr.length).toBeGreaterThanOrEqual(15)
    expect(fr.length).toBeLessThanOrEqual(21)
    expect(fr[fr.length - 1]).toBe(1)
    for (let i = 1; i < fr.length; i++) expect(fr[i]).toBeGreaterThan(fr[i - 1])
  })

  it('leverage: rooting for a team in its own game helps it', () => {
    const s = syntheticSeason(15)
    const out = runSimulation({ season: s, odds: null, scenario: allFiftyFifty(s), iterations: 3000, seed: 5 })
    let checked = 0
    for (const t of ALL_TEAMS) {
      const rows = out.leverage[t]
      expect(rows.length).toBeLessThanOrEqual(12)
      for (let i = 1; i < rows.length; i++) expect(Math.abs(rows[i].swing)).toBeLessThanOrEqual(Math.abs(rows[i - 1].swing))
      for (const r of rows) {
        expect(r.swing).toBeCloseTo(r.pIfHome - r.pIfAway, 12)
        const g = s.games.find((x) => x.id === r.gameId)!
        expect(g.status).not.toBe('final')
        if ((g.home === t || g.away === t) && Math.abs(r.swing) > 0.05) {
          expect(r.rootFor).toBe(t)
          checked++
        }
      }
    }
    expect(checked).toBeGreaterThan(5)
  })

  it('bracket picks are honoured when the team is in the matchup', () => {
    const sc = pickAll(season)
    const exact = seedLeague(decidedResults(season, sc, eloMarginFor(ratings(season, sc))), { explain: false })
    const seven = exact.AFC.seeds[6].team
    sc.bracketPicks = { 'AFC-WC-2': seven, 'NFC-WC-3': 'NOT_A_TEAM' }
    const out = runSimulation({ season, odds: null, scenario: sc, iterations: 500 })
    expect(out.teams[seven].pWinWildCard).toBe(1)
    expect(out.teams[exact.AFC.seeds[1].team].pWinWildCard).toBe(0)
    // invalid pick ignored -> NFC 3v6 still simulated
    const p3 = out.teams[exact.NFC.seeds[2].team].pWinWildCard
    expect(p3).toBeGreaterThan(0)
    expect(p3).toBeLessThan(1)
  })

  it('game probability source priority', () => {
    const s = syntheticSeason(14)
    const [g1, g2, g3, g4] = s.games.filter((g) => g.status !== 'final')
    g2.status = 'live'
    g2.live = { period: 2, clock: '1:00', detail: 'Q2', homeWinProb: 0.8 }
    const odds: OddsData = {
      fetchedAt: '', polymarket: { makePlayoffs: {}, division: {} },
      games: { [g1.id]: { homeProb: 0.3, source: 'kalshi', updatedAt: '' }, [g2.id]: { homeProb: 0.3, source: 'kalshi', updatedAt: '' }, [g3.id]: { homeProb: 0.7, source: 'kalshi', updatedAt: '' } },
    }
    const sc: Scenario = { picks: { [g1.id]: { kind: 'prob', homeProb: 0.9 } }, strength: {}, bracketPicks: {} }
    const gp = computeGameProbs(s, odds, sc)
    expect(gp[g1.id]).toMatchObject({ source: 'user', homeProb: 0.9 })
    expect(gp[g2.id]).toMatchObject({ source: 'live', homeProb: 0.8 })
    expect(gp[g3.id]).toMatchObject({ source: 'market', homeProb: 0.7 })
    expect(gp[g4.id].source).toBe('elo')
    expect(gp[g3.id].homeSpread).toBeGreaterThan(0)
    // strength moves Elo-sourced games only
    const sc2: Scenario = { ...sc, strength: { [g4.home]: 100, [g3.home]: 100 } }
    const gp2 = computeGameProbs(s, odds, sc2)
    expect(gp2[g4.id].homeProb).toBeGreaterThan(gp[g4.id].homeProb)
    expect(gp2[g3.id].homeProb).toBe(0.7)
  })

  it('a heavy favourite wins its game about as often as its probability', () => {
    const s = syntheticSeason(16)
    const g = s.games.find((x) => x.status !== 'final')!
    const sc: Scenario = { picks: { [g.id]: { kind: 'prob', homeProb: 0.8 } }, strength: {}, bracketPicks: {} }
    for (const x of s.games) if (x.status !== 'final' && x.id !== g.id) sc.picks[x.id] = { kind: 'winner', team: x.home }
    const out = runSimulation({ season: s, odds: null, scenario: sc, iterations: 4000, seed: 9 })
    const hw = out.teams[g.home].meanWins
    const base = runSimulation({ season: s, odds: null, scenario: { ...sc, picks: { ...sc.picks, [g.id]: { kind: 'winner', team: g.away } } }, iterations: 10 })
    // home team's extra wins vs the loss scenario ~ P(home wins) = 0.8 * (1 - tie)
    expect(hw - base.teams[g.home].meanWins).toBeGreaterThan(0.76)
    expect(hw - base.teams[g.home].meanWins).toBeLessThan(0.84)
  })
})

describe('bracket picks and the regular season', () => {
  it('bracket picks do not change regular-season results or the projected seeds', () => {
    const season = syntheticSeason(14)
    const base = { season, odds: null, iterations: 1500, seed: 9 }
    const a = runSimulation({ ...base, scenario: { picks: {}, strength: {}, bracketPicks: {} } })
    const afc = [...a.projected.AFC].sort((x, y) => x.seed - y.seed).map((p) => p.team)
    const b = runSimulation({ ...base, scenario: { picks: {}, strength: {}, bracketPicks: { 'AFC-WC-3': afc[2], 'AFC-WC-2': afc[6] } } })
    expect(b.projected).toEqual(a.projected)
    for (const t of ALL_TEAMS) {
      expect(b.teams[t].pPlayoffs).toBe(a.teams[t].pPlayoffs)
      expect(b.teams[t].pSeed).toEqual(a.teams[t].pSeed)
    }
    // the picks themselves do act on the postseason
    expect(b.teams[afc[6]].pWinWildCard).toBeGreaterThan(a.teams[afc[6]].pWinWildCard)
  })

  it('returns division and #1 seed leverage next to the playoff leverage', () => {
    const season = syntheticSeason(15)
    const out = runSimulation({ season, odds: null, scenario: { picks: {}, strength: {}, bracketPicks: {} }, iterations: 1500, seed: 2 })
    const t = ALL_TEAMS[0]
    expect(out.leverageDivision?.[t]).toBeDefined()
    expect(out.leverageBye?.[t]).toBeDefined()
    expect(Object.keys(out.leverageDivision!)).toHaveLength(32)
  })
})
