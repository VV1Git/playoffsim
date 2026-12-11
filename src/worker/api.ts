// Contract between the UI and the simulation Web Worker (exposed with Comlink).
// The UI imports `getSimWorker()` from './client' (owned by the engine/sim builder).
import type { ClinchResult, LeagueSeeding, Scenario, SeasonData, OddsData, SimInput, SimOutput } from '../engine/types'

export interface SimWorkerApi {
  /** Run the Monte Carlo. onProgress receives 0..1. Must not block the UI thread. */
  simulate(input: SimInput, onProgress?: (fraction: number) => void): Promise<SimOutput>
  /**
   * Deterministic standings/seeding for the "picked + real results" games, filling every
   * undecided game with its most likely outcome is NOT done here: this only uses decided games
   * (finals, overrides, winner/tie/score picks). Used for the standings table.
   */
  currentStandings(season: SeasonData, scenario: Scenario): Promise<LeagueSeeding>
  /** Clinch / elimination tags given decided games. Exact where provable within a time budget. */
  clinch(season: SeasonData, odds: OddsData | null, scenario: Scenario, sim: SimOutput | null): Promise<ClinchResult[]>
}
