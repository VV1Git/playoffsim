// STUB — owned by the clinch builder, who replaces it with the exact solver (keep the signature).
import type { ClinchResult, Scenario, SeasonData, SimOutput } from './types'
import { ALL_TEAMS } from './divisions'

export interface ClinchOptions { budgetMsPerTeam?: number }

export function computeClinch(season: SeasonData, scenario: Scenario, sim: SimOutput | null, opts: ClinchOptions = {}): ClinchResult[] {
  return ALL_TEAMS.map((team) => {
    const r = sim?.teams[team]
    let tag: ClinchResult['tag'] = null
    if (r) {
      if (r.pBye >= 1) tag = 'z'
      else if (r.pDivision >= 1) tag = 'y'
      else if (r.pPlayoffs >= 1) tag = 'x'
      else if (r.pPlayoffs <= 0) tag = 'e'
    }
    return { team, tag, exact: false }
  })
}
