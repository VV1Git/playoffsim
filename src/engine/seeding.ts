// STUB — owned by the rules builder, who replaces the implementation with the full NFL
// tiebreaker procedure (keep these exported signatures; add more exports if useful).
import type { ConferenceSeeding, Conference, DivisionName, GameResult, LeagueSeeding, TeamId } from './types'
import { DIVISIONS } from './divisions'
import { computeRecords } from './standings'

export interface SeedOptions {
  /** build human-readable TiebreakStep reasons (slower). Sims pass false. Default true. */
  explain?: boolean
}

export function seedLeague(results: GameResult[], opts: SeedOptions = {}): LeagueSeeding {
  const records = computeRecords(results)
  const byPct = (a: TeamId, b: TeamId) => records[b].pct - records[a].pct || a.localeCompare(b)
  const divisions = {} as LeagueSeeding['divisions']
  for (const [d, ts] of Object.entries(DIVISIONS)) divisions[d as DivisionName] = { order: [...ts].sort(byPct), reasons: [] }
  const conf = (c: Conference): ConferenceSeeding => {
    const divs = (Object.keys(DIVISIONS) as DivisionName[]).filter((d) => d.startsWith(c))
    const winners = divs.map((d) => divisions[d].order[0]).sort(byPct)
    const rest = divs.flatMap((d) => divisions[d].order.slice(1)).sort(byPct)
    const seeds = [...winners.map((t) => ({ t, dw: true })), ...rest.slice(0, 3).map((t) => ({ t, dw: false }))]
    return { conference: c, seeds: seeds.map((s, i) => ({ seed: i + 1, team: s.t, divisionWinner: s.dw, reasons: [] })), others: rest.slice(3) }
  }
  return { AFC: conf('AFC'), NFC: conf('NFC'), divisions, records }
}
