// STUB — owned by the data builder (keep signatures).
import type { OddsData, SeasonData } from '../engine/types'

const base = import.meta.env.BASE_URL

/** Load the build-time snapshot from public/data/season.json. */
export async function loadSeason(): Promise<SeasonData> {
  const r = await fetch(`${base}data/season.json`)
  return r.json()
}

/** Load public/data/odds.json, or null if missing. */
export async function loadOdds(): Promise<OddsData | null> {
  try { const r = await fetch(`${base}data/odds.json`); return r.ok ? r.json() : null } catch { return null }
}

/** Update finals/live games from ESPN directly (browser, CORS ok). Returns a new SeasonData. */
export async function refreshLive(season: SeasonData): Promise<SeasonData> {
  return season
}

/** Poll ESPN (60s while games are live, else every 10 min). Returns a stop function. */
export function startLivePolling(get: () => SeasonData, onUpdate: (s: SeasonData) => void): () => void {
  return () => {}
}
