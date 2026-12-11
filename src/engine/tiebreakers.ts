// Official NFL tie-breaking procedures (operations.nfl.com / nfl.com "NFL Tiebreaking Procedures").
//
// Works on team indices and the typed-array Tables from standings.ts. Values for a step are only
// computed when a tie actually reaches that step. When `ctx.steps` is non-null, every step that
// separated teams is recorded as a TiebreakStep with a short human-readable detail.
//
// Division (2 clubs and 3+ clubs, same order):
//   H2H, division record, common games, conference record, SOV, SOS, conference points rank,
//   league points rank, net points in common games, net points in all games, (net TDs: not in
//   data, skipped), coin toss.
// Wild card, 2 clubs from different divisions:
//   H2H if applicable, conference record, common games (min 4), SOV, SOS, conference points rank,
//   league points rank, net points in conference games, net points in all games, coin toss.
// Wild card, 3+ clubs (one per division; the caller reduces each division to its top club first):
//   H2H sweep only, then as above.
// Interconference (draft order only), 2 clubs:
//   H2H, common games (min 4), SOV, league points rank, net points in all games, coin toss.
// Restart rule: when any club is eliminated at a step and 2+ remain, the procedure restarts at
// step 1 for the remaining clubs (2-club format if two remain). Only one club advances per run.
import type { TeamId, TiebreakStep } from './types'
import { CONF_IDX, CONF_TEAMS, COIN, N, TEAM_IDS, formatPct, formatRecord, type Tables } from './standings'

export const DIVISION = 0
export const WILDCARD = 1
export const INTERCONFERENCE = 2
export type Procedure = typeof DIVISION | typeof WILDCARD | typeof INTERCONFERENCE

export interface TbContext {
  T: Tables
  /** collect explanation steps here; null = no explanation (fast path) */
  steps: TiebreakStep[] | null
}

// ---- step kinds ----
const S_H2H = 0
const S_SWEEP = 1
const S_DIV = 2
const S_COMMON = 3
const S_COMMON4 = 4
const S_CONF = 5
const S_SOV = 6
const S_SOS = 7
const S_CONFPTS = 8
const S_ALLPTS = 9
const S_NET_COMMON = 10
const S_NET_CONF = 11
const S_NET_ALL = 12
const S_COIN = 13

const RULE_NAME: Record<number, string> = {
  [S_H2H]: 'Head-to-head',
  [S_SWEEP]: 'Head-to-head sweep',
  [S_DIV]: 'Division record',
  [S_COMMON]: 'Common games',
  [S_COMMON4]: 'Common games',
  [S_CONF]: 'Conference record',
  [S_SOV]: 'Strength of victory',
  [S_SOS]: 'Strength of schedule',
  [S_CONFPTS]: 'Points rank (conference)',
  [S_ALLPTS]: 'Points rank (league)',
  [S_NET_COMMON]: 'Net points (common games)',
  [S_NET_CONF]: 'Net points (conference)',
  [S_NET_ALL]: 'Net points',
  [S_COIN]: 'Coin toss',
}

const DIV_STEPS = [S_H2H, S_DIV, S_COMMON, S_CONF, S_SOV, S_SOS, S_CONFPTS, S_ALLPTS, S_NET_COMMON, S_NET_ALL, S_COIN]
const WC2_STEPS = [S_H2H, S_CONF, S_COMMON4, S_SOV, S_SOS, S_CONFPTS, S_ALLPTS, S_NET_CONF, S_NET_ALL, S_COIN]
const WC3_STEPS = [S_SWEEP, S_CONF, S_COMMON4, S_SOV, S_SOS, S_CONFPTS, S_ALLPTS, S_NET_CONF, S_NET_ALL, S_COIN]
const INTER_STEPS = [S_H2H, S_COMMON4, S_SOV, S_ALLPTS, S_NET_ALL, S_COIN]

// ---- scratch ----
/** step value per team index; higher is better */
const VAL = new Float64Array(N)
/** record parts for record-type steps, or rank sum for points-rank steps */
const RW = new Int32Array(N)
const RL = new Int32Array(N)
const RT = new Int32Array(N)
const IN = new Uint8Array(N)
const COMMON_OPP = new Uint8Array(N)
/** set by compute(): whether generated scores were involved (points steps only) */
let usedGen = false

function setRecord(i: number, w: number, l: number, t: number) {
  RW[i] = w; RL[i] = l; RT[i] = t
  const g = w + l + t
  VAL[i] = g ? (2 * w + t) / (2 * g) : 0.5
}

/** Mark the common opponents of `cands` in COMMON_OPP; returns their count. */
function markCommon(T: Tables, cands: readonly number[]): number {
  for (const c of cands) IN[c] = 1
  let n = 0
  for (let o = 0; o < N; o++) {
    let ok = IN[o] === 0
    for (let k = 0; ok && k < cands.length; k++) if (T.hg[cands[k] * N + o] === 0) ok = false
    COMMON_OPP[o] = ok ? 1 : 0
    if (ok) n++
  }
  for (const c of cands) IN[c] = 0
  return n
}

function pointsRankSum(T: Tables, i: number, scope: readonly number[] | null): number {
  let rpf = 1, rpa = 1
  const pf = T.pf[i], pa = T.pa[i]
  if (scope) {
    for (const k of scope) { if (T.pf[k] > pf) rpf++; if (T.pa[k] < pa) rpa++ }
  } else {
    for (let k = 0; k < N; k++) { if (T.pf[k] > pf) rpf++; if (T.pa[k] < pa) rpa++ }
  }
  return rpf + rpa
}

/** Fill VAL (and RW/RL/RT) for `cands`. Returns false if the step does not apply. */
function compute(T: Tables, kind: number, cands: readonly number[]): boolean {
  usedGen = false
  const n = cands.length
  switch (kind) {
    case S_H2H: {
      if (n === 2 && T.hg[cands[0] * N + cands[1]] === 0) return false
      for (const i of cands) {
        let w = 0, t = 0, g = 0
        for (const j of cands) if (j !== i) { const ij = i * N + j; w += T.hw[ij]; t += T.ht[ij]; g += T.hg[ij] }
        setRecord(i, w, g - w - t, t)
      }
      return true
    }
    case S_DIV:
      for (const i of cands) setRecord(i, T.divW[i], T.divL[i], T.divT[i])
      return true
    case S_CONF:
      for (const i of cands) setRecord(i, T.confW[i], T.confL[i], T.confT[i])
      return true
    case S_COMMON:
    case S_COMMON4: {
      if (markCommon(T, cands) === 0) return false
      for (const i of cands) {
        let w = 0, t = 0, g = 0
        for (let o = 0; o < N; o++) if (COMMON_OPP[o]) { const io = i * N + o; w += T.hw[io]; t += T.ht[io]; g += T.hg[io] }
        if (kind === S_COMMON4 && g < 4) return false
        setRecord(i, w, g - w - t, t)
      }
      return true
    }
    case S_SOV:
    case S_SOS: {
      const m = kind === S_SOV ? T.hw : T.hg
      for (const i of cands) {
        let num = 0, den = 0
        for (let o = 0; o < N; o++) {
          const k = m[i * N + o]
          if (k) { num += k * (2 * T.w[o] + T.t[o]); den += k * 2 * T.g[o] }
        }
        VAL[i] = den ? num / den : 0
      }
      return true
    }
    case S_CONFPTS:
    case S_ALLPTS: {
      for (const i of cands) {
        const scope = kind === S_CONFPTS ? CONF_TEAMS[CONF_IDX[i]] : null
        const r = pointsRankSum(T, i, scope)
        RW[i] = r
        VAL[i] = -r
        if (scope) { for (const k of scope) if (T.gen[k]) usedGen = true } else for (let k = 0; k < N; k++) if (T.gen[k]) usedGen = true
      }
      return true
    }
    case S_NET_COMMON: {
      if (markCommon(T, cands) === 0) return false
      for (const i of cands) {
        let net = 0
        for (let o = 0; o < N; o++) if (COMMON_OPP[o]) {
          net += T.hpts[i * N + o] - T.hpts[o * N + i]
          if (T.genPair[i * N + o]) usedGen = true
        }
        VAL[i] = net
      }
      return true
    }
    case S_NET_CONF:
      for (const i of cands) { VAL[i] = T.confPf[i] - T.confPa[i]; if (T.genConf[i]) usedGen = true }
      return true
    case S_NET_ALL:
      for (const i of cands) { VAL[i] = T.pf[i] - T.pa[i]; if (T.gen[i]) usedGen = true }
      return true
    case S_COIN:
      for (const i of cands) VAL[i] = COIN[i]
      return true
  }
  return false
}

/** Candidates sharing the best VAL. */
function filterBest(cands: readonly number[]): number[] {
  let m = -Infinity
  for (const c of cands) if (VAL[c] > m) m = VAL[c]
  const out: number[] = []
  for (const c of cands) if (VAL[c] === m) out.push(c)
  return out
}

/** Wild-card head-to-head sweep (3+ clubs): a club that beat every other advances; a club that lost to every other is eliminated. */
function sweep(T: Tables, cands: readonly number[]): { best: number[]; winner: number; swept: boolean } | null {
  for (const i of cands) {
    let all = true
    for (const j of cands) if (j !== i) { const ij = i * N + j; if (T.hg[ij] === 0 || T.hw[ij] !== T.hg[ij]) { all = false; break } }
    if (all) return { best: [i], winner: i, swept: false }
  }
  for (const i of cands) {
    let all = true
    for (const j of cands) if (j !== i) { const ji = j * N + i; if (T.hg[ji] === 0 || T.hw[ji] !== T.hg[ji]) { all = false; break } }
    if (all) return { best: cands.filter((c) => c !== i), winner: i, swept: true }
  }
  return null
}

// ---- explanation text ----
const id = (i: number): TeamId => TEAM_IDS[i]

function valueText(kind: number, i: number, digits: number): string {
  switch (kind) {
    case S_H2H: case S_DIV: case S_CONF: case S_COMMON: case S_COMMON4:
      return formatRecord(RW[i], RL[i], RT[i])
    case S_SOV: case S_SOS:
      return formatPct(VAL[i], digits)
    case S_CONFPTS: case S_ALLPTS:
      return String(RW[i])
    case S_NET_COMMON: case S_NET_CONF: case S_NET_ALL:
      return VAL[i] > 0 ? `+${VAL[i]}` : String(VAL[i])
  }
  return ''
}

const SUFFIX: Record<number, string> = {
  [S_H2H]: '',
  [S_DIV]: ' in division',
  [S_CONF]: ' in conference',
  [S_COMMON]: ' in common games',
  [S_COMMON4]: ' in common games',
  [S_SOV]: ' strength of victory',
  [S_SOS]: ' strength of schedule',
  [S_CONFPTS]: ' combined points rank (conf)',
  [S_ALLPTS]: ' combined points rank (NFL)',
  [S_NET_COMMON]: ' net pts in common games',
  [S_NET_CONF]: ' net pts in conference games',
  [S_NET_ALL]: ' net pts',
}

function makeStep(kind: number, cands: readonly number[], best: readonly number[]): TiebreakStep {
  const teams = cands.map(id)
  if (kind === S_COIN)
    return { rule: RULE_NAME[kind], teams, winner: id(best[0]), detail: `${id(best[0])} wins coin toss (simulated)` }
  const sorted = [...cands].sort((a, b) => VAL[b] - VAL[a])
  let digits = 3
  if (kind === S_SOV || kind === S_SOS)
    while (digits < 6 && sorted.length > 1 && valueText(kind, sorted[0], digits) === valueText(kind, sorted[1], digits)) digits++
  const parts = sorted.map((i) => `${id(i)} ${valueText(kind, i, digits)}`)
  let detail = parts.length === 2 ? `${parts[0]} vs ${parts[1]}` : parts.join(', ')
  if (kind === S_H2H && cands.length > 2) detail += ' in games among them'
  else detail += SUFFIX[kind]
  if (best.length > 1) detail += ` (${cands.filter((c) => !best.includes(c)).map(id).join(', ')} out)`
  const step: TiebreakStep = { rule: RULE_NAME[kind], teams, winner: id(best[0]), detail }
  if (usedGen) step.usedGeneratedPoints = true
  return step
}

function sweepStep(cands: readonly number[], s: { winner: number; swept: boolean }): TiebreakStep {
  const others = cands.filter((c) => c !== s.winner).map(id).join(', ')
  return {
    rule: RULE_NAME[S_SWEEP],
    teams: cands.map(id),
    winner: s.swept ? id(cands.find((c) => c !== s.winner)!) : id(s.winner),
    detail: s.swept ? `${id(s.winner)} lost to ${others} (swept, out)` : `${id(s.winner)} beat ${others} (sweep)`,
  }
}

/**
 * Pick the single top club among tied `cands` using `proc`. For WILDCARD with 3+ clubs the caller
 * must already have reduced the list to one club per division.
 */
export function pickBest(ctx: TbContext, proc: Procedure, cands: readonly number[]): number {
  if (cands.length === 1) return cands[0]
  const T = ctx.T
  const steps = proc === DIVISION ? DIV_STEPS : proc === WILDCARD ? (cands.length === 2 ? WC2_STEPS : WC3_STEPS) : INTER_STEPS
  for (let s = 0; s < steps.length; s++) {
    const kind = steps[s]
    let best: number[]
    if (kind === S_SWEEP) {
      const r = sweep(T, cands)
      if (!r) continue
      best = r.best
      if (ctx.steps) ctx.steps.push(sweepStep(cands, r))
    } else {
      if (!compute(T, kind, cands)) continue
      best = filterBest(cands)
      if (best.length === cands.length) continue
      if (ctx.steps) ctx.steps.push(makeStep(kind, cands, best))
    }
    if (best.length === 1) return best[0]
    // some clubs eliminated, 2+ remain: restart at step 1 for the rest
    return pickBest(ctx, proc, best)
  }
  // unreachable: the coin toss always separates clubs (COIN values are distinct)
  return cands[0]
}

/** Full order of a tied group: repeatedly pick the best club, then restart for the rest. */
export function rankTied(ctx: TbContext, proc: Procedure, group: readonly number[]): number[] {
  const rest = [...group]
  const out: number[] = []
  while (rest.length > 1) {
    const b = pickBest(ctx, proc, rest)
    out.push(b)
    rest.splice(rest.indexOf(b), 1)
  }
  if (rest.length) out.push(rest[0])
  return out
}

/** Sort team indices by win percentage, best first (stable). Allocation-free insertion sort. */
export function sortByPct(T: Tables, a: number[]): number[] {
  const p = T.pct
  for (let i = 1; i < a.length; i++) {
    const x = a[i], px = p[x]
    let j = i - 1
    while (j >= 0 && p[a[j]] < px) { a[j + 1] = a[j]; j-- }
    a[j + 1] = x
  }
  return a
}

/** Aggregate opponents' win percentage (strength of schedule) for team i. */
export function strengthOfSchedule(T: Tables, i: number): number {
  let num = 0, den = 0
  for (let o = 0; o < N; o++) {
    const k = T.hg[i * N + o]
    if (k) { num += k * (2 * T.w[o] + T.t[o]); den += k * 2 * T.g[o] }
  }
  return den ? num / den : 0
}

/** Combined win percentage of teams beaten (strength of victory) for team i. */
export function strengthOfVictory(T: Tables, i: number): number {
  let num = 0, den = 0
  for (let o = 0; o < N; o++) {
    const k = T.hw[i * N + o]
    if (k) { num += k * (2 * T.w[o] + T.t[o]); den += k * 2 * T.g[o] }
  }
  return den ? num / den : 0
}
