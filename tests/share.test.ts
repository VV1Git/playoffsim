import { beforeEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Pick, Scenario, SeasonData } from '../src/engine/types'
import { ALL_TEAMS } from '../src/engine/divisions'
import { emptyScenario } from '../src/engine/resolve'
import {
  BRACKET_SLOTS, decodeScenario, deleteSaved, encodeScenario, listSaved, loadSaved, renameSaved, saveScenario,
} from '../src/share'
import { ByteReader, ByteWriter, fromBase64Url, toBase64Url } from '../src/share/codec'

const season = JSON.parse(readFileSync(resolve(__dirname, '../public/data/season.json'), 'utf8')) as SeasonData

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function randomScenario(seed: number, density: number): Scenario {
  const r = rng(seed)
  const s = emptyScenario()
  for (const g of season.games) {
    if (r() > density) continue
    const k = Math.floor(r() * 5)
    let p: Pick
    if (k === 0) p = { kind: 'winner', team: g.home }
    else if (k === 1) p = { kind: 'winner', team: g.away }
    else if (k === 2) p = { kind: 'tie' }
    else if (k === 3) p = { kind: 'score', home: Math.floor(r() * 60), away: Math.floor(r() * 300) }
    else p = { kind: 'prob', homeProb: Math.round(r() * 10000) / 10000 }
    s.picks[g.id] = p
  }
  for (const t of ALL_TEAMS) if (r() < 0.2) s.strength[t] = Math.round((r() - 0.5) * 2000) / 10
  for (const slot of BRACKET_SLOTS) if (r() < 0.4) s.bracketPicks[slot] = ALL_TEAMS[Math.floor(r() * 32)]
  return s
}

describe('codec', () => {
  it('round-trips varints and base64url', () => {
    const vals = [0, 1, 127, 128, 300, 16383, 16384, 2 ** 31, 2 ** 40 + 5]
    const w = new ByteWriter()
    for (const v of vals) { w.uvar(v); w.svar(-v) }
    const bytes = w.toBytes()
    const code = toBase64Url(bytes)
    expect(code).toMatch(/^[A-Za-z0-9_-]*$/)
    const rd = new ByteReader(fromBase64Url(code))
    for (const v of vals) { expect(rd.uvar()).toBe(v); expect(rd.svar()).toBe(-v || 0) }
    expect(rd.done).toBe(true)
  })
})

describe('scenario share codes', () => {
  it('round-trips an empty scenario in a short code', () => {
    const code = encodeScenario(emptyScenario(), season)
    expect(code.length).toBeLessThan(16)
    const { scenario, warnings } = decodeScenario(code, season)
    expect(scenario).toEqual(emptyScenario())
    expect(warnings).toEqual([])
  })

  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])('round-trips random scenario %i', (seed) => {
    const s = randomScenario(seed, seed % 2 ? 0.3 : 1)
    const code = encodeScenario(s, season)
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/)
    const { scenario } = decodeScenario(code, season)
    expect(scenario).toEqual(s)
  })

  it('keeps every-game picks compact', () => {
    const s = emptyScenario()
    for (const g of season.games) if (g.status !== 'final') s.picks[g.id] = { kind: 'winner', team: g.home }
    expect(encodeScenario(s, season).length).toBeLessThan(200)
  })

  it('treats overrides of results that were final when shared as notes, not warnings', () => {
    const final = season.games.find((g) => g.status === 'final' && g.homeScore !== g.awayScore)!
    const loser = final.homeScore! > final.awayScore! ? final.away : final.home
    const s = emptyScenario()
    s.picks[final.id] = { kind: 'winner', team: loser }
    const { scenario, warnings, notes } = decodeScenario(encodeScenario(s, season), season)
    expect(scenario.picks[final.id]).toEqual({ kind: 'winner', team: loser })
    expect(warnings).toEqual([])
    expect(notes).toHaveLength(1)
  })

  it('warns when a picked game has since gone final the other way', () => {
    const final = season.games.find((g) => g.status === 'final' && g.homeScore !== g.awayScore)!
    const loser = final.homeScore! > final.awayScore! ? final.away : final.home
    const winner = loser === final.home ? final.away : final.home
    const s = emptyScenario()
    s.picks[final.id] = { kind: 'winner', team: loser }
    // shared while the game was still to be played
    const before = { ...season, games: season.games.map((g) => (g.id === final.id ? { ...g, status: 'scheduled' as const, homeScore: undefined, awayScore: undefined } : g)) }
    const { scenario, warnings, notes } = decodeScenario(encodeScenario(s, before), season)
    expect(scenario.picks[final.id]).toEqual({ kind: 'winner', team: loser })
    expect(notes).toEqual([])
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toMatch(new RegExp(`^Played since: ${winner} \\d+-\\d+ ${loser}`))
  })

  it('does not warn when a pick agrees with reality', () => {
    const final = season.games.find((g) => g.status === 'final' && g.homeScore !== g.awayScore)!
    const winner = final.homeScore! > final.awayScore! ? final.home : final.away
    const s = emptyScenario()
    s.picks[final.id] = { kind: 'winner', team: winner }
    expect(decodeScenario(encodeScenario(s, season), season).warnings).toEqual([])
  })

  it('rejects other seasons and damaged codes without throwing', () => {
    const code = encodeScenario(randomScenario(42, 0.5), season)
    const other = { ...season, season: season.season + 1 }
    const res = decodeScenario(code, other)
    expect(res.scenario).toEqual(emptyScenario())
    expect(res.warnings[0]).toMatch(/season/)
    expect(decodeScenario('!!!', season).warnings).toHaveLength(1)
    expect(decodeScenario(code.slice(0, code.length - 20), season).warnings.length).toBeGreaterThan(0)
  })

  it('flags a changed schedule', () => {
    const s = randomScenario(7, 0.2)
    const code = encodeScenario(s, season)
    const changed = { ...season, games: season.games.slice(1) }
    expect(decodeScenario(code, changed).warnings.some((w) => /schedule/.test(w))).toBe(true)
  })
})

describe('saved scenarios', () => {
  beforeEach(() => {
    const store = new Map<string, string>()
    ;(globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    }
  })

  it('saves, lists, renames, loads and deletes', () => {
    const a = randomScenario(1, 0.1)
    const saved = saveScenario('My picks', a, season)
    expect(listSaved().map((x) => x.name)).toEqual(['My picks'])
    expect(loadSaved(saved.id, season)?.scenario.strength).toEqual(a.strength)
    const again = saveScenario('my picks', randomScenario(2, 0.1), season)
    expect(again.id).toBe(saved.id)
    expect(listSaved()).toHaveLength(1)
    renameSaved(saved.id, 'Bills run')
    expect(listSaved()[0].name).toBe('Bills run')
    deleteSaved(saved.id)
    expect(listSaved()).toEqual([])
    expect(loadSaved(saved.id, season)).toBeNull()
  })
})
