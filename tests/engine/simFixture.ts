// Test helpers for the simulator: real snapshot if present, else a synthetic NFL-shaped season.
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Conference, DivisionName, Game, Pick, Scenario, SeasonData, Team, TeamId } from '../../src/engine/types'
import { DIVISIONS } from '../../src/engine/divisions'
import { mulberry32 } from '../../src/engine/rng'

const ROOT = resolve(__dirname, '../..')

export function loadRealSeason(): SeasonData | null {
  const p = resolve(ROOT, 'public/data/season.json')
  if (!existsSync(p)) return null
  try {
    const s = JSON.parse(readFileSync(p, 'utf8')) as SeasonData
    return s.games?.length >= 256 ? s : null
  } catch {
    return null
  }
}

/** 32 teams, 272 games, 17 per team, NFL-style formula. Weeks 1..`finalThrough` are final. */
export function syntheticSeason(finalThrough = 14, seed = 7): SeasonData {
  const rng = mulberry32(seed)
  const divs = Object.keys(DIVISIONS) as DivisionName[]
  const teams: Team[] = divs.flatMap((d) =>
    DIVISIONS[d].map((id) => ({
      id, espnId: id, location: id, name: id, displayName: id,
      conference: d.slice(0, 3) as Conference, division: d,
      color: '000000', altColor: 'ffffff', logo: '', logoDark: '',
    })),
  )
  const strength: Record<TeamId, number> = {}
  for (const t of teams) strength[t.id] = rng.normal() * 4

  const pairs: [TeamId, TeamId][] = []
  // Division home-and-away: 96
  for (const d of divs) {
    const ts = DIVISIONS[d]
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if (i !== j) pairs.push([ts[i], ts[j]])
  }
  const [AE, AN, AS, AW, NE, NN, NS, NW] = divs.map((d) => DIVISIONS[d])
  const full = (a: TeamId[], b: TeamId[]) => {
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) pairs.push((i + j) % 2 ? [a[i], b[j]] : [b[j], a[i]])
  }
  // Intra-conference division rotation: 64; inter-conference: 64
  full(AE, AN); full(AS, AW); full(NE, NN); full(NS, NW)
  full(AE, NE); full(AN, NN); full(AS, NS); full(AW, NW)
  // Same-place intra-conference (2 per team): 32
  for (const [a, b, c, d] of [[AE, AN, AS, AW], [NE, NN, NS, NW]]) {
    for (let i = 0; i < 4; i++) {
      pairs.push([a[i], c[i]], [d[i], a[i]], [b[i], d[i]], [c[i], b[i]])
    }
  }
  // 17th game, inter-conference same place: 16
  for (const [a, b] of [[AE, NN], [AN, NS], [AS, NW], [AW, NE]]) for (let i = 0; i < 4; i++) pairs.push(i % 2 ? [a[i], b[i]] : [b[i], a[i]])

  // Greedy week assignment
  const busy: Record<TeamId, Set<number>> = {}
  for (const t of teams) busy[t.id] = new Set()
  const order = pairs.map((p, i) => ({ p, k: rng.next(), i })).sort((a, b) => a.k - b.k)
  const games: Game[] = []
  for (const { p: [home, away], i } of order) {
    let w = 1
    while (busy[home].has(w) || busy[away].has(w)) w++
    busy[home].add(w); busy[away].add(w)
    const date = new Date(Date.UTC(2026, 8, 10 + 7 * (w - 1), 18)).toISOString()
    const g: Game = { id: `g${i}`, week: w, date, home, away, neutral: false, status: 'scheduled' }
    if (w <= finalThrough) {
      const m = strength[home] - strength[away] + 2 + rng.normal() * 13
      const lose = 13 + Math.floor(rng.next() * 10)
      const margin = Math.max(1, Math.round(Math.abs(m)))
      g.status = 'final'
      g.homeScore = m >= 0 ? lose + margin : lose
      g.awayScore = m >= 0 ? lose : lose + margin
    }
    games.push(g)
  }
  const prior: Game[] = games.map((g) => {
    const m = strength[g.home] - strength[g.away] + 2 + rng.normal() * 13
    const margin = Math.max(1, Math.round(Math.abs(m)))
    return { ...g, id: `p${g.id}`, date: g.date.replace('2026', '2025'), status: 'final', homeScore: m >= 0 ? 20 + margin : 20, awayScore: m >= 0 ? 20 : 20 + margin, live: undefined }
  })
  return { season: 2026, fetchedAt: new Date(0).toISOString(), teams, games, priorSeasonGames: prior }
}

export function testSeason(): SeasonData {
  return loadRealSeason() ?? syntheticSeason()
}

/** Picks a winner for every non-final game (home team unless `awayWins` says otherwise). */
export function pickAll(season: SeasonData, choose: (g: Game) => Pick = (g) => ({ kind: 'winner', team: g.home })): Scenario {
  const picks: Record<string, Pick> = {}
  for (const g of season.games) if (g.status !== 'final') picks[g.id] = choose(g)
  return { picks, strength: {}, bracketPicks: {} }
}

/** Every non-final game set to a 50/50 user probability. */
export function allFiftyFifty(season: SeasonData): Scenario {
  return pickAll(season, () => ({ kind: 'prob', homeProb: 0.5 }))
}
