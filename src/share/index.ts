// Scenario sharing: compact URL codes, named saved scenarios (localStorage), PNG export.
//
// Share code format (version 1), bytes then base64url (no padding):
//   u8 version | uvar seasonYear | u16 hash of sorted game ids
//   uvar nPicks, then per pick in ascending game index (games sorted by id):
//     uvar (gapFromPrevIndex * 8 + kind)   kind 0 home wins, 1 away wins, 2 tie, 3 score, 4 prob
//     kind 3: uvar home, uvar away    kind 4: uvar round(homeProb * 10000)
//   uvar nStrength, then per team: u8 teamIndex (ALL_TEAMS order), svar round(elo * 10)
//   uvar nBracket, then per slot: u8 slotIndex (BRACKET_SLOTS), u8 teamIndex
//   (optional) uvar nBytes, then a bitmap over the picks above (bit k of byte k>>3 = pick k):
//     set when that game was already final at encode time, i.e. the pick is a deliberate
//     override. Lets decode tell those apart from picks on games that have been played since.
// Unknown trailing bytes are ignored so later versions can append sections.
import type { Game, Pick, Scenario, SeasonData, TeamId } from '../engine/types'
import { ALL_TEAMS } from '../engine/divisions'
import { emptyScenario } from '../engine/resolve'
import { ByteReader, ByteWriter, fromBase64Url, hash16, toBase64Url } from './codec'

export interface SavedScenario { id: string; name: string; savedAt: string; code: string }

export const SHARE_VERSION = 1
export const STORAGE_KEY = 'playoffsim.scenarios'
/** Resolution of user-entered probabilities in share codes. */
export const PROB_SCALE = 10000

const KIND = { home: 0, away: 1, tie: 2, score: 3, prob: 4 } as const

export const BRACKET_SLOTS: string[] = [
  ...(['AFC', 'NFC'] as const).flatMap((c) => ['WC-2', 'WC-3', 'WC-4', 'DIV-1', 'DIV-2', 'CONF'].map((s) => `${c}-${s}`)),
  'SB',
]

const TEAM_INDEX = new Map(ALL_TEAMS.map((t, i) => [t, i]))

function compareIds(a: string, b: string): number {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)
}

/** Games sorted by id: the index space used by share codes. */
function sortedGames(season: SeasonData): Game[] {
  return [...season.games].sort((a, b) => compareIds(a.id, b.id))
}

function scheduleHash(games: Game[]): number {
  return hash16(games.map((g) => g.id))
}

const isNonNegInt = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0

/** Compact, URL-safe encoding of a scenario. Picks on games not in `season` are dropped. */
export function encodeScenario(s: Scenario, season: SeasonData): string {
  const games = sortedGames(season)
  const w = new ByteWriter()
  w.u8(SHARE_VERSION)
  w.uvar(season.season)
  const h = scheduleHash(games)
  w.u8(h >> 8)
  w.u8(h & 0xff)

  const picks: { idx: number; kind: number; a?: number; b?: number }[] = []
  games.forEach((g, idx) => {
    const p = s.picks[g.id]
    if (!p) return
    switch (p.kind) {
      case 'winner':
        if (p.team === g.home) picks.push({ idx, kind: KIND.home })
        else if (p.team === g.away) picks.push({ idx, kind: KIND.away })
        break
      case 'tie':
        picks.push({ idx, kind: KIND.tie })
        break
      case 'score':
        if (isNonNegInt(p.home) && isNonNegInt(p.away))
          picks.push({ idx, kind: KIND.score, a: Math.round(p.home), b: Math.round(p.away) })
        break
      case 'prob':
        if (typeof p.homeProb === 'number' && Number.isFinite(p.homeProb))
          picks.push({ idx, kind: KIND.prob, a: Math.round(Math.min(1, Math.max(0, p.homeProb)) * PROB_SCALE) })
        break
    }
  })
  w.uvar(picks.length)
  let prev = -1
  for (const p of picks) {
    w.uvar((p.idx - prev - 1) * 8 + p.kind)
    prev = p.idx
    if (p.kind === KIND.score) { w.uvar(p.a!); w.uvar(p.b!) }
    else if (p.kind === KIND.prob) w.uvar(p.a!)
  }

  const strength = Object.entries(s.strength ?? {})
    .filter(([t, v]) => TEAM_INDEX.has(t) && typeof v === 'number' && Number.isFinite(v) && Math.round(v * 10) !== 0)
    .sort((a, b) => TEAM_INDEX.get(a[0])! - TEAM_INDEX.get(b[0])!)
  w.uvar(strength.length)
  for (const [t, v] of strength) {
    w.u8(TEAM_INDEX.get(t)!)
    w.svar(Math.round(v * 10))
  }

  const bracket = Object.entries(s.bracketPicks ?? {})
    .filter(([slot, t]) => BRACKET_SLOTS.includes(slot) && TEAM_INDEX.has(t))
    .sort((a, b) => BRACKET_SLOTS.indexOf(a[0]) - BRACKET_SLOTS.indexOf(b[0]))
  w.uvar(bracket.length)
  for (const [slot, t] of bracket) {
    w.u8(BRACKET_SLOTS.indexOf(slot))
    w.u8(TEAM_INDEX.get(t)!)
  }

  const mask = new Uint8Array((picks.length + 7) >> 3)
  picks.forEach((p, k) => { if (games[p.idx].status === 'final') mask[k >> 3] |= 1 << (k & 7) })
  w.uvar(mask.length)
  for (const b of mask) w.u8(b)
  return toBase64Url(w.toBytes())
}

/** "BUF 24-20 MIA" with the winner (or away team on a tie) first. */
export function describeResult(g: Game, homeScore: number, awayScore: number): string {
  return homeScore > awayScore
    ? `${g.home} ${homeScore}-${awayScore} ${g.away}`
    : `${g.away} ${awayScore}-${homeScore} ${g.home}`
}

/** True if `pick` on a final game says something different from the real result. */
function overridesReality(g: Game, p: Pick): boolean {
  if (g.status !== 'final' || g.homeScore == null || g.awayScore == null) return false
  const real = Math.sign(g.homeScore - g.awayScore)
  switch (p.kind) {
    case 'winner':
      return (p.team === g.home ? 1 : -1) !== real
    case 'tie':
      return real !== 0
    case 'score':
      return p.home !== g.homeScore || p.away !== g.awayScore
    case 'prob':
      return false
  }
}

/**
 * Decode. `warnings` are problems worth showing: a damaged or foreign link, a changed schedule,
 * or a pick on a game that has been played since the link was made and ended differently.
 * `notes` lists deliberate overrides of results that were already final when it was made.
 */
export function decodeScenario(code: string, season: SeasonData): { scenario: Scenario; warnings: string[]; notes: string[] } {
  const warnings: string[] = []
  const notes: string[] = []
  const scenario = emptyScenario()
  let r: ByteReader
  try {
    r = new ByteReader(fromBase64Url(code))
  } catch {
    return { scenario, warnings: ['This scenario link is damaged and could not be read.'], notes }
  }
  try {
    const version = r.u8()
    if (version !== SHARE_VERSION) {
      return { scenario, warnings: ['This scenario link was made by a different version of the app and could not be read.'], notes }
    }
    const year = r.uvar()
    if (year !== season.season) {
      return { scenario, warnings: [`This scenario is for the ${year} season, not ${season.season}. It was not loaded.`], notes }
    }
    const games = sortedGames(season)
    const h = (r.u8() << 8) | r.u8()
    if (h !== scheduleHash(games)) warnings.push('The schedule has changed since this scenario was made, so some picks may have moved to other games.')

    const n = r.uvar()
    let idx = -1
    let dropped = 0
    /** picks on final games that disagree with the real result, by pick position */
    const conflicts: { k: number; g: Game }[] = []
    for (let i = 0; i < n; i++) {
      const v = r.uvar()
      const kind = v % 8
      idx += Math.floor(v / 8) + 1
      let a = 0, b = 0
      if (kind === KIND.score) { a = r.uvar(); b = r.uvar() }
      else if (kind === KIND.prob) a = r.uvar()
      const g = games[idx]
      if (!g) { dropped++; continue }
      let pick: Pick
      switch (kind) {
        case KIND.home: pick = { kind: 'winner', team: g.home }; break
        case KIND.away: pick = { kind: 'winner', team: g.away }; break
        case KIND.tie: pick = { kind: 'tie' }; break
        case KIND.score: pick = { kind: 'score', home: a, away: b }; break
        case KIND.prob: pick = { kind: 'prob', homeProb: Math.min(1, a / PROB_SCALE) }; break
        default: dropped++; continue
      }
      scenario.picks[g.id] = pick
      if (overridesReality(g, pick)) conflicts.push({ k: i, g })
    }
    if (dropped) warnings.push(`${dropped} pick${dropped === 1 ? '' : 's'} could not be matched to this season's games.`)

    const ns = r.uvar()
    for (let i = 0; i < ns; i++) {
      const t = ALL_TEAMS[r.u8()]
      const v = r.svar() / 10
      if (t) scenario.strength[t] = v
    }
    const nb = r.uvar()
    for (let i = 0; i < nb; i++) {
      const slot = BRACKET_SLOTS[r.u8()]
      const t = ALL_TEAMS[r.u8()]
      if (slot && t) scenario.bracketPicks[slot] = t
    }

    // Which picks were made on games that were already final (absent in older links).
    let wasFinal: ((k: number) => boolean) | null = null
    if (!r.done) {
      const bytes = Array.from({ length: r.uvar() }, () => r.u8())
      wasFinal = (k) => ((bytes[k >> 3] ?? 0) >> (k & 7)) & 1 ? true : false
    }
    for (const { k, g } of conflicts) {
      const real = describeResult(g, g.homeScore!, g.awayScore!)
      if (wasFinal && !wasFinal(k)) warnings.push(`Played since: ${real}. Your pick was kept.`)
      else notes.push(`Override of ${real}`)
    }
  } catch {
    warnings.push('This scenario link looks cut off; only part of it was loaded.')
  }
  return { scenario, warnings, notes }
}

// ---------------- URL ----------------

function hashParams(): URLSearchParams | null {
  if (typeof location === 'undefined') return null
  const h = location.hash.replace(/^#/, '')
  return h ? new URLSearchParams(h) : null
}

/** Reads `#s=...` from location.hash, or null. */
export function scenarioFromUrl(season: SeasonData): { scenario: Scenario; warnings: string[]; notes: string[] } | null {
  const code = hashParams()?.get('s')
  if (!code) return null
  return decodeScenario(code, season)
}

/** Full shareable URL for the current page with `#s=...`. */
export function shareUrl(s: Scenario, season: SeasonData): string {
  const code = encodeScenario(s, season)
  return `${location.origin}${location.pathname}${location.search}#s=${code}`
}

/** Remove `#s=...` from the address bar without reloading (e.g. after the user edits the scenario). */
export function clearUrlScenario(): void {
  if (typeof location === 'undefined' || typeof history === 'undefined') return
  const p = hashParams()
  if (!p?.has('s')) return
  p.delete('s')
  const rest = p.toString()
  history.replaceState(history.state, '', `${location.pathname}${location.search}${rest ? `#${rest}` : ''}`)
}

// ---------------- saved scenarios ----------------

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

function readAll(): SavedScenario[] {
  const st = storage()
  if (!st) return []
  try {
    const v = JSON.parse(st.getItem(STORAGE_KEY) ?? '[]') as unknown
    if (!Array.isArray(v)) return []
    return v.filter(
      (x): x is SavedScenario =>
        !!x && typeof x.id === 'string' && typeof x.name === 'string' && typeof x.code === 'string' && typeof x.savedAt === 'string',
    )
  } catch {
    return []
  }
}

function writeAll(list: SavedScenario[]): void {
  const st = storage()
  if (!st) return
  try {
    st.setItem(STORAGE_KEY, JSON.stringify(list))
  } catch {
    /* quota or private mode: ignore */
  }
}

function newId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto
  if (c?.randomUUID) return c.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/** Saved scenarios, most recent first. */
export function listSaved(): SavedScenario[] {
  return readAll().sort((a, b) => b.savedAt.localeCompare(a.savedAt))
}

/** Save under `name`. Saving with an existing name (case-insensitive) overwrites that entry. */
export function saveScenario(name: string, s: Scenario, season: SeasonData): SavedScenario {
  const list = readAll()
  const clean = name.trim() || 'Untitled scenario'
  const existing = list.find((x) => x.name.toLowerCase() === clean.toLowerCase())
  const entry: SavedScenario = { id: existing?.id ?? newId(), name: clean, savedAt: new Date().toISOString(), code: encodeScenario(s, season) }
  writeAll([entry, ...list.filter((x) => x.id !== entry.id)])
  return entry
}

export function deleteSaved(id: string): void {
  writeAll(readAll().filter((x) => x.id !== id))
}

export function renameSaved(id: string, name: string): void {
  const clean = name.trim()
  if (!clean) return
  writeAll(readAll().map((x) => (x.id === id ? { ...x, name: clean } : x)))
}

export function loadSaved(id: string, season: SeasonData): { scenario: Scenario; warnings: string[]; notes: string[] } | null {
  const e = readAll().find((x) => x.id === id)
  return e ? decodeScenario(e.code, season) : null
}

// ---------------- image export ----------------

function isTransparent(c: string): boolean {
  return !c || c === 'transparent' || /rgba\([^)]*,\s*0(\.0+)?\s*\)$/.test(c)
}

function pageBackground(): string {
  const body = getComputedStyle(document.body).backgroundColor
  if (!isTransparent(body)) return body
  const root = getComputedStyle(document.documentElement).backgroundColor
  if (!isTransparent(root)) return root
  return matchMedia?.('(prefers-color-scheme: dark)').matches ? '#0b0f17' : '#ffffff'
}

/** Download a PNG of an element (2x pixel ratio, solid page background). */
export async function exportPng(el: HTMLElement, filename: string): Promise<void> {
  const { toPng } = await import('html-to-image')
  // includeQueryParams: every logo is an ESPN combiner URL that differs only in its query string;
  // without it html-to-image caches them under one key and draws the same logo everywhere.
  const dataUrl = await toPng(el, { pixelRatio: 2, backgroundColor: pageBackground(), cacheBust: true, includeQueryParams: true })
  const a = document.createElement('a')
  a.href = dataUrl
  a.download = /\.png$/i.test(filename) ? filename : `${filename}.png`
  document.body.appendChild(a)
  a.click()
  a.remove()
}
