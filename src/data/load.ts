// Snapshot loading + live ESPN refresh in the browser.
import type { Game, OddsData, SeasonData } from '../engine/types'
import {
  ESPN_SCOREBOARD_URL, lastHomeWinProb, mapScoreboard, scoreboardUrl, summaryUrl, type EspnScoreboard,
} from './espn'

const base: string = import.meta.env?.BASE_URL ?? '/'

/** Load the build-time snapshot from public/data/season.json. Throws if missing or malformed. */
export async function loadSeason(): Promise<SeasonData> {
  const r = await fetch(`${base}data/season.json`, { cache: 'no-cache' })
  if (!r.ok) throw new Error(`Could not load season data (HTTP ${r.status})`)
  const s = (await r.json()) as SeasonData
  if (!s || !Array.isArray(s.games) || !Array.isArray(s.teams)) throw new Error('Season data is malformed')
  s.priorSeasonGames ??= []
  return s
}

/** Load public/data/odds.json, or null if missing. */
export async function loadOdds(): Promise<OddsData | null> {
  try {
    const r = await fetch(`${base}data/odds.json`, { cache: 'no-cache' })
    if (!r.ok) return null
    const o = (await r.json()) as OddsData
    if (!o || typeof o.games !== 'object') return null
    o.polymarket ??= { makePlayoffs: {}, division: {} }
    return o
  } catch {
    return null
  }
}

let lastRefresh: string | null = null
/** ISO time of the last successful live refresh from ESPN, or null if none yet. */
export function lastLiveRefreshAt(): string | null {
  return lastRefresh
}

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: 'no-store' })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return (await r.json()) as T
}

function sameGame(a: Game, b: Game): boolean {
  return (
    a.status === b.status &&
    a.homeScore === b.homeScore &&
    a.awayScore === b.awayScore &&
    a.date === b.date &&
    a.espnSpread === b.espnSpread &&
    a.live?.period === b.live?.period &&
    a.live?.clock === b.live?.clock &&
    a.live?.detail === b.live?.detail &&
    a.live?.homeWinProb === b.live?.homeWinProb
  )
}

/** Merge a freshly fetched ESPN game into the snapshot game (never downgrade a final). */
function mergeGame(old: Game, fresh: Game): Game {
  if (old.status === 'final' && fresh.status !== 'final') return old
  const g: Game = { ...old, status: fresh.status, date: fresh.date }
  if (fresh.espnSpread !== undefined) g.espnSpread = fresh.espnSpread
  if (fresh.status === 'scheduled') {
    delete g.homeScore
    delete g.awayScore
    delete g.live
  } else {
    g.homeScore = fresh.homeScore
    g.awayScore = fresh.awayScore
    if (fresh.status === 'live') g.live = { ...fresh.live!, homeWinProb: old.live?.homeWinProb }
    else delete g.live
  }
  return g
}

/**
 * Update finals/live games from ESPN directly (browser, CORS ok). Fetches the current week plus
 * every snapshot week that has non-final games whose kickoff is in the past. Live games also get
 * ESPN's in-game win probability. Returns the same object if nothing changed, else a new SeasonData.
 */
export async function refreshLive(season: SeasonData): Promise<SeasonData> {
  const now = Date.now()
  const fetched: Game[] = []
  const fetchedWeeks = new Set<number>()

  // Current week (ESPN default scoreboard), only if it is this regular season.
  try {
    const sb = await getJson<EspnScoreboard>(ESPN_SCOREBOARD_URL)
    if (sb.season?.year === season.season && (sb.season?.type ?? 2) === 2) {
      const w = sb.week?.number ?? 0
      if (w >= 1 && w <= 18) {
        fetched.push(...mapScoreboard(sb, w))
        fetchedWeeks.add(w)
      }
    }
  } catch {
    /* fall through to per-week fetches */
  }

  const staleWeeks = new Set<number>()
  for (const g of season.games) if (g.status !== 'final' && Date.parse(g.date) <= now) staleWeeks.add(g.week)
  await Promise.all(
    [...staleWeeks].filter((w) => !fetchedWeeks.has(w)).map(async (w) => {
      try {
        fetched.push(...mapScoreboard(await getJson<EspnScoreboard>(scoreboardUrl(season.season, w)), w))
        fetchedWeeks.add(w)
      } catch {
        /* ignore this week */
      }
    }),
  )
  if (fetchedWeeks.size === 0) return season

  const freshById = new Map(fetched.map((g) => [g.id, g]))
  let changed = false
  const games = season.games.map((old) => {
    const fresh = freshById.get(old.id)
    if (!fresh) return old
    const merged = mergeGame(old, fresh)
    return merged
  })

  // In-game win probability for live games.
  await Promise.all(
    games.map(async (g, i) => {
      if (g.status !== 'live' || !g.live) return
      try {
        const p = lastHomeWinProb(await getJson<unknown>(summaryUrl(g.id)))
        if (p !== undefined) games[i] = { ...g, live: { ...g.live, homeWinProb: p } }
      } catch {
        /* keep previous value */
      }
    }),
  )

  for (let i = 0; i < games.length; i++) if (!sameGame(games[i], season.games[i])) { changed = true; break }
  lastRefresh = new Date().toISOString()
  return changed ? { ...season, games } : season
}

const FAST_MS = 60_000
const SLOW_MS = 10 * 60_000
const SOON_MS = 15 * 60_000

/** True when any game is live or kicks off within 15 minutes (or should have started already). */
export function needsFastPolling(season: SeasonData, now = Date.now()): boolean {
  return season.games.some((g) => {
    if (g.status === 'live') return true
    if (g.status !== 'scheduled') return false
    const t = Date.parse(g.date)
    return t - now <= SOON_MS && now - t <= 6 * 3600_000
  })
}

/**
 * Poll ESPN: every 60s while a game is live or kicks off within 15 min, else every 10 min.
 * Runs a first refresh immediately. Skips fetching while the tab is hidden and refreshes as soon
 * as it becomes visible again. Network errors are swallowed. Returns a stop function.
 */
export function startLivePolling(get: () => SeasonData, onUpdate: (s: SeasonData) => void): () => void {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let running = false

  const schedule = () => {
    if (stopped) return
    clearTimeout(timer)
    timer = setTimeout(tick, needsFastPolling(get()) ? FAST_MS : SLOW_MS)
  }

  const tick = async () => {
    if (stopped || running) return
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden'
    if (!hidden) {
      running = true
      try {
        const cur = get()
        const next = await refreshLive(cur)
        if (!stopped && next !== cur) onUpdate(next)
      } catch {
        /* swallow */
      } finally {
        running = false
      }
    }
    schedule()
  }

  const onVisible = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      clearTimeout(timer)
      void tick()
    }
  }
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)

  void tick()
  return () => {
    stopped = true
    clearTimeout(timer)
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible)
  }
}
