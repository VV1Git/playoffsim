import { describe, expect, it } from 'vitest'
import { bracketView, divisionalPairs, simulateBracket, validBracketPicks, BRACKET_SLOTS } from '../../src/engine/playoffs'
import { mulberry32 } from '../../src/engine/rng'

const AFC = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7']
const NFC = ['N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7']
const seeds = { AFC, NFC }
const half = () => 0.5
const bySlot = (gs: ReturnType<typeof bracketView>) => Object.fromEntries(gs.map((g) => [g.slot, g]))

describe('bracketView', () => {
  it('empty picks: 13 games, only wild card and bye known', () => {
    const gs = bracketView(seeds, {}, half)
    expect(gs.map((g) => g.slot).sort()).toEqual([...BRACKET_SLOTS].sort())
    const b = bySlot(gs)
    expect(b['AFC-WC-2']).toMatchObject({ home: 'A2', away: 'A7', homeSeed: 2, awaySeed: 7, homeProb: 0.5 })
    expect(b['AFC-WC-4']).toMatchObject({ home: 'A4', away: 'A5' })
    expect(b['AFC-DIV-1']).toMatchObject({ home: 'A1', homeSeed: 1 })
    expect(b['AFC-DIV-1'].away).toBeUndefined()
    expect(b['AFC-DIV-1'].homeProb).toBeUndefined()
    expect(b['AFC-DIV-2'].home).toBeUndefined()
    expect(b['AFC-CONF'].home).toBeUndefined()
    expect(b.SB.home).toBeUndefined()
    expect(b.SB.conference).toBeNull()
  })

  it('reseeds: #1 hosts the lowest remaining seed', () => {
    const b = bySlot(bracketView(seeds, { 'AFC-WC-2': 'A2', 'AFC-WC-3': 'A6', 'AFC-WC-4': 'A5' }, half))
    expect(b['AFC-DIV-1']).toMatchObject({ home: 'A1', away: 'A6', awaySeed: 6 })
    expect(b['AFC-DIV-2']).toMatchObject({ home: 'A2', away: 'A5' })
    const c = bySlot(bracketView(seeds, { 'AFC-WC-2': 'A7' }, half))
    // 7 advancing is the lowest possible seed whatever else happens
    expect(c['AFC-DIV-1']).toMatchObject({ home: 'A1', away: 'A7' })
    expect(c['AFC-DIV-2'].home).toBeUndefined()
    expect(divisionalPairs([2, 3, 4])).toEqual({ div1: [1, 4], div2: [2, 3] })
  })

  it('full picks flow to the Super Bowl; stale picks are dropped', () => {
    const picks = {
      'AFC-WC-2': 'A2', 'AFC-WC-3': 'A3', 'AFC-WC-4': 'A5', 'AFC-DIV-1': 'A5', 'AFC-DIV-2': 'A2', 'AFC-CONF': 'A5',
      'NFC-WC-2': 'N7', 'NFC-WC-3': 'N3', 'NFC-WC-4': 'N4', 'NFC-DIV-1': 'N1', 'NFC-DIV-2': 'N3', 'NFC-CONF': 'N3',
      SB: 'N3',
    }
    const b = bySlot(bracketView(seeds, picks, (h, a, n) => (n ? 0.4 : 0.6)))
    expect(b['AFC-DIV-1']).toMatchObject({ home: 'A1', away: 'A5', winner: 'A5' })
    expect(b['AFC-CONF']).toMatchObject({ home: 'A2', away: 'A5', winner: 'A5', homeProb: 0.6 })
    expect(b['NFC-DIV-1']).toMatchObject({ home: 'N1', away: 'N7', winner: 'N1' })
    expect(b['NFC-DIV-2']).toMatchObject({ home: 'N3', away: 'N4', winner: 'N3' })
    expect(b.SB).toMatchObject({ home: 'A5', away: 'N3', homeSeed: 5, awaySeed: 3, winner: 'N3', homeProb: 0.4 })

    // change a wild card pick: DIV-1 opponent changes, A5's DIV pick is no longer valid
    const changed = { ...picks, 'AFC-WC-4': 'A4' }
    const c = bySlot(bracketView(seeds, changed, half))
    expect(c['AFC-DIV-1']).toMatchObject({ home: 'A1', away: 'A4' })
    expect(c['AFC-DIV-1'].winner).toBeUndefined()
    expect(c['AFC-CONF'].away).toBeUndefined()
    expect(c['AFC-CONF'].winner).toBeUndefined()
    expect(c.SB.home).toBeUndefined()
    expect(c.SB.winner).toBeUndefined()
    const valid = validBracketPicks(seeds, changed)
    expect(valid['AFC-DIV-1']).toBeUndefined()
    expect(valid['AFC-DIV-2']).toBe('A2')
    expect(valid['NFC-CONF']).toBe('N3')
    expect(valid.SB).toBeUndefined()
  })
})

describe('simulateBracket', () => {
  it('fills rounds reached and honours valid picks', () => {
    const rng = mulberry32(1)
    const counts: Record<string, number> = {}
    for (let i = 0; i < 2000; i++) {
      const reached: Record<string, number> = {}
      const champ = simulateBracket(seeds, { 'AFC-WC-2': 'A7', 'NFC-CONF': 'N6' }, half, rng.next, reached)
      expect(Object.keys(reached)).toHaveLength(14)
      expect(reached[champ]).toBe(5)
      expect(Object.values(reached).filter((r) => r === 5)).toHaveLength(1)
      expect(Object.values(reached).filter((r) => r === 4)).toHaveLength(1)
      expect(Object.values(reached).filter((r) => r === 1)).toHaveLength(6)
      expect(reached.A7).toBeGreaterThanOrEqual(2)
      expect(reached.A2).toBe(1)
      expect(reached.A1).toBeGreaterThanOrEqual(2)
      counts[champ] = (counts[champ] ?? 0) + 1
      // N6 only wins the NFC when it actually reaches the title game
      if (reached.N6 >= 3) expect(reached.N6).toBeGreaterThanOrEqual(4)
    }
    expect(counts.A2 ?? 0).toBe(0)
  })
})
