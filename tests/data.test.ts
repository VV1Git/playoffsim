import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { OddsData, SeasonData } from '../src/engine/types'
import { ALL_TEAMS, CONFERENCE_OF, DIVISION_OF } from '../src/engine/divisions'
import { homeSpreadFromOdds, mapEvent, mapStatus, lastHomeWinProb, type EspnEvent } from '../src/data/espn'
import { kalshiToEspn, teamFromText } from '../scripts/team-map'

const season = JSON.parse(readFileSync(resolve(__dirname, '../public/data/season.json'), 'utf8')) as SeasonData
const odds = JSON.parse(readFileSync(resolve(__dirname, '../public/data/odds.json'), 'utf8')) as OddsData

describe('season.json snapshot', () => {
  it('has 32 teams matching the division table', () => {
    expect(season.teams).toHaveLength(32)
    expect(new Set(season.teams.map((t) => t.id))).toEqual(new Set(ALL_TEAMS))
    for (const t of season.teams) {
      expect(t.conference).toBe(CONFERENCE_OF[t.id])
      expect(t.division).toBe(DIVISION_OF[t.id])
      expect(t.color).toMatch(/^[0-9a-f]{6}$/i)
      expect(t.logo).toMatch(/^https:\/\//)
      expect(t.logoDark).toMatch(/^https:\/\//)
    }
  })

  it('has 272 regular-season games with valid teams, weeks and unique ids', () => {
    expect(season.games).toHaveLength(272)
    expect(new Set(season.games.map((g) => g.id)).size).toBe(272)
    for (const g of season.games) {
      expect(ALL_TEAMS).toContain(g.home)
      expect(ALL_TEAMS).toContain(g.away)
      expect(g.home).not.toBe(g.away)
      expect(g.week).toBeGreaterThanOrEqual(1)
      expect(g.week).toBeLessThanOrEqual(18)
      expect(Number.isNaN(Date.parse(g.date))).toBe(false)
      expect(['final', 'live', 'scheduled']).toContain(g.status)
      if (g.status === 'final') {
        expect(Number.isInteger(g.homeScore)).toBe(true)
        expect(Number.isInteger(g.awayScore)).toBe(true)
      }
    }
  })

  it('gives every team 17 games and at most one game per week', () => {
    const count: Record<string, number> = {}
    const weekSeen = new Set<string>()
    for (const g of season.games) {
      for (const t of [g.home, g.away]) {
        count[t] = (count[t] ?? 0) + 1
        const key = `${t}-${g.week}`
        expect(weekSeen.has(key)).toBe(false)
        weekSeen.add(key)
      }
    }
    for (const t of ALL_TEAMS) expect(count[t]).toBe(17)
  })

  it('has a final prior season', () => {
    expect(season.priorSeasonGames.length).toBeGreaterThanOrEqual(256)
    for (const g of season.priorSeasonGames) expect(g.status).toBe('final')
  })
})

describe('odds.json snapshot', () => {
  it('only references known games with valid probabilities', () => {
    const ids = new Set(season.games.map((g) => g.id))
    for (const [id, o] of Object.entries(odds.games)) {
      expect(ids.has(id)).toBe(true)
      expect(o.homeProb).toBeGreaterThan(0)
      expect(o.homeProb).toBeLessThan(1)
      expect(o.source).toBe('kalshi')
    }
    for (const m of [odds.polymarket.makePlayoffs, odds.polymarket.division])
      for (const [t, p] of Object.entries(m)) {
        expect(ALL_TEAMS).toContain(t)
        expect(p).toBeGreaterThanOrEqual(0)
        expect(p).toBeLessThanOrEqual(1)
      }
  })
})

describe('ESPN mapping', () => {
  const ev = (over: Partial<EspnEvent> = {}, odds?: object): EspnEvent => ({
    id: '1',
    date: '2026-12-13T18:00Z',
    status: { period: 3, displayClock: '7:42', type: { state: 'in', completed: false, shortDetail: '7:42 - 3rd' } },
    competitions: [
      {
        neutralSite: false,
        competitors: [
          { homeAway: 'home', score: '17', team: { abbreviation: 'CIN' } },
          { homeAway: 'away', score: '10', team: { abbreviation: 'WAS' } },
        ],
        odds: odds ? [odds] : undefined,
      },
    ],
    ...over,
  })

  it('maps live games with scores, live info and normalised team codes', () => {
    const g = mapEvent(ev(), 14)!
    expect(g).toMatchObject({ id: '1', week: 14, home: 'CIN', away: 'WSH', status: 'live', homeScore: 17, awayScore: 10 })
    expect(g.live).toMatchObject({ period: 3, clock: '7:42', detail: '7:42 - 3rd' })
  })

  it('reads the home spread from details', () => {
    expect(homeSpreadFromOdds({ details: 'WSH -2.5', spread: 2.5 }, 'CIN', 'WSH')).toBe(2.5)
    expect(homeSpreadFromOdds({ details: 'CIN -3', spread: -3 }, 'CIN', 'WSH')).toBe(-3)
    expect(homeSpreadFromOdds({ details: 'EVEN' }, 'CIN', 'WSH')).toBe(0)
    expect(homeSpreadFromOdds({ spread: -4 }, 'CIN', 'WSH')).toBe(-4)
    expect(homeSpreadFromOdds(undefined, 'CIN', 'WSH')).toBeUndefined()
  })

  it('maps statuses', () => {
    expect(mapStatus({ type: { state: 'pre' } })).toBe('scheduled')
    expect(mapStatus({ type: { state: 'post', completed: true } })).toBe('final')
    expect(mapStatus({ type: { state: 'post', completed: false } })).toBe('scheduled')
  })

  it('takes the last win probability entry', () => {
    expect(lastHomeWinProb({ winprobability: [{ homeWinPercentage: 0.4 }, { homeWinPercentage: 0.71 }] })).toBe(0.71)
    expect(lastHomeWinProb({})).toBeUndefined()
  })
})

describe('team mapping', () => {
  it('maps Kalshi codes and Polymarket names', () => {
    expect(kalshiToEspn('JAC')).toBe('JAX')
    expect(kalshiToEspn('WAS')).toBe('WSH')
    expect(kalshiToEspn('LA')).toBe('LAR')
    expect(kalshiToEspn('KC')).toBe('KC')
    expect(kalshiToEspn('XYZ')).toBeNull()
    expect(teamFromText('Will the Buffalo Bills make the 2027 NFL Playoffs?')).toBe('BUF')
    expect(teamFromText('Los Angeles Rams')).toBe('LAR')
    expect(teamFromText('Los Angeles C')).toBe('LAC')
    expect(teamFromText('New York J')).toBe('NYJ')
    expect(teamFromText('Will another team win the 2026 AFC East?')).toBeNull()
    for (const t of season.teams) expect(teamFromText(t.displayName)).toBe(t.id)
  })
})
