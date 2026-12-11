// Standings tables for the rules engine.
//
// Everything is indexed by a small integer team index (0..31, ALL_TEAMS order) and stored in
// typed arrays that are reused between calls, so building the tables for a full season does no
// per-call allocation. `computeRecords` builds the public TeamRecord objects on top of them.
import type { GameResult, TeamId, TeamRecord } from './types'
import { ALL_TEAMS, CONFERENCE_OF, DIVISIONS, DIVISION_OF } from './divisions'

/** Number of teams. */
export const N = ALL_TEAMS.length
/** Team id by index. */
export const TEAM_IDS: readonly TeamId[] = ALL_TEAMS
/** Index by team id. */
export const TEAM_INDEX: ReadonlyMap<TeamId, number> = new Map(ALL_TEAMS.map((t, i) => [t, i]))
const DIV_NAMES = Object.keys(DIVISIONS)
/** Division index (0..7, DIVISIONS order) per team index. */
export const DIV_IDX = Int8Array.from(ALL_TEAMS, (t) => DIV_NAMES.indexOf(DIVISION_OF[t]))
/** Conference per team index: 0 = AFC, 1 = NFC. */
export const CONF_IDX = Int8Array.from(ALL_TEAMS, (t) => (CONFERENCE_OF[t] === 'AFC' ? 0 : 1))
/** Team indices per division index. */
export const DIV_TEAMS: readonly number[][] = DIV_NAMES.map((d) => ALL_TEAMS.flatMap((t, i) => (DIVISION_OF[t] === d ? [i] : [])))
/** Team indices per conference index. */
export const CONF_TEAMS: readonly number[][] = [0, 1].map((c) => ALL_TEAMS.flatMap((_, i) => (CONF_IDX[i] === c ? [i] : [])))

/** Deterministic, stable "coin toss" value per team (FNV-1a of the team id). Higher wins. */
export const COIN = Float64Array.from(ALL_TEAMS, (t) => {
  let h = 0x811c9dc5
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h
})

/** Season tables. Pair matrices are row-major [i * N + j] = from team i's point of view vs j. */
export interface Tables {
  w: Int32Array; l: Int32Array; t: Int32Array; g: Int32Array
  divW: Int32Array; divL: Int32Array; divT: Int32Array
  confW: Int32Array; confL: Int32Array; confT: Int32Array
  homeW: Int32Array; homeL: Int32Array; homeT: Int32Array
  awayW: Int32Array; awayL: Int32Array; awayT: Int32Array
  pf: Int32Array; pa: Int32Array
  /** points for / against in conference games */
  confPf: Int32Array; confPa: Int32Array
  /** win percentage with ties as half a win; 0 games counts as .500 for ranking */
  pct: Float64Array
  /** wins of i over j */
  hw: Uint8Array
  /** ties between i and j */
  ht: Uint8Array
  /** games between i and j */
  hg: Uint8Array
  /** points scored by i against j (summed over their games) */
  hpts: Int32Array
  /** 1 if a game between i and j had a generated score */
  genPair: Uint8Array
  /** 1 if team i played any game with a generated score */
  gen: Uint8Array
  /** 1 if team i played a conference game with a generated score */
  genConf: Uint8Array
  /** results that were counted, in input order (for streaks) */
  results: GameResult[]
}

export function createTables(): Tables {
  const i32 = () => new Int32Array(N)
  return {
    w: i32(), l: i32(), t: i32(), g: i32(),
    divW: i32(), divL: i32(), divT: i32(),
    confW: i32(), confL: i32(), confT: i32(),
    homeW: i32(), homeL: i32(), homeT: i32(),
    awayW: i32(), awayL: i32(), awayT: i32(),
    pf: i32(), pa: i32(), confPf: i32(), confPa: i32(),
    pct: new Float64Array(N),
    hw: new Uint8Array(N * N), ht: new Uint8Array(N * N), hg: new Uint8Array(N * N),
    hpts: new Int32Array(N * N), genPair: new Uint8Array(N * N),
    gen: new Uint8Array(N), genConf: new Uint8Array(N),
    results: [],
  }
}

/** Module scratch tables reused by seedLeague / draftOrder (single-threaded, non-reentrant). */
export const SCRATCH: Tables = createTables()

/** Fill `T` from results. Results involving unknown team ids are ignored. */
export function buildTables(results: readonly GameResult[], T: Tables = SCRATCH): Tables {
  T.w.fill(0); T.l.fill(0); T.t.fill(0); T.g.fill(0)
  T.divW.fill(0); T.divL.fill(0); T.divT.fill(0)
  T.confW.fill(0); T.confL.fill(0); T.confT.fill(0)
  T.homeW.fill(0); T.homeL.fill(0); T.homeT.fill(0)
  T.awayW.fill(0); T.awayL.fill(0); T.awayT.fill(0)
  T.pf.fill(0); T.pa.fill(0); T.confPf.fill(0); T.confPa.fill(0)
  T.hw.fill(0); T.ht.fill(0); T.hg.fill(0); T.hpts.fill(0); T.genPair.fill(0)
  T.gen.fill(0); T.genConf.fill(0)
  T.results = results as GameResult[]
  for (let k = 0; k < results.length; k++) {
    const r = results[k]
    const h = TEAM_INDEX.get(r.home), a = TEAM_INDEX.get(r.away)
    if (h === undefined || a === undefined) continue
    const hs = r.homeScore, as = r.awayScore
    const div = DIV_IDX[h] === DIV_IDX[a]
    const conf = CONF_IDX[h] === CONF_IDX[a]
    const ha = h * N + a, ah = a * N + h
    T.g[h]++; T.g[a]++
    T.pf[h] += hs; T.pa[h] += as; T.pf[a] += as; T.pa[a] += hs
    T.hg[ha]++; T.hg[ah]++
    T.hpts[ha] += hs; T.hpts[ah] += as
    if (conf) { T.confPf[h] += hs; T.confPa[h] += as; T.confPf[a] += as; T.confPa[a] += hs }
    if (r.generatedScore) {
      T.genPair[ha] = 1; T.genPair[ah] = 1; T.gen[h] = 1; T.gen[a] = 1
      if (conf) { T.genConf[h] = 1; T.genConf[a] = 1 }
    }
    if (hs > as) {
      T.w[h]++; T.l[a]++; T.hw[ha]++; T.homeW[h]++; T.awayL[a]++
      if (div) { T.divW[h]++; T.divL[a]++ }
      if (conf) { T.confW[h]++; T.confL[a]++ }
    } else if (hs < as) {
      T.w[a]++; T.l[h]++; T.hw[ah]++; T.homeL[h]++; T.awayW[a]++
      if (div) { T.divW[a]++; T.divL[h]++ }
      if (conf) { T.confW[a]++; T.confL[h]++ }
    } else {
      T.t[h]++; T.t[a]++; T.ht[ha]++; T.ht[ah]++; T.homeT[h]++; T.awayT[a]++
      if (div) { T.divT[h]++; T.divT[a]++ }
      if (conf) { T.confT[h]++; T.confT[a]++ }
    }
  }
  for (let i = 0; i < N; i++) T.pct[i] = T.g[i] ? (2 * T.w[i] + T.t[i]) / (2 * T.g[i]) : 0.5
  return T
}

/** Win percentage with ties as half a win (0 when no games, for display). */
export const winPct = (w: number, l: number, t: number): number => {
  const g = w + l + t
  return g ? (w + t / 2) / g : 0
}

/** "10-7" or "9-7-1". */
export const formatRecord = (w: number, l: number, t: number): string => (t ? `${w}-${l}-${t}` : `${w}-${l}`)

/** ".667", "1.000". */
export const formatPct = (p: number, digits = 3): string => {
  const s = p.toFixed(digits)
  return s.startsWith('0') ? s.slice(1) : s
}

function streakOf(T: Tables, i: number, id: TeamId): string {
  // latest result first: sort this team's games by week (stable on input order)
  let bestWeek = -1
  const games: { week: number; res: number }[] = []
  for (const r of T.results) {
    if (r.home !== id && r.away !== id) continue
    const d = r.home === id ? r.homeScore - r.awayScore : r.awayScore - r.homeScore
    games.push({ week: r.week, res: d > 0 ? 1 : d < 0 ? -1 : 0 })
    if (r.week > bestWeek) bestWeek = r.week
  }
  if (!games.length) return ''
  games.sort((a, b) => b.week - a.week)
  const first = games[0].res
  let n = 0
  for (const g of games) { if (g.res !== first) break; n++ }
  return `${first > 0 ? 'W' : first < 0 ? 'L' : 'T'}${n}`
}

/** Build the public TeamRecord for team index i from filled tables. */
export function recordFromTables(T: Tables, i: number, withStreak: boolean): TeamRecord {
  const w = T.w[i], l = T.l[i], t = T.t[i]
  return {
    team: TEAM_IDS[i],
    w, l, t,
    pct: winPct(w, l, t),
    pf: T.pf[i], pa: T.pa[i],
    divW: T.divW[i], divL: T.divL[i], divT: T.divT[i],
    confW: T.confW[i], confL: T.confL[i], confT: T.confT[i],
    homeW: T.homeW[i], homeL: T.homeL[i], homeT: T.homeT[i],
    awayW: T.awayW[i], awayL: T.awayL[i], awayT: T.awayT[i],
    streak: withStreak ? streakOf(T, i, TEAM_IDS[i]) : '',
  }
}

export function computeRecords(results: GameResult[], teams: TeamId[] = ALL_TEAMS): Record<TeamId, TeamRecord> {
  const T = buildTables(results, createTables())
  const rec: Record<TeamId, TeamRecord> = {}
  for (const id of teams) {
    const i = TEAM_INDEX.get(id)
    if (i !== undefined) rec[id] = recordFromTables(T, i, true)
  }
  return rec
}
