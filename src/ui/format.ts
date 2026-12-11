// Small display helpers shared by the UI.
import type { Team, TeamRecord } from '../engine/types'

/** Compact percent for a 0..1 probability: '62%', '<1%', '>99%', '100%', '0%'. */
export function pct(p: number | undefined | null): string {
  if (p == null || !Number.isFinite(p)) return '–'
  if (p >= 1) return '100%'
  if (p <= 0) return '0%'
  if (p < 0.005) return '<1%'
  if (p > 0.995) return '>99%'
  return `${Math.round(p * 100)}%`
}

/**
 * Both sides of a two-way probability as display strings that add up to 100%:
 * the home side is rounded and the away side is 100 minus it. Returns [away, home].
 */
export function pctPair(homeProb: number): [string, string] {
  if (!Number.isFinite(homeProb)) return ['–', '–']
  if (homeProb >= 1) return ['0%', '100%']
  if (homeProb <= 0) return ['100%', '0%']
  if (homeProb < 0.005) return ['>99%', '<1%']
  if (homeProb > 0.995) return ['<1%', '>99%']
  const h = Math.round(homeProb * 100)
  return [`${100 - h}%`, `${h}%`]
}

/** Probability points with sign, e.g. +8.2 / −3.0. */
export function pts(delta: number, digits = 1): string {
  const v = delta * 100
  const s = Math.abs(v).toFixed(digits)
  return v >= 0 ? `+${s}` : `−${s}`
}

export function recordStr(r: TeamRecord | undefined): string {
  if (!r) return '0-0'
  return r.t ? `${r.w}-${r.l}-${r.t}` : `${r.w}-${r.l}`
}

export function wlt(w: number, l: number, t: number): string {
  return t ? `${w}-${l}-${t}` : `${w}-${l}`
}

export function pctStr(p: number): string {
  if (!Number.isFinite(p)) return '.000'
  if (p >= 1) return '1.000'
  return p.toFixed(3).replace(/^0/, '')
}

const kickFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const fullFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export const kickoff = (iso: string) => safe(() => kickFmt.format(new Date(iso)))
export const dayLabel = (iso: string) => safe(() => dayFmt.format(new Date(iso)))
export const timeLabel = (iso: string) => safe(() => timeFmt.format(new Date(iso)))
export const fullDate = (iso: string) => safe(() => fullFmt.format(new Date(iso)))
export const dayKey = (iso: string) => safe(() => new Date(iso).toDateString())

function safe(f: () => string): string {
  try { return f() } catch { return '' }
}

/** '5m ago', '2h ago', '3d ago', 'just now'. */
export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '–'
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return '–'
  const s = Math.max(0, (now - t) / 1000)
  if (s < 60) return 'just now'
  const m = s / 60
  if (m < 60) return `${Math.floor(m)}m ago`
  const h = m / 60
  if (h < 48) return `${Math.floor(h)}h ago`
  return `${Math.floor(h / 24)}d ago`
}

// ---------- team colours ----------

function luminance(hex: string): number {
  const h = hex.replace('#', '')
  if (h.length < 6) return 0.5
  const c = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}

const colorCache = new Map<string, string>()

/** A team colour that stays visible on the current background. */
export function teamColor(team: Team | undefined, scheme: 'dark' | 'light'): string {
  if (!team) return '#64748b'
  const key = `${team.id}|${scheme}`
  const hit = colorCache.get(key)
  if (hit) return hit
  const p = `#${team.color || '64748b'}`
  const a = `#${team.altColor || team.color || '64748b'}`
  const lp = luminance(p), la = luminance(a)
  let out = p
  if (scheme === 'dark') {
    if (lp < 0.035) out = la > lp && la < 0.9 ? a : '#94a3b8'
  } else if (lp > 0.75) {
    out = la < lp ? a : '#475569'
  }
  colorCache.set(key, out)
  return out
}

/** Tinted background using a team colour. */
export const tint = (color: string, amount = 16) => `color-mix(in oklab, ${color} ${amount}%, transparent)`
