import { describe, expect, it } from 'vitest'
import {
  ELO_MEAN, HOME_FIELD_ELO, baseRatings, eloDiffToProb, movMultiplier, probToEloDiff, probToSpread, ratings, spreadToProb, updateElo, winProb,
} from '../../src/engine/elo'
import {
  americanToProb, devig, devigAmerican, formatPct, formatSpread, parseAmerican, probToAmerican, probToAmericanNumber,
} from '../../src/engine/odds'
import { syntheticSeason } from './simFixture'

describe('elo', () => {
  it('win probability basics', () => {
    expect(winProb(1505, 1505, true)).toBeCloseTo(0.5, 10)
    expect(winProb(1505, 1505, false)).toBeCloseTo(eloDiffToProb(HOME_FIELD_ELO), 10)
    expect(winProb(1600, 1500, true)).toBeCloseTo(1 / (1 + 10 ** (-100 / 400)), 10)
    expect(winProb(1600, 1500, true) + winProb(1500, 1600, true)).toBeCloseTo(1, 10)
  })

  it('prob <-> elo diff <-> spread round trips', () => {
    for (const p of [0.02, 0.1, 0.35, 0.5, 0.62, 0.9, 0.99]) {
      expect(eloDiffToProb(probToEloDiff(p))).toBeCloseTo(p, 9)
      expect(spreadToProb(probToSpread(p))).toBeCloseTo(p, 9)
    }
    for (const s of [-14, -3.5, 0, 2.5, 7, 10]) expect(probToSpread(spreadToProb(s))).toBeCloseTo(s, 6)
    expect(probToSpread(0.5)).toBeCloseTo(0, 10)
    // 25 Elo per point: 48 Elo home field ~ 1.92 points
    expect(probToSpread(winProb(1505, 1505))).toBeCloseTo(48 / 25, 6)
  })

  it('updates are zero-sum, move toward the winner, scale with margin', () => {
    const r: Record<string, number> = { A: 1505, B: 1505 }
    updateElo(r, 'A', 'B', 30, 10, true)
    expect(r.A + r.B).toBeCloseTo(3010, 9)
    expect(r.A).toBeGreaterThan(1505)
    const small: Record<string, number> = { A: 1505, B: 1505 }
    updateElo(small, 'A', 'B', 13, 10, true)
    expect(r.A - 1505).toBeGreaterThan(small.A - 1505)
    expect(movMultiplier(20, 0)).toBeCloseTo(Math.log(21), 9)
    // favourite winning moves less than an upset of the same margin
    const fav: Record<string, number> = { A: 1600, B: 1500 }
    const up: Record<string, number> = { A: 1500, B: 1600 }
    updateElo(fav, 'A', 'B', 24, 10, true)
    updateElo(up, 'A', 'B', 24, 10, true)
    expect(up.A - 1500).toBeGreaterThan(fav.A - 1600)
  })

  it('season ratings: mean preserved, strength applied', () => {
    const s = syntheticSeason()
    const r = baseRatings(s)
    const vals = Object.values(r)
    expect(vals.reduce((a, b) => a + b, 0) / vals.length).toBeCloseTo(ELO_MEAN, 6)
    const r2 = ratings(s, { picks: {}, strength: { KC: 50 }, bracketPicks: {} })
    expect(r2.KC - r.KC).toBeCloseTo(50, 9)
  })
})

describe('odds', () => {
  it('american <-> prob', () => {
    expect(americanToProb(150)).toBeCloseTo(0.4, 10)
    expect(americanToProb(-180)).toBeCloseTo(180 / 280, 10)
    expect(americanToProb(100)).toBeCloseTo(0.5, 10)
    expect(probToAmerican(0.4)).toBe('+150')
    expect(probToAmerican(180 / 280)).toBe('-180')
    expect(probToAmerican(0.5)).toBe('+100')
    for (const a of [-450, -180, -110, 105, 150, 320]) expect(probToAmericanNumber(americanToProb(a))).toBe(a)
  })

  it('parses and de-vigs', () => {
    expect(parseAmerican('+150')).toBe(150)
    expect(parseAmerican('-180')).toBe(-180)
    expect(parseAmerican('EVEN')).toBe(100)
    expect(parseAmerican('50')).toBeNull()
    expect(parseAmerican('abc')).toBeNull()
    expect(devig([0.55, 0.5]).reduce((a, b) => a + b)).toBeCloseTo(1, 10)
    expect(devigAmerican(-110, -110)).toBeCloseTo(0.5, 10)
    expect(devigAmerican(-200, 170)).toBeGreaterThan(0.6)
  })

  it('formats', () => {
    expect(formatPct(0.634)).toBe('63%')
    expect(formatPct(0.001)).toBe('<1%')
    expect(formatPct(0)).toBe('0%')
    expect(formatPct(1)).toBe('100%')
    expect(formatSpread(3.4)).toBe('-3.5')
    expect(formatSpread(-7)).toBe('+7')
    expect(formatSpread(0.1)).toBe('PK')
  })
})
