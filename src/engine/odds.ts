// Odds format conversions: American moneylines, probabilities, spreads, de-vigging.
export { spreadToProb, probToSpread } from './elo'

const clamp = (p: number, lo = 1e-6, hi = 1 - 1e-6) => Math.min(hi, Math.max(lo, p))

/** Implied probability of an American moneyline (+150 -> 0.4, -180 -> 0.643). Includes vig. */
export function americanToProb(american: number): number {
  if (!Number.isFinite(american) || american === 0) return NaN
  if (american > 0) return 100 / (american + 100)
  return -american / (-american + 100)
}

/** Total implied probability of a standard -110 / -110 market (about 4.8% margin). */
export const STANDARD_OVERROUND = 220 / 210

/**
 * Fair win probability from ONE side's American moneyline, assuming the book's usual margin:
 * -110 -> 0.50, -150 -> 0.573, +150 -> 0.382. Use devigAmerican() when both lines are known.
 */
export function americanToFairProb(american: number, overround = STANDARD_OVERROUND): number {
  const p = americanToProb(american)
  if (!Number.isFinite(p)) return NaN
  return Math.min(1 - 1e-6, Math.max(1e-6, p / overround))
}

/** Fair American moneyline as a number (e.g. 150 or -180). 0.5 -> 100. */
export function probToAmericanNumber(p: number): number {
  const q = clamp(p)
  if (q > 0.5) return -Math.round((100 * q) / (1 - q))
  return Math.round((100 * (1 - q)) / q)
}

/** Display moneyline: '+150' / '-180'. 50% shows '+100'. */
export function probToAmerican(p: number): string {
  const n = probToAmericanNumber(p)
  return n > 0 ? `+${n}` : `${n}`
}

/** Parses '+150', '-180', '150', 'EVEN', 'EV', 'PK'. Returns null if invalid (|odds| < 100). */
export function parseAmerican(s: string): number | null {
  const t = s.trim().toUpperCase()
  if (t === 'EVEN' || t === 'EV' || t === 'PK') return 100
  if (!/^[+-]?\d+(\.\d+)?$/.test(t)) return null
  const n = Number(t)
  if (!Number.isFinite(n) || Math.abs(n) < 100) return null
  return n
}

/** Normalizes implied probabilities so they sum to 1 (proportional de-vig). */
export function devig(probs: number[]): number[] {
  const sum = probs.reduce((a, b) => a + b, 0)
  if (!(sum > 0)) return probs.map(() => 1 / probs.length)
  return probs.map((p) => p / sum)
}

/** De-vigged probability for side A of a two-way market. */
export function devigTwoWay(pA: number, pB: number): number {
  return devig([pA, pB])[0]
}

/** De-vigged home win probability from both moneylines. */
export function devigAmerican(homeAmerican: number, awayAmerican: number): number {
  return devigTwoWay(americanToProb(homeAmerican), americanToProb(awayAmerican))
}

/**
 * Home win probability from a prediction market (prices in 0..1 or cents 0..100).
 * Uses the bid/ask mid of each side's YES contract when both are given, then de-vigs.
 */
export function marketMidProb(homeYesMid: number, awayYesMid?: number): number {
  const h = homeYesMid > 1 ? homeYesMid / 100 : homeYesMid
  if (awayYesMid == null) return clamp(h, 0, 1)
  const a = awayYesMid > 1 ? awayYesMid / 100 : awayYesMid
  return devigTwoWay(h, a)
}

/** Formats a probability as '63%' ('<1%' / '>99%' at the extremes, exact 0/100 kept). */
export function formatPct(p: number, digits = 0): string {
  if (p <= 0) return '0%'
  if (p >= 1) return '100%'
  const v = p * 100
  if (v < 1 && digits === 0) return '<1%'
  if (v > 99 && digits === 0) return '>99%'
  return `${v.toFixed(digits)}%`
}

/** Formats a home spread as a betting line for the home team: favored by 3.5 -> '-3.5'. */
export function formatSpread(homeSpread: number): string {
  const line = Math.round(-homeSpread * 2) / 2
  if (line === 0) return 'PK'
  return line > 0 ? `+${line}` : `${line}`
}
