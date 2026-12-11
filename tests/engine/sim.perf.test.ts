// Throughput check: 20,000 iterations with the real rules engine on the current snapshot.
import { describe, expect, it } from 'vitest'
import { runSimulation } from '../../src/engine/simulate'
import { undecidedGames } from '../../src/engine/resolve'
import type { Scenario } from '../../src/engine/types'
import { testSeason } from './simFixture'

describe('simulation performance', () => {
  it('runs 20,000 iterations', () => {
    const season = testSeason()
    const scenario: Scenario = { picks: {}, strength: {}, bracketPicks: {} }
    runSimulation({ season, odds: null, scenario, iterations: 500 }) // warm up JIT
    const n = 20000
    const out = runSimulation({ season, odds: null, scenario, iterations: n })
    const perSec = Math.round(n / (out.elapsedMs / 1000))
    console.log(`[sim perf] ${n} iterations, ${undecidedGames(season, scenario).length} undecided games: ${Math.round(out.elapsedMs)} ms (${perSec} it/s)`)
    expect(out.iterations).toBe(n)
    expect(out.elapsedMs).toBeLessThan(120000)
  }, 180000)
})
