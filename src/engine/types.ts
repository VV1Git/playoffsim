// Shared contracts for the whole app. Changing a type here affects every module:
// add fields freely, but do not rename or remove existing ones.

export type Conference = 'AFC' | 'NFC'
/** ESPN abbreviation, e.g. 'KC', 'JAX', 'LAR', 'WSH', 'LV'. */
export type TeamId = string
export type DivisionName =
  | 'AFC East' | 'AFC North' | 'AFC South' | 'AFC West'
  | 'NFC East' | 'NFC North' | 'NFC South' | 'NFC West'

export interface Team {
  id: TeamId
  espnId: string
  location: string // "Kansas City"
  name: string // "Chiefs"
  displayName: string // "Kansas City Chiefs"
  conference: Conference
  division: DivisionName
  color: string // hex without '#'
  altColor: string
  logo: string // URL
  logoDark: string // URL
}

export type GameStatus = 'final' | 'live' | 'scheduled'

export interface LiveInfo {
  period: number
  clock: string // "7:42"
  detail: string // "Q3 7:42"
  /** ESPN in-game home win probability, 0..1, if available */
  homeWinProb?: number
}

export interface Game {
  id: string // ESPN event id
  week: number // 1..18 regular season
  date: string // ISO kickoff
  home: TeamId
  away: TeamId
  neutral: boolean
  status: GameStatus
  homeScore?: number // present when final or live
  awayScore?: number
  live?: LiveInfo
  /** ESPN pregame spread for the home team (negative = home favored), if available */
  espnSpread?: number
}

export interface SeasonData {
  season: number // 2026
  fetchedAt: string // ISO
  teams: Team[]
  games: Game[] // all 272 regular season games
  /** Final games of the previous regular season (for Elo priors). */
  priorSeasonGames: Game[]
}

export interface MarketGameOdds {
  /** de-vigged probability the HOME team wins, 0..1 */
  homeProb: number
  source: 'kalshi'
  volume?: number
  updatedAt: string
}

export interface OddsData {
  fetchedAt: string
  /** keyed by Game.id */
  games: Record<string, MarketGameOdds>
  polymarket: {
    /** P(team makes postseason) by TeamId */
    makePlayoffs: Record<TeamId, number>
    /** P(team wins its division) by TeamId */
    division: Record<TeamId, number>
  }
}

/** A user decision for a single game. Undefined = not decided (simulated). */
export type Pick =
  | { kind: 'winner'; team: TeamId }
  | { kind: 'tie' }
  | { kind: 'score'; home: number; away: number }
  | { kind: 'prob'; homeProb: number } // user-entered odds; still simulated

/** Bracket slot ids: `${conf}-WC-${higherSeed}` (e.g. 'AFC-WC-2'), `${conf}-DIV-1`, `${conf}-DIV-2`, `${conf}-CONF`, 'SB'. Value = picked winner. */
export type BracketSlot = string

export interface Scenario {
  /** keyed by Game.id. For final games this is an override of the real result. */
  picks: Record<string, Pick>
  /** Elo adjustment per team (rating points, +/-), from the team-strength sliders */
  strength: Record<TeamId, number>
  bracketPicks: Record<BracketSlot, TeamId>
}

/** A fully resolved game result fed to the rules engine. */
export interface GameResult {
  gameId: string
  week: number
  home: TeamId
  away: TeamId
  homeScore: number
  awayScore: number
  /** true when the score was generated (picked winner without score, or simulated), not real/typed */
  generatedScore?: boolean
}

export interface TeamRecord {
  team: TeamId
  w: number; l: number; t: number
  pct: number // (w + t/2) / games
  pf: number; pa: number
  divW: number; divL: number; divT: number
  confW: number; confL: number; confT: number
  homeW: number; homeL: number; homeT: number
  awayW: number; awayL: number; awayT: number
  streak: string // "W3"
}

export interface TiebreakStep {
  /** short rule name, e.g. 'Head-to-head', 'Division record', 'Strength of victory', 'Coin toss' */
  rule: string
  /** teams that were tied at this step */
  teams: TeamId[]
  /** team(s) that came out ahead at this step */
  winner: TeamId
  /** human-readable one-liner, e.g. "BUF 2-0 vs MIA" */
  detail: string
  /** true if a points-based step decided it and generated scores were involved */
  usedGeneratedPoints?: boolean
}

export interface Seed {
  seed: number // 1..7
  team: TeamId
  divisionWinner: boolean
  /** tiebreak steps that placed this team at this seed (empty if no tie) */
  reasons: TiebreakStep[]
}

export interface ConferenceSeeding {
  conference: Conference
  seeds: Seed[] // length 7, seed 1..7
  /** non-playoff teams in conference order (8th..16th) */
  others: TeamId[]
}

export interface LeagueSeeding {
  AFC: ConferenceSeeding
  NFC: ConferenceSeeding
  /** each division's teams in finishing order, with tiebreak reasons */
  divisions: Record<DivisionName, { order: TeamId[]; reasons: TiebreakStep[] }>
  records: Record<TeamId, TeamRecord>
}

// ---------- Simulation contracts ----------

export interface SimInput {
  season: SeasonData
  odds: OddsData | null
  scenario: Scenario
  iterations: number // default 20000
  seed?: number // RNG seed for reproducibility
}

export type ProbSource = 'user' | 'live' | 'market' | 'elo'

export interface GameProb {
  gameId: string
  homeProb: number
  source: ProbSource
  /** expected home margin in points (positive = home favored) */
  homeSpread: number
}

export interface TeamSimResult {
  team: TeamId
  meanWins: number
  pPlayoffs: number
  pDivision: number
  pBye: number // #1 seed
  /** pSeed[k] = P(seed k+1), k=0..6 */
  pSeed: number[]
  pWinWildCard: number // reaches divisional round (incl. bye)
  pWinDivisional: number // reaches conference championship
  pWinConference: number // reaches Super Bowl
  pWinSuperBowl: number
  pFirstPick: number
  meanDraftPick: number
}

export interface LeverageRow {
  gameId: string
  /** P(target | home wins) - P(target | away wins), in probability points */
  swing: number
  rootFor: TeamId
  pIfHome: number
  pIfAway: number
}

export interface ProjectedSeed {
  seed: number
  team: TeamId
  prob: number // P(this team holds this seed)
}

export interface SimOutput {
  iterations: number
  teams: Record<TeamId, TeamSimResult>
  gameProbs: Record<string, GameProb>
  /** projected (predicted) picture from the sims; see plan §4 */
  projected: { AFC: ProjectedSeed[]; NFC: ProjectedSeed[] }
  /** deterministic seeding when every regular season game is decided; else null */
  exact: LeagueSeeding | null
  /** expected Elo rating per team after scenario-fixed games (for display) */
  ratings: Record<TeamId, number>
  /** projected draft order, pick 1..32 */
  projectedDraft: { pick: number; team: TeamId; pFirst: number }[]
  /**
   * Leverage per team for 'playoffs' (computed from the same sims). Keyed by TeamId.
   * Only undecided games are included, sorted by |swing| desc, top 12.
   */
  leverage: Record<TeamId, LeverageRow[]>
  elapsedMs: number
}

export type ClinchTag = 'z' | 'y' | 'x' | 'e' | null
export interface ClinchResult {
  team: TeamId
  /** best clinched status: z = #1 seed, y = division, x = playoff berth; e = eliminated */
  tag: ClinchTag
  /** true if proven exactly; false if inferred from 100%/0% of sims (shown with '~') */
  exact: boolean
}

// ---------- Bracket contract (built by engine/playoffs.ts, drawn by the UI) ----------

export type PlayoffRound = 'WC' | 'DIV' | 'CONF' | 'SB'

/**
 * Slot ids: WC: `${conf}-WC-2` (2v7), `${conf}-WC-3` (3v6), `${conf}-WC-4` (4v5);
 * DIV: `${conf}-DIV-1` (#1 vs lowest remaining seed), `${conf}-DIV-2` (other two);
 * CONF: `${conf}-CONF`; Super Bowl: 'SB'.
 */
export interface BracketGame {
  slot: BracketSlot
  round: PlayoffRound
  conference: Conference | null // null for SB
  home?: TeamId // higher seed (SB: AFC team listed as home for display only; neutral site)
  away?: TeamId
  homeSeed?: number
  awaySeed?: number
  /** P(home wins) if both teams known */
  homeProb?: number
  /** user pick for this slot, if any and still valid for this matchup */
  winner?: TeamId
}
