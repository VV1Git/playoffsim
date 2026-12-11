import { describe, expect, it } from 'vitest'
import { ago, pct, pctPair, pts, recordStr } from './format'
import { parseOdds } from './games/GameEditor'

describe('ui format', () => {
  it('formats percentages compactly', () => {
    expect(pct(0)).toBe('0%')
    expect(pct(1)).toBe('100%')
    expect(pct(0.004)).toBe('<1%')
    expect(pct(0.996)).toBe('>99%')
    expect(pct(0.623)).toBe('62%')
    expect(pct(undefined)).toBe('–')
  })
  it('two-way percentages add up to 100', () => {
    expect(pctPair(0.615)).toEqual(['38%', '62%'])
    expect(pctPair(0.384)).toEqual(['62%', '38%'])
    expect(pctPair(0.925)).toEqual(['7%', '93%'])
    expect(pctPair(0.002)).toEqual(['>99%', '<1%'])
    for (let p = 0.01; p < 0.99; p += 0.0137) {
      const [a, h] = pctPair(p).map((x) => Number(x.replace('%', '')))
      expect(a + h).toBe(100)
    }
  })
  it('formats swings and records', () => {
    expect(pts(0.082)).toBe('+8.2')
    expect(pts(-0.03)).toBe('−3.0')
    expect(recordStr({ w: 7, l: 4, t: 1 } as never)).toBe('7-4-1')
  })
  it('formats relative time', () => {
    const now = Date.parse('2026-12-10T12:00:00Z')
    expect(ago('2026-12-10T11:00:00Z', now)).toBe('1h ago')
    expect(ago('2026-12-10T11:59:30Z', now)).toBe('just now')
  })
})

describe('parseOdds', () => {
  it('parses win %, moneyline and spread for the home team', () => {
    expect(parseOdds('pct', '60')).toBeCloseTo(0.6)
    expect(parseOdds('pct', '0')).toBeNull()
    // single-sided lines lose the book's margin: -110 is a coin flip
    expect(parseOdds('ml', '-110')).toBeCloseTo(0.5, 3)
    expect(parseOdds('ml', '-150')).toBeCloseTo(0.6 / (220 / 210), 4)
    expect(parseOdds('ml', '+150')).toBeCloseTo(0.4 / (220 / 210), 4)
    // odds typed for the away team come back as P(home)
    expect(parseOdds('ml', '-110', 'away')).toBeCloseTo(0.5, 3)
    expect(parseOdds('pct', '70', 'away')).toBeCloseTo(0.3)
    expect(parseOdds('spread', '-3.5', 'away')!).toBeLessThan(0.5)
    expect(parseOdds('ml', '50')).toBeNull()
    expect(parseOdds('spread', '-3.5')!).toBeGreaterThan(0.5)
    expect(parseOdds('spread', '3.5')!).toBeLessThan(0.5)
    expect(parseOdds('spread', 'abc')).toBeNull()
  })
})
