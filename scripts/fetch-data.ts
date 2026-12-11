// Build-time data snapshot: ESPN teams + schedule/results, Kalshi game markets, Polymarket futures.
// Writes public/data/season.json and public/data/odds.json.
// Usage: npm run fetch-data
// ESPN failure => exit 1 without touching existing files. Kalshi/Polymarket failures => empty maps.
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Game, MarketGameOdds, OddsData, SeasonData, Team, TeamId } from '../src/engine/types'
import { ALL_TEAMS, DIVISIONS } from '../src/engine/divisions'
import {
  ESPN_SCOREBOARD_URL, ESPN_TEAMS_URL, compareIds, mapScoreboard, mapTeams, scoreboardUrl,
  type EspnScoreboard, type EspnTeamsResponse,
} from '../src/data/espn'
import { kalshiToEspn, teamFromText } from './team-map'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT_DIR = resolve(ROOT, 'public/data')
const WEEKS = 18
const UA = 'playoffsim-data/1.0'

// ---------------- helpers ----------------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function getJson<T>(url: string, init: RequestInit = {}, tries = 3): Promise<T> {
  let last: unknown
  for (let i = 0; i < tries; i++) {
    try {
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), 20000)
      const r = await fetch(url, {
        ...init,
        signal: ctrl.signal,
        headers: { 'User-Agent': UA, Accept: 'application/json', ...(init.headers ?? {}) },
      })
      clearTimeout(timer)
      if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`)
      return (await r.json()) as T
    } catch (e) {
      last = e
      if (i < tries - 1) await sleep(800 * (i + 1))
    }
  }
  throw last instanceof Error ? last : new Error(String(last))
}

async function writeJsonAtomic(path: string, data: unknown) {
  await mkdir(dirname(path), { recursive: true })
  const tmp = `${path}.tmp`
  await writeFile(tmp, JSON.stringify(data) + '\n', 'utf8')
  await rename(tmp, path)
}

function fail(msg: string): never {
  throw new Error(msg)
}

// ---------------- ESPN ----------------

async function fetchTeams(): Promise<Team[]> {
  const resp = await getJson<EspnTeamsResponse>(ESPN_TEAMS_URL)
  const teams = mapTeams(resp)
  const ids = new Set(teams.map((t) => t.id))
  const missing = ALL_TEAMS.filter((t) => !ids.has(t))
  if (teams.length !== 32 || missing.length) fail(`ESPN teams: got ${teams.length}, missing ${missing.join(',')}`)
  for (const t of teams) {
    if (!/^[0-9a-f]{6}$/i.test(t.color)) t.color = '333333'
    if (!/^[0-9a-f]{6}$/i.test(t.altColor)) t.altColor = 'cccccc'
  }
  const order = new Map(ALL_TEAMS.map((t, i) => [t, i]))
  return teams.sort((a, b) => order.get(a.id)! - order.get(b.id)!)
}

async function fetchCurrentYear(): Promise<number> {
  const sb = await getJson<EspnScoreboard>(ESPN_SCOREBOARD_URL)
  const y = sb.season?.year
  if (!y || y < 2000) fail('ESPN scoreboard: no season.year')
  return y
}

async function fetchSeasonGames(year: number): Promise<Game[]> {
  const weeks = Array.from({ length: WEEKS }, (_, i) => i + 1)
  const perWeek = await Promise.all(
    weeks.map(async (w) => mapScoreboard(await getJson<EspnScoreboard>(scoreboardUrl(year, w)), w)),
  )
  const byId = new Map<string, Game>()
  for (const g of perWeek.flat()) byId.set(g.id, g)
  return [...byId.values()].sort((a, b) => a.date.localeCompare(b.date) || compareIds(a.id, b.id))
}

function validateGames(games: Game[], label: string, strict: boolean): string[] {
  const warn: string[] = []
  const count: Record<TeamId, number> = Object.fromEntries(ALL_TEAMS.map((t) => [t, 0]))
  for (const g of games) {
    if (!(g.home in count) || !(g.away in count)) fail(`${label}: bad team in game ${g.id}`)
    if (g.week < 1 || g.week > WEEKS) fail(`${label}: bad week ${g.week} in game ${g.id}`)
    if (Number.isNaN(Date.parse(g.date))) fail(`${label}: bad date in game ${g.id}`)
    if (g.status === 'final' && (g.homeScore == null || g.awayScore == null)) fail(`${label}: final without score ${g.id}`)
    count[g.home]++
    count[g.away]++
  }
  if (strict) {
    if (games.length < 256) fail(`${label}: only ${games.length} games`)
    if (games.length !== 272) warn.push(`${label}: expected 272 games, got ${games.length}`)
    const off = Object.entries(count).filter(([, n]) => n !== 17)
    if (off.length) warn.push(`${label}: teams without 17 games: ${off.map(([t, n]) => `${t}=${n}`).join(' ')}`)
  }
  return warn
}

// ---------------- Kalshi ----------------

interface KalshiMarket {
  ticker: string
  event_ticker: string
  status?: string
  yes_bid_dollars?: string
  yes_ask_dollars?: string
  last_price_dollars?: string
  volume_fp?: string
  volume?: number
  yes_sub_title?: string
}

const MONTHS: Record<string, number> = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 }

/** 'KXNFLGAME-26DEC13ATLCLE' -> Date (UTC noon of that calendar day). */
function kalshiEventDate(eventTicker: string): Date | null {
  const m = /^KXNFLGAME-(\d{2})([A-Z]{3})(\d{2})/.exec(eventTicker)
  if (!m || MONTHS[m[2]] === undefined) return null
  return new Date(Date.UTC(2000 + Number(m[1]), MONTHS[m[2]], Number(m[3]), 12))
}

const num = (s: string | undefined) => {
  if (s == null || s === '') return NaN
  return Number(s)
}

/** Fair price of a single 'yes' market: mid of bid/ask, falling back to last trade. */
function marketPrice(m: KalshiMarket): number | null {
  const bid = num(m.yes_bid_dollars), ask = num(m.yes_ask_dollars), last = num(m.last_price_dollars)
  if (Number.isFinite(bid) && Number.isFinite(ask) && ask > 0 && ask >= bid && ask - bid <= 0.25) return (bid + ask) / 2
  if (Number.isFinite(last) && last > 0 && last < 1) return last
  if (Number.isFinite(bid) && Number.isFinite(ask) && ask > 0 && ask >= bid) return (bid + ask) / 2
  return null
}

async function fetchKalshiMarkets(): Promise<KalshiMarket[]> {
  const out: KalshiMarket[] = []
  let cursor = ''
  for (let page = 0; page < 20; page++) {
    const url = `https://api.elections.kalshi.com/trade-api/v2/markets?series_ticker=KXNFLGAME&status=open&limit=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`
    const r = await getJson<{ markets?: KalshiMarket[]; cursor?: string }>(url)
    out.push(...(r.markets ?? []))
    if (!r.cursor || !r.markets?.length) break
    cursor = r.cursor
  }
  return out
}

interface KalshiReport { markets: number; events: number; matched: number; unmatched: string[]; unknownCodes: string[] }

function matchKalshi(markets: KalshiMarket[], games: Game[], now: string): { odds: Record<string, MarketGameOdds>; report: KalshiReport } {
  const byEvent = new Map<string, KalshiMarket[]>()
  for (const m of markets) {
    if (!m.event_ticker?.startsWith('KXNFLGAME-')) continue
    const arr = byEvent.get(m.event_ticker) ?? []
    arr.push(m)
    byEvent.set(m.event_ticker, arr)
  }
  const odds: Record<string, MarketGameOdds> = {}
  const unmatched: string[] = []
  const unknown = new Set<string>()
  for (const [ev, ms] of byEvent) {
    const sides: { team: TeamId; p: number | null; vol: number }[] = []
    for (const m of ms) {
      const code = m.ticker.slice(m.ticker.lastIndexOf('-') + 1)
      const team = kalshiToEspn(code) ?? teamFromText(m.yes_sub_title)
      if (!team) { unknown.add(`${code} (${m.yes_sub_title ?? '?'})`); continue }
      const vol = Number.isFinite(num(m.volume_fp)) ? num(m.volume_fp) : (m.volume ?? 0)
      sides.push({ team, p: marketPrice(m), vol })
    }
    const teams = [...new Set(sides.map((s) => s.team))]
    if (teams.length !== 2) { unmatched.push(`${ev} (teams: ${teams.join(',') || 'none'})`); continue }
    const evDate = kalshiEventDate(ev)
    const candidates = games.filter((g) => g.status !== 'final' && new Set([g.home, g.away, ...teams]).size === 2)
    let best: Game | null = null, bestDiff = Infinity
    for (const g of candidates) {
      const diff = evDate ? Math.abs(Date.parse(g.date) - evDate.getTime()) : 0
      if (diff < bestDiff) { best = g; bestDiff = diff }
    }
    if (!best || bestDiff > 2.5 * 86400000) { unmatched.push(`${ev} (no ESPN game within 2 days)`); continue }
    const home = sides.find((s) => s.team === best!.home)
    const away = sides.find((s) => s.team === best!.away)
    let pHome = home?.p ?? null, pAway = away?.p ?? null
    if (pHome == null && pAway != null) pHome = 1 - pAway
    if (pAway == null && pHome != null) pAway = 1 - pHome
    if (pHome == null || pAway == null || pHome + pAway <= 0) { unmatched.push(`${ev} (no prices)`); continue }
    const homeProb = Math.min(0.999, Math.max(0.001, pHome / (pHome + pAway)))
    const volume = Math.round(sides.reduce((s, x) => s + x.vol, 0))
    odds[best.id] = { homeProb: Math.round(homeProb * 10000) / 10000, source: 'kalshi', volume, updatedAt: now }
  }
  return {
    odds,
    report: { markets: markets.length, events: byEvent.size, matched: Object.keys(odds).length, unmatched, unknownCodes: [...unknown] },
  }
}

// ---------------- Polymarket ----------------

interface PmMarket {
  question?: string
  groupItemTitle?: string
  outcomes?: string
  outcomePrices?: string
  closed?: boolean
}
interface PmEvent { slug: string; markets?: PmMarket[] }

async function fetchPmEvent(slug: string): Promise<PmEvent | null> {
  const r = await getJson<PmEvent[]>(`https://gamma-api.polymarket.com/events?slug=${encodeURIComponent(slug)}`, {
    headers: { 'Accept-Encoding': 'gzip' },
  })
  return Array.isArray(r) && r.length ? r[0] : null
}

function yesPrice(m: PmMarket): number | null {
  try {
    const outcomes = JSON.parse(m.outcomes ?? '["Yes","No"]') as string[]
    const prices = (JSON.parse(m.outcomePrices ?? 'null') as string[] | null) ?? null
    if (!prices) return null
    const i = Math.max(0, outcomes.findIndex((o) => /^yes$/i.test(o)))
    const p = Number(prices[i])
    return Number.isFinite(p) && p >= 0 && p <= 1 ? p : null
  } catch {
    return null
  }
}

function pmTeamPrices(ev: PmEvent | null, allowed: TeamId[]): Record<TeamId, number> {
  const out: Record<TeamId, number> = {}
  for (const m of ev?.markets ?? []) {
    const team = teamFromText(m.groupItemTitle) ?? teamFromText(m.question)
    if (!team || !allowed.includes(team)) continue
    const p = yesPrice(m)
    if (p != null) out[team] = Math.round(p * 10000) / 10000
  }
  return out
}

async function fetchPolymarket(): Promise<OddsData['polymarket'] & { errors: string[] }> {
  const errors: string[] = []
  let makePlayoffs: Record<TeamId, number> = {}
  const division: Record<TeamId, number> = {}
  try {
    makePlayoffs = pmTeamPrices(await fetchPmEvent('nfl-team-to-make-postseason'), ALL_TEAMS)
  } catch (e) {
    errors.push(`make-playoffs: ${(e as Error).message}`)
  }
  await Promise.all(
    Object.entries(DIVISIONS).map(async ([div, teams]) => {
      const slug = `pro-football-${div.toLowerCase().replace(' ', '-')}-champion`
      try {
        Object.assign(division, pmTeamPrices(await fetchPmEvent(slug), teams))
      } catch (e) {
        errors.push(`${slug}: ${(e as Error).message}`)
      }
    }),
  )
  return { makePlayoffs, division, errors }
}

// ---------------- main ----------------

async function main() {
  const t0 = Date.now()
  const now = new Date().toISOString()

  // ESPN (required)
  let season: SeasonData
  try {
    const [teams, year] = await Promise.all([fetchTeams(), fetchCurrentYear()])
    const [games, prior] = await Promise.all([fetchSeasonGames(year), fetchSeasonGames(year - 1)])
    const warnings = validateGames(games, `${year}`, true)
    const priorFinal = prior.filter((g) => g.status === 'final')
    validateGames(priorFinal, `${year - 1}`, false)
    if (priorFinal.length < 200) warnings.push(`${year - 1}: only ${priorFinal.length} final games`)
    for (const w of warnings) console.warn(`WARN ${w}`)
    // Strip live-only fields from the prior season.
    const priorClean = priorFinal.map(({ live: _l, espnSpread: _s, ...g }) => g)
    season = { season: year, fetchedAt: now, teams, games, priorSeasonGames: priorClean }
  } catch (e) {
    console.error(`ESPN fetch failed, existing files left untouched: ${(e as Error).message}`)
    process.exit(1)
  }

  // Kalshi (optional)
  let kalshiOdds: Record<string, MarketGameOdds> = {}
  let report: KalshiReport | null = null
  try {
    const markets = await fetchKalshiMarkets()
    const r = matchKalshi(markets, season.games, now)
    kalshiOdds = r.odds
    report = r.report
  } catch (e) {
    console.warn(`WARN Kalshi failed: ${(e as Error).message}`)
  }

  // Polymarket (optional)
  const pm = await fetchPolymarket()
  for (const err of pm.errors) console.warn(`WARN Polymarket ${err}`)

  const odds: OddsData = {
    fetchedAt: now,
    games: kalshiOdds,
    polymarket: { makePlayoffs: pm.makePlayoffs, division: pm.division },
  }

  await writeJsonAtomic(resolve(OUT_DIR, 'season.json'), season)
  await writeJsonAtomic(resolve(OUT_DIR, 'odds.json'), odds)

  const finals = season.games.filter((g) => g.status === 'final').length
  const live = season.games.filter((g) => g.status === 'live').length
  const withSpread = season.games.filter((g) => g.espnSpread !== undefined).length
  console.log(`Season ${season.season}: ${season.games.length} games (${finals} final, ${live} live), ${season.teams.length} teams, ${withSpread} ESPN spreads`)
  console.log(`Prior season ${season.season - 1}: ${season.priorSeasonGames.length} final games`)
  if (report) {
    console.log(`Kalshi: ${report.markets} markets in ${report.events} events, matched ${report.matched} games`)
    for (const u of report.unmatched) console.warn(`WARN Kalshi unmatched: ${u}`)
    for (const u of report.unknownCodes) console.warn(`WARN Kalshi unknown team code: ${u}`)
  }
  console.log(`Polymarket: makePlayoffs ${Object.keys(pm.makePlayoffs).length}/32, division ${Object.keys(pm.division).length}/32`)
  console.log(`Wrote ${resolve(OUT_DIR, 'season.json')} and odds.json in ${((Date.now() - t0) / 1000).toFixed(1)}s`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
