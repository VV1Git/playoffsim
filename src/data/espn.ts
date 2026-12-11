// ESPN JSON -> app types. Shared by scripts/fetch-data.ts (Node) and src/data/load.ts (browser).
// Pure functions only: no fetch, no import.meta, no DOM.
import type { Game, GameStatus, LiveInfo, Team, TeamId } from '../engine/types'
import { CONFERENCE_OF, DIVISION_OF } from '../engine/divisions'

export const ESPN_SITE = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl'
export const ESPN_TEAMS_URL = `${ESPN_SITE}/teams`
export const ESPN_SCOREBOARD_URL = `${ESPN_SITE}/scoreboard`

/** Regular-season scoreboard for one week of a season year. */
export function scoreboardUrl(year: number, week: number): string {
  return `${ESPN_SCOREBOARD_URL}?seasontype=2&week=${week}&dates=${year}`
}

export function summaryUrl(eventId: string): string {
  return `${ESPN_SITE}/summary?event=${eventId}`
}

/** Some ESPN feeds have used legacy codes; normalise to the abbreviations in divisions.ts. */
const ESPN_ALIASES: Record<string, TeamId> = { WAS: 'WSH', JAC: 'JAX', LA: 'LAR', OAK: 'LV', SD: 'LAC', STL: 'LAR' }

export function normTeamId(abbr: string | undefined | null): TeamId | null {
  if (!abbr) return null
  const a = abbr.toUpperCase()
  const id = ESPN_ALIASES[a] ?? a
  return DIVISION_OF[id] ? id : null
}

// ---------- loose raw shapes (only the fields we read) ----------

export interface EspnLogo { href: string; rel?: string[] }
export interface EspnTeamRaw {
  id: string
  abbreviation: string
  location?: string
  name?: string
  displayName?: string
  color?: string
  alternateColor?: string
  logos?: EspnLogo[]
  logo?: string
}
export interface EspnTeamsResponse { sports?: { leagues?: { teams?: { team: EspnTeamRaw }[] }[] }[] }

export interface EspnStatus {
  period?: number
  displayClock?: string
  type?: { state?: string; completed?: boolean; name?: string; shortDetail?: string; detail?: string }
}
export interface EspnCompetitor {
  homeAway: 'home' | 'away'
  score?: string
  team: { id?: string; abbreviation: string }
}
export interface EspnOdds {
  details?: string
  spread?: number
  homeTeamOdds?: { favorite?: boolean; team?: { abbreviation?: string } }
  awayTeamOdds?: { favorite?: boolean; team?: { abbreviation?: string } }
}
export interface EspnCompetition {
  date?: string
  neutralSite?: boolean
  competitors: EspnCompetitor[]
  odds?: EspnOdds[]
  status?: EspnStatus
}
export interface EspnEvent {
  id: string
  date: string
  week?: { number?: number }
  season?: { year?: number; type?: number }
  status?: EspnStatus
  competitions: EspnCompetition[]
}
export interface EspnScoreboard {
  season?: { year?: number; type?: number }
  week?: { number?: number }
  events?: EspnEvent[]
}

// ---------- teams ----------

function pickLogo(logos: EspnLogo[] | undefined, dark: boolean, abbr: string): string {
  const l = logos?.find((x) => {
    const rel = x.rel ?? []
    return rel.includes('scoreboard') && rel.includes('dark') === dark
  })
  if (l) return l.href
  return `https://a.espncdn.com/i/teamlogos/nfl/${dark ? '500-dark' : '500'}/scoreboard/${abbr.toLowerCase()}.png`
}

export function mapTeam(raw: EspnTeamRaw): Team | null {
  const id = normTeamId(raw.abbreviation)
  if (!id) return null
  return {
    id,
    espnId: String(raw.id),
    location: raw.location ?? '',
    name: raw.name ?? '',
    displayName: raw.displayName ?? `${raw.location ?? ''} ${raw.name ?? ''}`.trim(),
    conference: CONFERENCE_OF[id],
    division: DIVISION_OF[id],
    color: (raw.color ?? '333333').replace('#', ''),
    altColor: (raw.alternateColor ?? 'cccccc').replace('#', ''),
    logo: pickLogo(raw.logos, false, raw.abbreviation),
    logoDark: pickLogo(raw.logos, true, raw.abbreviation),
  }
}

export function mapTeams(resp: EspnTeamsResponse): Team[] {
  const raws = resp.sports?.[0]?.leagues?.[0]?.teams ?? []
  return raws.map((t) => mapTeam(t.team)).filter((t): t is Team => t !== null)
}

// ---------- games ----------

export function mapStatus(st: EspnStatus | undefined): GameStatus {
  const state = st?.type?.state
  if (state === 'in') return 'live'
  if (state === 'post' && st?.type?.completed !== false) return 'final'
  return 'scheduled' // pre, postponed, delayed, canceled
}

/**
 * Home team's spread (negative = home favoured) from ESPN pregame odds.
 * Parsed from `details` ("KC -2.5", "EVEN"); cross-checked with the favorite flags; falls back to `spread`.
 */
export function homeSpreadFromOdds(odds: EspnOdds | undefined, home: TeamId, away: TeamId): number | undefined {
  if (!odds) return undefined
  const d = odds.details?.trim()
  if (d) {
    if (/^(even|pk|pick)/i.test(d)) return 0
    const m = /^([A-Za-z]{2,4})\s+([+-]?\d+(?:\.\d+)?)$/.exec(d)
    if (m) {
      const team = normTeamId(m[1])
      const line = Number(m[2]) // the named team's line, e.g. -2.5
      if (team === home) return line
      if (team === away) return -line
    }
  }
  if (typeof odds.spread === 'number' && Number.isFinite(odds.spread)) {
    // ESPN's `spread` is the home line. Sanity check against favorite flags when present.
    const homeFav = odds.homeTeamOdds?.favorite
    const awayFav = odds.awayTeamOdds?.favorite
    const s = odds.spread
    if (homeFav === true && s > 0) return -s
    if (awayFav === true && s < 0) return -s
    return s
  }
  return undefined
}

function liveInfo(st: EspnStatus | undefined): LiveInfo {
  return {
    period: st?.period ?? 0,
    clock: st?.displayClock ?? '',
    detail: st?.type?.shortDetail ?? st?.type?.detail ?? '',
  }
}

/** Map one scoreboard event to a Game, or null if it is not a valid NFL-vs-NFL game. */
export function mapEvent(ev: EspnEvent, week: number): Game | null {
  const c = ev.competitions?.[0]
  if (!c) return null
  const hc = c.competitors.find((x) => x.homeAway === 'home')
  const ac = c.competitors.find((x) => x.homeAway === 'away')
  const home = normTeamId(hc?.team.abbreviation)
  const away = normTeamId(ac?.team.abbreviation)
  if (!home || !away || home === away) return null
  const st = ev.status ?? c.status
  const status = mapStatus(st)
  const g: Game = {
    id: String(ev.id),
    week: week > 0 ? week : (ev.week?.number ?? 0),
    date: new Date(ev.date ?? c.date).toISOString(),
    home,
    away,
    neutral: !!c.neutralSite,
    status,
  }
  if (status !== 'scheduled') {
    const hs = Number(hc?.score), as = Number(ac?.score)
    if (Number.isFinite(hs) && Number.isFinite(as)) { g.homeScore = hs; g.awayScore = as }
    else if (status === 'final') g.status = 'scheduled' // final without scores: treat as not played
  }
  if (g.status === 'live') g.live = liveInfo(st)
  const spread = homeSpreadFromOdds(c.odds?.[0], home, away)
  if (spread !== undefined) g.espnSpread = spread
  return g
}

export function mapScoreboard(sb: EspnScoreboard, week: number): Game[] {
  return (sb.events ?? []).map((e) => mapEvent(e, week)).filter((g): g is Game => g !== null)
}

/** Last in-game home win probability (0..1) from a `summary?event=` response, if any. */
export function lastHomeWinProb(summary: unknown): number | undefined {
  const wp = (summary as { winprobability?: { homeWinPercentage?: number }[] } | null)?.winprobability
  if (!Array.isArray(wp) || wp.length === 0) return undefined
  const v = wp[wp.length - 1]?.homeWinPercentage
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : undefined
}

/** Numeric-aware id comparison (ESPN ids are digit strings). */
export function compareIds(a: string, b: string): number {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)
}
