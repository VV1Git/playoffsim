// Clinch / elimination solver.
//
// For every team we decide the best clinched tag: z (#1 seed), y (division), x (playoff berth),
// e (eliminated), or null. Decided games are `decidedResults(season, scenario)`; every other game
// is undecided and may end as a home win, an away win or a tie.
//
// Each question is answered by a witness search: "has T clinched X?" looks for an assignment of
// the undecided games where T does NOT achieve X; "is T eliminated?" looks for one where T DOES
// make the playoffs. Finding a witness is a proof that the tag does not apply. Exhausting the
// search space without a witness proves the tag.
//
// The search is a DFS over undecided games with:
//  1. Bound pruning at every node: per-team min/max win percentage given the games fixed so far.
//     A node is closed without branching when the bounds prove (strictly, never on a possible
//     tie) that the target is achieved or missed in every completion. At the root this settles
//     most teams with no search at all.
//  2. Relevance ordering: games involving the team come first, then games between contenders
//     (teams whose win range overlaps the team's), then the rest. Once every contender's record
//     is fixed, the remaining games can only matter through tiebreakers. At such a node one
//     completion is evaluated with explanations: if every tie at the team's win percentage was
//     settled by head-to-head / division / common-games / conference record (fixed by then), the
//     subtree is closed exactly. Otherwise (SOV/SOS/points decided it) the subtree is probed with
//     a steered and a random completion and deferred; only if no witness turns up anywhere does a
//     second, exhaustive pass enumerate the deferred subtrees. When a wild card is already out of
//     reach, the playoff question reduces to the division and only division rivals count.
//  3. Outcome ordering: the outcome most likely to produce a witness is tried first (for a
//     clinch check the team loses and its rivals win; for elimination the reverse). A tie is
//     tried last, and only for games that can move a contender's record (games of the team or
//     of clubs whose win range overlaps it): a half win can put two clubs level where neither
//     a win nor a loss would, and level clubs go to tiebreakers.
// Leaves are evaluated with the real rules engine (seedTables), with undecided
// outcomes scored like a picked winner (margin 7, see resolveGame). Point-based tiebreakers
// (points rank, net points) therefore use generated margins, so in the rare case a seed comes
// down to points the "exact" answer is approximate. Games that can only move tiebreakers
// (strength of victory / schedule) are enumerated as wins and losses only.
//
// Every search has a time budget (opts.budgetMsPerTeam per team and target, plus a total cap).
// When a search runs out of time the tag falls back to the simulation: tagged when the sims say
// 100% (or 0% for 'e'), with exact: false; null when there is no sim.
import type { ClinchResult, ClinchTag, GameResult, Scenario, SeasonData, SimOutput, TiebreakStep } from './types'
import { ALL_TEAMS } from './divisions'
import { decidedResults, resolveGame } from './resolve'
import { CONF_IDX, CONF_TEAMS, DIV_IDX, DIV_TEAMS, N, TEAM_INDEX, buildTables, createTables, type Tables } from './standings'
import { seedTables } from './seeding'

export interface ClinchOptions {
  /**
   * time budget per team and target (ms). Default 150, or 600 when a sim is given: then a search
   * only runs when no sim run contradicts the tag, so the few searches left get more time.
   */
  budgetMsPerTeam?: number
  /** overall cap for one computeClinch call (ms). Default 4000. */
  totalBudgetMs?: number
  /**
   * Use the sim as a source of witnesses: a team that made the playoffs in some sim run is not
   * eliminated, one that missed in some run has not clinched, etc. Default true.
   */
  useSimWitnesses?: boolean
}

/** Search targets. */
export const T_PLAYOFFS = 0
export const T_DIVISION = 1
export const T_BYE = 2
export type ClinchTarget = typeof T_PLAYOFFS | typeof T_DIVISION | typeof T_BYE

const FOUND = 0
const NONE = 1
const TIMEOUT = 2
type SearchResult = typeof FOUND | typeof NONE | typeof TIMEOUT

/** Remaining tiebreak-only games at or below this count are enumerated in the first pass. */
const SMALL_TAIL = 8
/** Random completions tried at an undetermined tie node before deferring it to the exhaustive pass. */
const TAIL_SAMPLES = 1

/** outcome codes in `asg`: 0 = home wins, 1 = away wins, 2 = tie */
const OUT_TIE = 2

const FILL_HOME = 0
const FILL_RANDOM = 1
const FILL_WEIGHTED = 2

/** Tiebreak steps that depend only on the tied clubs' own games. */
const SAFE_RULES = new Set(['Head-to-head', 'Head-to-head sweep', 'Division record', 'Common games', 'Conference record', 'Division tiebreaker'])

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

/**
 * Witness search over the undecided games of one season state. Reusable across teams/targets.
 */
export class ClinchSolver {
  /** number of undecided games */
  readonly nG: number
  private readonly gh: Int32Array
  private readonly ga: Int32Array
  /** [home-win result, away-win result, tie result] per undecided game */
  private readonly out: [GameResult, GameResult, GameResult][]
  private readonly results: GameResult[]
  private readonly base: number
  /** total games per team (decided + undecided) */
  private readonly G: Int32Array
  private readonly lo0: Int32Array
  private readonly hi0: Int32Array
  private readonly T: Tables = createTables()

  // per-search state
  private lo = new Int32Array(N)
  private hi = new Int32Array(N)
  private asg: Int8Array
  private i = 0
  private c = 0
  private d = 0
  private target: ClinchTarget = T_PLAYOFFS
  private want = true
  private deadline = 0
  private nodes = 0
  private exhaustive = false
  /** branch on tied outcomes too (second pass) */
  private ties = false
  /** inside an enumerated tiebreak-only subtree */
  private inTail = false
  private tieSafe = false
  /** wild card surely out of reach at the current node (PLAYOFFS target) */
  private wcDead = false
  private readonly weight = new Float64Array(N)
  private inconclusive = false
  private rng = 1
  /** leaves evaluated in the last search (for tests / diagnostics) */
  leaves = 0

  constructor(season: SeasonData, scenario: Scenario) {
    const decided = decidedResults(season, scenario).filter((r) => TEAM_INDEX.has(r.home) && TEAM_INDEX.has(r.away))
    const und = season.games.filter(
      (g) => TEAM_INDEX.has(g.home) && TEAM_INDEX.has(g.away) && resolveGame(g, scenario.picks[g.id]) === null,
    )
    this.nG = und.length
    this.gh = Int32Array.from(und, (g) => TEAM_INDEX.get(g.home)!)
    this.ga = Int32Array.from(und, (g) => TEAM_INDEX.get(g.away)!)
    this.out = und.map((g) => [
      resolveGame(g, { kind: 'winner', team: g.home })!,
      resolveGame(g, { kind: 'winner', team: g.away })!,
      resolveGame(g, { kind: 'tie' })!,
    ])
    this.base = decided.length
    this.results = decided.concat(this.out.map((o) => o[0]))
    this.G = new Int32Array(N)
    this.lo0 = new Int32Array(N)
    for (const r of decided) {
      const h = TEAM_INDEX.get(r.home)!, a = TEAM_INDEX.get(r.away)!
      this.G[h]++; this.G[a]++
      if (r.homeScore > r.awayScore) this.lo0[h] += 2
      else if (r.homeScore < r.awayScore) this.lo0[a] += 2
      else { this.lo0[h]++; this.lo0[a]++ }
    }
    this.hi0 = this.lo0.slice()
    for (let g = 0; g < this.nG; g++) {
      this.G[this.gh[g]]++; this.G[this.ga[g]]++
      this.hi0[this.gh[g]] += 2; this.hi0[this.ga[g]] += 2
    }
    this.asg = new Int8Array(this.nG)
  }

  /** win percentage for `pts` (2 per win, 1 per tie) of team t; .500 with no games, like buildTables */
  private pct(t: number, pts: number): number {
    const g = this.G[t]
    return g ? pts / (2 * g) : 0.5
  }

  /**
   * Search for an assignment of undecided games in which team `team` achieves (`want` = true)
   * or misses (`want` = false) the target. Returns 'found', 'none' (proven impossible) or
   * 'timeout'.
   */
  search(team: number, target: ClinchTarget, want: boolean, budgetMs: number): 'found' | 'none' | 'timeout' {
    this.i = team
    this.c = CONF_IDX[team]
    this.d = DIV_IDX[team]
    this.target = target
    this.want = want
    this.lo.set(this.lo0)
    this.hi.set(this.hi0)
    this.asg.fill(-1)
    this.deadline = now() + Math.max(0, budgetMs)
    this.nodes = 0
    this.leaves = 0
    this.rng = (Math.imul(team + 1, 0x9e3779b1) ^ (target * 97 + (want ? 1 : 0))) | 1
    // Pass 1 looks at wins and losses only: witnesses almost never need a tie, and the search is
    // much smaller. A proof ("none") is then re-checked with ties as a third outcome.
    let r = this.pass(false)
    if (r === NONE) r = this.pass(true)
    return r === FOUND ? 'found' : r === NONE ? 'none' : 'timeout'
  }

  private pass(ties: boolean): SearchResult {
    this.ties = ties
    this.exhaustive = false
    this.inTail = false
    this.inconclusive = false
    let r = this.dfs()
    if (r === NONE && this.inconclusive) {
      this.exhaustive = true
      r = this.dfs()
    }
    return r
  }

  /** 1 = target surely achieved, -1 = surely missed, 0 = undetermined (strict bounds only). */
  private status(): number {
    const { i, lo, hi } = this
    const loI = this.pct(i, lo[i]), hiI = this.pct(i, hi[i])
    this.wcDead = false
    if (this.target === T_BYE) {
      // #1 seed is surely held if every other conference club finishes strictly below; surely
      // missed if any club finishes strictly above (it, or its division winner, outranks i).
      let sure = true
      for (const t of CONF_TEAMS[this.c]) {
        if (t === i) continue
        if (this.pct(t, lo[t]) > hiI) return -1
        if (this.pct(t, hi[t]) >= loI) sure = false
      }
      return sure ? 1 : 0
    }
    let divSure = true, divOut = false
    for (const r of DIV_TEAMS[this.d]) {
      if (r === i) continue
      if (this.pct(r, lo[r]) > hiI) divOut = true
      if (this.pct(r, hi[r]) >= loI) divSure = false
    }
    if (this.target === T_DIVISION) return divOut ? -1 : divSure ? 1 : 0
    if (divSure) return 1
    // Wild card. In each division, clubs finishing at/above i's pct include that division's
    // winner (it outranks all its members), so at most (a_D - 1) non-winners of division D can
    // be ahead of or tied with i, where a_D = clubs that could reach i's pct. Likewise at least
    // (b_D - 1) non-winners are strictly ahead, b_D = clubs surely above i.
    let ahead = 0, surelyAhead = 0
    for (let k = 0; k < DIV_TEAMS.length; k++) {
      const D = DIV_TEAMS[k]
      if (CONF_IDX[D[0]] !== this.c) continue
      let a = 0, b = 0
      for (const t of D) {
        if (t === i) continue
        if (this.pct(t, hi[t]) >= loI) a++
        if (this.pct(t, lo[t]) > hiI) b++
      }
      if (a > 1) ahead += a - 1
      if (b > 1) surelyAhead += b - 1
    }
    if (ahead <= 2) return 1
    // 3+ non-winners surely ahead: i can only get in by winning its division
    this.wcDead = surelyAhead >= 3
    if (this.wcDead && divOut) return -1
    return 0
  }

  /** clubs whose records matter for the target at the current node (set by status()) */
  private inGroup(t: number): boolean {
    return this.divisionOnly() ? DIV_IDX[t] === this.d : CONF_IDX[t] === this.c
  }

  private divisionOnly(): boolean {
    return this.target === T_DIVISION || (this.target === T_PLAYOFFS && this.wcDead)
  }

  /** could t finish on either side of i (and does it matter for the target)? */
  private live(t: number, loI: number, hiI: number): boolean {
    return this.inGroup(t) && this.pct(t, this.hi[t]) >= loI && this.pct(t, this.lo[t]) <= hiI
  }

  /** preferred first outcome (0 = home wins, 1 = away wins) for game g */
  private prefer(g: number): number {
    const h = this.gh[g], a = this.ga[g], i = this.i
    if (h === i) return this.want ? 0 : 1
    if (a === i) return this.want ? 1 : 0
    const gh = this.inGroup(h), ga = this.inGroup(a)
    if (gh !== ga) {
      // one rival: it wins when we want i to miss, loses when we want i in
      const rivalHome = gh
      return this.want ? (rivalHome ? 1 : 0) : (rivalHome ? 0 : 1)
    }
    if (!gh) return 0
    const { lo } = this
    if (this.want) return lo[h] >= lo[a] ? 0 : 1 // concentrate wins: the club already ahead wins
    // spread wins among clubs that can still pass i: the trailing club that can still reach i wins
    const loI = this.pct(i, lo[i])
    const hReach = this.pct(h, this.hi[h]) >= loI, aReach = this.pct(a, this.hi[a]) >= loI
    if (hReach !== aReach) return hReach ? 0 : 1
    return lo[h] <= lo[a] ? 0 : 1
  }

  private apply(g: number, o: number) {
    this.asg[g] = o
    if (o === OUT_TIE) {
      const h = this.gh[g], a = this.ga[g]
      this.lo[h]++; this.lo[a]++; this.hi[h]--; this.hi[a]--
      return
    }
    const w = o === 0 ? this.gh[g] : this.ga[g]
    const l = o === 0 ? this.ga[g] : this.gh[g]
    this.lo[w] += 2
    this.hi[l] -= 2
  }

  private unapply(g: number, o: number) {
    this.asg[g] = -1
    if (o === OUT_TIE) {
      const h = this.gh[g], a = this.ga[g]
      this.lo[h]--; this.lo[a]--; this.hi[h]++; this.hi[a]++
      return
    }
    const w = o === 0 ? this.gh[g] : this.ga[g]
    const l = o === 0 ? this.ga[g] : this.gh[g]
    this.lo[w] -= 2
    this.hi[l] += 2
  }

  private nextRand(): number {
    // xorshift32
    let x = this.rng | 0
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5
    this.rng = x
    return x >>> 0
  }

  /**
   * Evaluate the current assignment with the rules engine (unassigned games random, or home wins).
   * With `explain`, also reports in `this.tieSafe` whether every tiebreak among clubs at i's
   * win percentage was settled by a step that only looks at the tied clubs' own games.
   */
  private evaluate(fill: number, explain = false): boolean {
    this.leaves++
    const { results, base, out, asg, gh, ga, weight } = this
    for (let g = 0; g < this.nG; g++) {
      const o = asg[g] >= 0 ? asg[g]
        : fill === FILL_RANDOM ? this.nextRand() & 1
        : fill === FILL_WEIGHTED ? (weight[ga[g]] > weight[gh[g]] ? 1 : 0)
        : 0
      results[base + g] = out[g][o]
    }
    const T = buildTables(results, this.T)
    const { confOrder, divOrder, divSteps, confSteps } = seedTables(T, explain)
    const i = this.i
    if (explain) {
      const p = T.pct[i]
      const atLevel = (step: TiebreakStep) => step.teams.some((t) => T.pct[TEAM_INDEX.get(t)!] === p)
      let safe = true
      const check = (steps: TiebreakStep[]) => {
        for (const st of steps) if (!SAFE_RULES.has(st.rule) && atLevel(st)) { safe = false; return }
      }
      if (this.divisionOnly()) check(divSteps[this.d])
      else {
        // division orders decide who the division winners are; then the conference order
        // (for the #1 seed only the division winners' part of it, positions 0-3)
        for (let k = 0; k < DIV_TEAMS.length && safe; k++) if (CONF_IDX[DIV_TEAMS[k][0]] === this.c) check(divSteps[k])
        const cs = confSteps[this.c] ?? []
        const upto = this.target === T_BYE ? 4 : cs.length
        for (let k = 0; k < upto && safe; k++) check(cs[k])
      }
      this.tieSafe = safe
    }
    if (this.target === T_DIVISION) return divOrder[this.d][0] === i
    const order = confOrder[this.c]
    if (this.target === T_BYE) return order[0] === i
    for (let k = 0; k < 7; k++) if (order[k] === i) return true
    return false
  }

  /**
   * Weights for a tiebreak-steering completion, from the tables of the last evaluation: clubs
   * that i beat / played should win (raises i's strength of victory / schedule), clubs that the
   * clubs tied with i beat / played should lose. Reversed when we want i to miss the target.
   */
  private setWeights() {
    const T = this.T, i = this.i, p = T.pct[i], w = this.weight
    w.fill(0)
    for (let r = 0; r < N; r++) {
      if (T.pct[r] !== p || !this.inGroup(r)) continue
      const sign = r === i ? 1 : -1
      for (let t = 0; t < N; t++) {
        const k = r * N + t
        if (T.hg[k]) w[t] += sign * (2 * T.hw[k] + T.hg[k])
      }
    }
    if (!this.want) for (let t = 0; t < N; t++) w[t] = -w[t]
  }

  private dfs(): SearchResult {
    if ((++this.nodes & 31) === 0 && now() > this.deadline) return TIMEOUT
    const s = this.status()
    if (s !== 0) return (s === 1) === this.want ? FOUND : NONE

    const { i, gh, ga, asg } = this
    const loI = this.pct(i, this.lo[i]), hiI = this.pct(i, this.hi[i])
    let best = -1, bestScore = -1, remaining = 0
    for (let g = 0; g < this.nG; g++) {
      if (asg[g] >= 0) continue
      remaining++
      const h = gh[g], a = ga[g]
      let score: number
      if (h === i || a === i) score = 4
      else {
        const lh = this.live(h, loI, hiI), la = this.live(a, loI, hiI)
        score = lh && la ? 3 : lh || la ? 2 : this.inGroup(h) || this.inGroup(a) ? 1 : 0
      }
      if (score > bestScore) {
        bestScore = score
        best = g
        if (score === 4) break
      }
    }
    if (best < 0) return this.evaluate(FILL_HOME) === this.want ? FOUND : NONE

    if (bestScore <= 1 && !this.inTail) {
      // Every contender's record is now fixed (their games all score >= 2) and a tie at i's
      // percentage is possible: the remaining games can only move tiebreakers (SOV, SOS, points).
      // Evaluate one completion with explanations. If every tie at i's level was settled by
      // head-to-head / division / common-games / conference record (all fixed by now), the
      // outcome is the same for every completion and the subtree is closed exactly.
      if (this.evaluate(FILL_HOME, true) === this.want) return FOUND
      if (this.tieSafe) return NONE
      if (!this.exhaustive && remaining > SMALL_TAIL) {
        // Otherwise probe a few completions now (one steered towards the SOV/SOS outcome we
        // want, the rest random); enumerate them only in the exhaustive pass if no other branch
        // produces a witness.
        this.setWeights()
        if (this.evaluate(FILL_WEIGHTED) === this.want) return FOUND
        for (let k = 0; k < TAIL_SAMPLES; k++) if (this.evaluate(FILL_RANDOM) === this.want) return FOUND
        this.inconclusive = true
        return NONE
      }
      this.inTail = true
      const r = this.branch(best, false)
      this.inTail = false
      return r
    }
    // a tie only matters when it can change a contender's record (score >= 2)
    return this.branch(best, this.ties && !this.inTail && bestScore >= 2)
  }

  private branch(best: number, withTie: boolean): SearchResult {
    const first = this.prefer(best)
    const n = withTie ? 3 : 2
    for (let k = 0; k < n; k++) {
      const o = k === 0 ? first : k === 1 ? 1 - first : OUT_TIE
      this.apply(best, o)
      const r = this.dfs()
      this.unapply(best, o)
      if (r !== NONE) return r
    }
    return NONE
  }
}

type Status = 'yes' | 'no' | 'unknown'

/**
 * Clinch / elimination tags for every team (ALL_TEAMS order). Exact where provable within the
 * time budget; otherwise inferred from the sim (exact: false), or null without a sim.
 */
export function computeClinch(season: SeasonData, scenario: Scenario, sim: SimOutput | null, opts: ClinchOptions = {}): ClinchResult[] {
  const useSim = opts.useSimWitnesses !== false
  const perSearch = opts.budgetMsPerTeam ?? (useSim && sim && sim.iterations > 0 ? 600 : 150)
  const totalEnd = now() + (opts.totalBudgetMs ?? 4000)
  const solver = new ClinchSolver(season, scenario)
  const budget = () => Math.min(perSearch, Math.max(0, totalEnd - now()))
  const run = (team: number, target: ClinchTarget, want: boolean) => solver.search(team, target, want, budget())

  return ALL_TEAMS.map((id): ClinchResult => {
    const team = TEAM_INDEX.get(id)!
    const sr = sim?.teams[id]
    let e: Status = 'unknown', x: Status = 'unknown', y: Status = 'unknown', z: Status = 'unknown'

    // A sim run is a real completion of the season: it witnesses "not eliminated" / "not clinched".
    if (useSim && sr && sim!.iterations > 0) {
      if (sr.pPlayoffs > 0) e = 'no'
      if (sr.pPlayoffs < 1) x = 'no'
      if (sr.pDivision < 1) y = 'no'
      if (sr.pBye < 1) z = 'no'
    }
    if (x === 'no') { y = 'no'; z = 'no' }
    if (y === 'no') z = 'no'

    if (e === 'unknown') {
      const r = run(team, T_PLAYOFFS, true)
      e = r === 'found' ? 'no' : r === 'none' ? 'yes' : 'unknown'
    }
    if (e === 'yes') return { team: id, tag: 'e', exact: true }

    if (x === 'unknown') {
      const r = run(team, T_PLAYOFFS, false)
      if (r === 'found') { x = 'no'; y = 'no'; z = 'no' }
      else if (r === 'none') x = 'yes'
    }
    if (y === 'unknown') {
      const r = run(team, T_DIVISION, false)
      if (r === 'found') { y = 'no'; z = 'no' }
      else if (r === 'none') { y = 'yes'; x = 'yes' }
    }
    if (z === 'unknown') {
      const r = run(team, T_BYE, false)
      if (r === 'found') z = 'no'
      else if (r === 'none') { z = 'yes'; y = 'yes'; x = 'yes' }
    }
    if (x === 'yes' || y === 'yes' || z === 'yes') e = 'no'

    const levels: [Exclude<ClinchTag, 'e' | null>, Status, number | undefined][] = [
      ['z', z, sr?.pBye],
      ['y', y, sr?.pDivision],
      ['x', x, sr?.pPlayoffs],
    ]
    for (const [tag, st, p] of levels) {
      if (st === 'yes') return { team: id, tag, exact: true }
      if (st === 'unknown' && p !== undefined && p >= 1) return { team: id, tag, exact: false }
    }
    if (e === 'unknown') {
      if (sr && sr.pPlayoffs <= 0) return { team: id, tag: 'e', exact: false }
      return { team: id, tag: null, exact: false }
    }
    // not eliminated; no clinch proven
    return { team: id, tag: null, exact: x === 'no' }
  })
}
