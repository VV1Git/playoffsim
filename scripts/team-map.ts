// Code / name mapping between Kalshi, Polymarket and ESPN (TeamId = ESPN abbreviation).
import type { TeamId } from '../src/engine/types'
import { ALL_TEAMS } from '../src/engine/divisions'

/**
 * Kalshi KXNFLGAME codes that differ from ESPN. Verified against the full open-market list
 * (Dec 2026): Kalshi uses JAC and WAS; LA/LAR both seen historically for the Rams.
 */
export const KALSHI_TO_ESPN: Record<string, TeamId> = {
  JAC: 'JAX',
  WAS: 'WSH',
  LA: 'LAR',
  LAR: 'LAR',
  LAC: 'LAC',
  LV: 'LV',
  OAK: 'LV',
  SD: 'LAC',
}

export function kalshiToEspn(code: string | undefined | null): TeamId | null {
  if (!code) return null
  const c = code.toUpperCase()
  const id = KALSHI_TO_ESPN[c] ?? c
  return ALL_TEAMS.includes(id) ? id : null
}

/** Full names, nicknames and city names used by Polymarket / Kalshi subtitles. */
export const TEAM_NAMES: Record<TeamId, { full: string; nick: string; city: string }> = {
  ARI: { full: 'Arizona Cardinals', nick: 'Cardinals', city: 'Arizona' },
  ATL: { full: 'Atlanta Falcons', nick: 'Falcons', city: 'Atlanta' },
  BAL: { full: 'Baltimore Ravens', nick: 'Ravens', city: 'Baltimore' },
  BUF: { full: 'Buffalo Bills', nick: 'Bills', city: 'Buffalo' },
  CAR: { full: 'Carolina Panthers', nick: 'Panthers', city: 'Carolina' },
  CHI: { full: 'Chicago Bears', nick: 'Bears', city: 'Chicago' },
  CIN: { full: 'Cincinnati Bengals', nick: 'Bengals', city: 'Cincinnati' },
  CLE: { full: 'Cleveland Browns', nick: 'Browns', city: 'Cleveland' },
  DAL: { full: 'Dallas Cowboys', nick: 'Cowboys', city: 'Dallas' },
  DEN: { full: 'Denver Broncos', nick: 'Broncos', city: 'Denver' },
  DET: { full: 'Detroit Lions', nick: 'Lions', city: 'Detroit' },
  GB: { full: 'Green Bay Packers', nick: 'Packers', city: 'Green Bay' },
  HOU: { full: 'Houston Texans', nick: 'Texans', city: 'Houston' },
  IND: { full: 'Indianapolis Colts', nick: 'Colts', city: 'Indianapolis' },
  JAX: { full: 'Jacksonville Jaguars', nick: 'Jaguars', city: 'Jacksonville' },
  KC: { full: 'Kansas City Chiefs', nick: 'Chiefs', city: 'Kansas City' },
  LV: { full: 'Las Vegas Raiders', nick: 'Raiders', city: 'Las Vegas' },
  LAC: { full: 'Los Angeles Chargers', nick: 'Chargers', city: 'Los Angeles C' },
  LAR: { full: 'Los Angeles Rams', nick: 'Rams', city: 'Los Angeles R' },
  MIA: { full: 'Miami Dolphins', nick: 'Dolphins', city: 'Miami' },
  MIN: { full: 'Minnesota Vikings', nick: 'Vikings', city: 'Minnesota' },
  NE: { full: 'New England Patriots', nick: 'Patriots', city: 'New England' },
  NO: { full: 'New Orleans Saints', nick: 'Saints', city: 'New Orleans' },
  NYG: { full: 'New York Giants', nick: 'Giants', city: 'New York G' },
  NYJ: { full: 'New York Jets', nick: 'Jets', city: 'New York J' },
  PHI: { full: 'Philadelphia Eagles', nick: 'Eagles', city: 'Philadelphia' },
  PIT: { full: 'Pittsburgh Steelers', nick: 'Steelers', city: 'Pittsburgh' },
  SF: { full: 'San Francisco 49ers', nick: '49ers', city: 'San Francisco' },
  SEA: { full: 'Seattle Seahawks', nick: 'Seahawks', city: 'Seattle' },
  TB: { full: 'Tampa Bay Buccaneers', nick: 'Buccaneers', city: 'Tampa Bay' },
  TEN: { full: 'Tennessee Titans', nick: 'Titans', city: 'Tennessee' },
  WSH: { full: 'Washington Commanders', nick: 'Commanders', city: 'Washington' },
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()

/**
 * Find the single team named in free text like "Will the Buffalo Bills make the playoffs?",
 * "Buffalo Bills", "Bills" or a Kalshi subtitle "Los Angeles R". Returns null if zero or
 * several teams match.
 */
export function teamFromText(text: string | undefined | null): TeamId | null {
  if (!text) return null
  const t = ` ${norm(text)} `
  // 1) full names, 2) nicknames (unique across the league), 3) exact city subtitle.
  const byFull = ALL_TEAMS.filter((id) => t.includes(` ${norm(TEAM_NAMES[id].full)} `))
  if (byFull.length === 1) return byFull[0]
  const byNick = ALL_TEAMS.filter((id) => t.includes(` ${norm(TEAM_NAMES[id].nick)} `))
  if (byNick.length === 1) return byNick[0]
  const exactCity = ALL_TEAMS.filter((id) => norm(TEAM_NAMES[id].city) === norm(text))
  if (exactCity.length === 1) return exactCity[0]
  const legacy: Record<string, TeamId> = { redskins: 'WSH', 'football team': 'WSH', 'oakland raiders': 'LV', 'san diego chargers': 'LAC' }
  for (const [k, v] of Object.entries(legacy)) if (t.includes(` ${k} `)) return v
  return null
}
