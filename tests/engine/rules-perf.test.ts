// Micro-benchmark: the simulator calls seedLeague(results, { explain: false }) ~20,000 times per run.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import type { GameResult } from '../../src/engine/types'
import { seedLeague } from '../../src/engine/seeding'
import { draftOrder } from '../../src/engine/draft'

const base: GameResult[] = JSON.parse(readFileSync(new URL('../fixtures/season-2024.json', import.meta.url), 'utf8')).regular

/** Random full seasons on the real 2024 schedule (coin-flip winners, ~0.3% ties, random margins). */
function variants(count: number): GameResult[][] {
  let s = 12345
  const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 2 ** 32)
  const out: GameResult[][] = []
  for (let v = 0; v < count; v++)
    out.push(base.map((g) => {
      const tie = rnd() < 0.003
      const lose = 10 + Math.floor(rnd() * 14)
      const m = tie ? 0 : 1 + Math.floor(rnd() * 17)
      const homeWins = rnd() < 0.55
      return { ...g, homeScore: homeWins ? lose + m : lose, awayScore: homeWins ? lose : lose + m, generatedScore: true }
    }))
  return out
}

it('seedLeague(explain:false) averages well under 0.5 ms on a full 272-game season', () => {
  const vs = variants(500)
  for (let i = 0; i < 2000; i++) seedLeague(vs[i % vs.length], { explain: false }) // warm up
  const iters = 20000
  const t0 = performance.now()
  for (let i = 0; i < iters; i++) seedLeague(vs[i % vs.length], { explain: false })
  const avg = (performance.now() - t0) / iters
  const d0 = performance.now()
  for (let i = 0; i < 5000; i++) {
    const r = vs[i % vs.length]
    draftOrder(r, seedLeague(r, { explain: false }), {})
  }
  const avgDraft = (performance.now() - d0) / 5000
  console.log(`seedLeague avg ${(avg * 1000).toFixed(1)} µs; seedLeague+draftOrder avg ${(avgDraft * 1000).toFixed(1)} µs`)
  expect(avg).toBeLessThan(0.5)
})

it('random seasons always produce 7 distinct seeds per conference and 4 division winners', () => {
  for (const r of variants(300)) {
    const s = seedLeague(r, { explain: true })
    for (const c of ['AFC', 'NFC'] as const) {
      const teams = [...s[c].seeds.map((x) => x.team), ...s[c].others]
      expect(new Set(teams).size).toBe(16)
      expect(s[c].seeds.filter((x) => x.divisionWinner)).toHaveLength(4)
      // seeds are in non-increasing win percentage within winners and within wild cards
      const p = s[c].seeds.map((x) => s.records[x.team].pct)
      for (let k = 1; k < 4; k++) expect(p[k]).toBeLessThanOrEqual(p[k - 1])
      for (let k = 5; k < 7; k++) expect(p[k]).toBeLessThanOrEqual(p[k - 1])
    }
    const fast = seedLeague(r, { explain: false })
    expect(fast.AFC.seeds.map((x) => x.team)).toEqual(s.AFC.seeds.map((x) => x.team))
    expect(fast.NFC.others).toEqual(s.NFC.others)
  }
})
