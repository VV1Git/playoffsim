import type { Conference, DivisionName, TeamId } from './types'

/** Team membership by ESPN abbreviation. */
export const DIVISIONS: Record<DivisionName, TeamId[]> = {
  'AFC East': ['BUF', 'MIA', 'NE', 'NYJ'],
  'AFC North': ['BAL', 'CIN', 'CLE', 'PIT'],
  'AFC South': ['HOU', 'IND', 'JAX', 'TEN'],
  'AFC West': ['DEN', 'KC', 'LV', 'LAC'],
  'NFC East': ['DAL', 'NYG', 'PHI', 'WSH'],
  'NFC North': ['CHI', 'DET', 'GB', 'MIN'],
  'NFC South': ['ATL', 'CAR', 'NO', 'TB'],
  'NFC West': ['ARI', 'LAR', 'SF', 'SEA'],
}

export const DIVISION_OF: Record<TeamId, DivisionName> = Object.fromEntries(
  Object.entries(DIVISIONS).flatMap(([d, ts]) => ts.map((t) => [t, d as DivisionName])),
)

export const CONFERENCE_OF: Record<TeamId, Conference> = Object.fromEntries(
  Object.entries(DIVISION_OF).map(([t, d]) => [t, d.slice(0, 3) as Conference]),
)

export const ALL_TEAMS: TeamId[] = Object.values(DIVISIONS).flat()
