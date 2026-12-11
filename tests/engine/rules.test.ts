// Hand-built fixtures for each NFL tie-breaking rule.
import { describe, expect, it } from 'vitest'
import type { GameResult, TeamId } from '../../src/engine/types'
import { seedLeague } from '../../src/engine/seeding'
import { draftOrder } from '../../src/engine/draft'
import { COIN, TEAM_INDEX, computeRecords } from '../../src/engine/standings'

let n = 0
const g = (home: TeamId, away: TeamId, hs: number, as: number, generated = false): GameResult => {
  n++
  const r: GameResult = { gameId: `g${n}`, week: (n % 18) + 1, home, away, homeScore: hs, awayScore: as }
  if (generated) r.generatedScore = true
  return r
}
/** winner beats loser (winner at home) */
const W = (winner: TeamId, loser: TeamId, ws = 24, ls = 17) => g(winner, loser, ws, ls)
/** AFC division winners clinched at 2-0 by beating a division mate twice */
const afcLeaders = () => [W('BUF', 'NE'), W('BUF', 'NE'), W('BAL', 'CLE'), W('BAL', 'CLE'), W('HOU', 'JAX'), W('HOU', 'JAX'), W('KC', 'LV'), W('KC', 'LV')]
const NFC_POOL = ['DAL', 'NYG', 'PHI', 'WSH', 'CHI', 'DET', 'GB', 'MIN', 'ATL', 'CAR', 'NO', 'TB', 'ARI', 'LAR', 'SF', 'SEA']
let pool = 0
/** `w` wins and `l` losses for `team` against rotating NFC opponents */
const nfc = (team: TeamId, w: number, l: number): GameResult[] => {
  const out: GameResult[] = []
  for (let i = 0; i < w; i++) out.push(W(team, NFC_POOL[pool++ % 16]))
  for (let i = 0; i < l; i++) out.push(W(NFC_POOL[pool++ % 16], team))
  return out
}
const seeds = (s: ReturnType<typeof seedLeague>, c: 'AFC' | 'NFC') => s[c].seeds.map((x) => x.team)

describe('records', () => {
  it('counts ties as half a win', () => {
    const r = computeRecords([g('BUF', 'MIA', 20, 20), W('BUF', 'NYJ')])
    expect(r.BUF).toMatchObject({ w: 1, l: 0, t: 1, divW: 1, divT: 1, confW: 1, confT: 1, pf: 44, pa: 37 })
    expect(r.BUF.pct).toBe(0.75)
    expect(r.MIA.pct).toBe(0.5)
    expect(r.BUF.streak).toBe('W1')
  })
})

describe('division ties, two clubs', () => {
  it('head-to-head', () => {
    const s = seedLeague([W('BUF', 'MIA'), W('KC', 'BUF'), W('MIA', 'NYJ'), W('DEN', 'NE')])
    expect(s.divisions['AFC East'].order.slice(0, 2)).toEqual(['BUF', 'MIA'])
    const r = s.divisions['AFC East'].reasons[0]
    expect(r.rule).toBe('Head-to-head')
    expect(r.winner).toBe('BUF')
    expect(r.detail).toBe('BUF 1-0 vs MIA 0-1')
  })

  it('division record', () => {
    const s = seedLeague([
      W('BUF', 'MIA'), W('MIA', 'BUF'), W('BUF', 'NE'), W('BUF', 'NYJ'), W('KC', 'BUF'), W('DEN', 'BUF'),
      W('NE', 'MIA'), W('MIA', 'NYJ'), W('MIA', 'KC'), W('DEN', 'MIA'), W('LV', 'NE'), W('LAC', 'NE'),
    ])
    expect(s.records.BUF.pct).toBe(s.records.MIA.pct)
    expect(s.divisions['AFC East'].order).toEqual(['BUF', 'MIA', 'NE', 'NYJ'])
    expect(s.divisions['AFC East'].reasons[0]).toMatchObject({ rule: 'Division record', winner: 'BUF', detail: 'BUF 3-1 vs MIA 2-2 in division' })
  })

  it('common games', () => {
    const s = seedLeague([
      W('BUF', 'MIA'), W('MIA', 'BUF'), W('BUF', 'NE'), W('NYJ', 'BUF'), W('BUF', 'KC'), W('DEN', 'BUF'),
      W('MIA', 'NYJ'), W('NE', 'MIA'), W('KC', 'MIA'), W('MIA', 'LV'),
      W('LAC', 'NE'), W('LV', 'NE'), W('LAC', 'NYJ'), W('LV', 'NYJ'),
    ])
    expect(s.divisions['AFC East'].order.slice(0, 2)).toEqual(['BUF', 'MIA'])
    expect(s.divisions['AFC East'].reasons[0]).toMatchObject({ rule: 'Common games', winner: 'BUF', detail: 'BUF 2-1 vs MIA 1-2 in common games' })
  })
})

describe('division ties, three clubs', () => {
  it('restarts at step 1 of the two-club format after an elimination', () => {
    // BUF, MIA, NYJ all 2-2 and 1-1 among themselves; NYJ is eliminated on division record.
    // The restart sends BUF vs MIA back to head-to-head (BUF won). Continuing to common games instead
    // would have picked MIA, so this checks the restart rule.
    const s = seedLeague([
      W('BUF', 'MIA'), W('NYJ', 'BUF'), W('MIA', 'NYJ'), W('BUF', 'NE'), W('MIA', 'NE'), W('NE', 'NYJ'),
      W('KC', 'BUF'), W('KC', 'MIA'), W('NYJ', 'KC'),
    ])
    const d = s.divisions['AFC East']
    expect(d.order).toEqual(['BUF', 'MIA', 'NYJ', 'NE'])
    expect(d.reasons.map((r) => r.rule)).toEqual(['Division record', 'Head-to-head', 'Head-to-head'])
    expect(d.reasons[0].detail).toContain('(NYJ out)')
    expect(d.reasons[1].detail).toBe('BUF 1-0 vs MIA 0-1')
  })

  it('a club that wins outright advances, and the rest restart', () => {
    // BUF beats MIA and NYJ; MIA and NYJ split. BUF, MIA, NYJ all 2-2.
    const s = seedLeague([
      W('BUF', 'MIA'), W('BUF', 'NYJ'), W('MIA', 'NYJ'), W('NYJ', 'MIA'),
      W('KC', 'BUF'), W('DEN', 'BUF'), W('MIA', 'LV'), W('NYJ', 'LAC'), W('LV', 'NE'),
    ])
    const d = s.divisions['AFC East']
    expect(d.order.slice(0, 3)).toEqual(['BUF', expect.any(String), expect.any(String)])
    expect(d.reasons[0]).toMatchObject({ rule: 'Head-to-head', winner: 'BUF', teams: expect.arrayContaining(['BUF', 'MIA', 'NYJ']) })
    expect(d.reasons[0].detail).toContain('in games among them')
    // the MIA/NYJ restart starts again at head-to-head (1-1), so it is not decided there
    expect(d.reasons[1].teams.sort()).toEqual(['MIA', 'NYJ'])
    expect(d.reasons[1].rule).not.toBe('Head-to-head')
  })
})

describe('wild card ties', () => {
  it('reduces same-division clubs to the top-ranked one before comparing', () => {
    // MIA, NYJ (both AFC East) and PIT tied at 5-4 for seeds 5-7. MIA swept NYJ, so NYJ is not
    // considered until MIA is placed. PIT beat MIA -> PIT is seed 5. Comparing all three on conference
    // record instead would have put NYJ first.
    const s = seedLeague([
      ...afcLeaders(),
      W('MIA', 'NYJ'), W('MIA', 'NYJ'), W('PIT', 'MIA'), ...nfc('MIA', 3, 3),
      W('NYJ', 'PIT'), W('NYJ', 'CIN'), W('NYJ', 'DEN'), W('NYJ', 'LAC'), W('NYJ', 'TEN'), ...nfc('NYJ', 0, 2),
      ...nfc('PIT', 4, 3),
    ])
    expect(seeds(s, 'AFC').slice(4)).toEqual(['PIT', 'MIA', 'NYJ'])
    expect(s.AFC.seeds[4].reasons.map((r) => r.rule)).toEqual(['Head-to-head'])
    expect(s.AFC.seeds[5].reasons[0]).toMatchObject({ rule: 'Division tiebreaker', winner: 'MIA' })
  })

  it('three clubs: head-to-head counts only as a sweep', () => {
    // MIA beat PIT, PIT beat IND, MIA and IND did not play. MIA has the best head-to-head percentage
    // but swept nobody, so conference record decides: IND (4-1) first.
    const s = seedLeague([
      ...afcLeaders(),
      W('MIA', 'PIT'), W('TEN', 'MIA'), W('LV', 'MIA'), W('CLE', 'MIA'), ...nfc('MIA', 4, 0),
      W('PIT', 'IND'), W('PIT', 'DEN'), W('PIT', 'JAX'), ...nfc('PIT', 2, 2),
      W('IND', 'NYJ'), W('IND', 'LAC'), W('IND', 'NE'), W('IND', 'KC'), ...nfc('IND', 1, 2),
      ...nfc('TEN', 0, 3), ...nfc('LV', 0, 3), ...nfc('CLE', 0, 3),
    ])
    for (const t of ['MIA', 'PIT', 'IND']) expect(s.records[t].pct).toBeCloseTo(5 / 8)
    expect(seeds(s, 'AFC').slice(4)).toEqual(['IND', 'MIA', 'PIT'])
    expect(s.AFC.seeds[4].reasons[0]).toMatchObject({ rule: 'Conference record', winner: 'IND' })
    // the remaining two restart at the two-club format: plain head-to-head
    expect(s.AFC.seeds[5].reasons[0]).toMatchObject({ rule: 'Head-to-head', winner: 'MIA' })
  })

  it('three clubs: a sweep decides', () => {
    const s = seedLeague([
      ...afcLeaders(),
      W('MIA', 'PIT'), W('MIA', 'IND'), W('IND', 'PIT'), W('TEN', 'MIA'), W('LV', 'MIA'), ...nfc('MIA', 1, 0),
      W('PIT', 'DEN'), W('PIT', 'JAX'), ...nfc('PIT', 1, 0),
      W('IND', 'NYJ'), ...nfc('IND', 1, 1),
      ...nfc('TEN', 0, 2), ...nfc('LV', 0, 2),
    ])
    expect(seeds(s, 'AFC').slice(4)).toEqual(['MIA', 'IND', 'PIT'])
    expect(s.AFC.seeds[4].reasons[0]).toMatchObject({ rule: 'Head-to-head sweep', winner: 'MIA', detail: 'MIA beat PIT, IND (sweep)' })
  })

  it('three clubs: a club that lost to each of the others is eliminated', () => {
    const s = seedLeague([
      ...afcLeaders(),
      W('MIA', 'PIT'), W('IND', 'PIT'), ...nfc('MIA', 1, 1), ...nfc('IND', 1, 1), ...nfc('PIT', 4, 0),
    ])
    expect(s.AFC.seeds[4].reasons[0]).toMatchObject({ rule: 'Head-to-head sweep', detail: 'PIT lost to MIA, IND (swept, out)' })
    expect(s.AFC.seeds[6].team).toBe('PIT')
  })

  const sovFixture = (fourCommon: boolean) => [
    ...afcLeaders(),
    // MIA beats the common opponents, PIT loses to them
    W('MIA', 'DAL'), W('MIA', 'NYG'), W('MIA', 'PHI'), W('DAL', 'PIT'), W('NYG', 'PIT'), W('PHI', 'PIT'),
    ...(fourCommon ? [W('MIA', 'WSH'), W('WSH', 'PIT'), W('CHI', 'MIA'), W('MIA', 'ATL'), W('PIT', 'CAR')] : [W('MIA', 'CHI')]),
    W('GB', 'MIA'), W('MIN', 'MIA'), W('DET', 'MIA'),
    // PIT beats teams with winning records (better strength of victory)
    W('PIT', 'SF'), W('PIT', 'SEA'), W('PIT', 'LAR'), W('PIT', 'ARI'),
    W('SF', 'CAR'), W('SF', 'TB'), W('SEA', 'CAR'), W('SEA', 'TB'), W('LAR', 'ATL'), W('LAR', 'NO'), W('ARI', 'ATL'), W('ARI', 'NO'),
  ]

  it('common games need a minimum of four (else strength of victory)', () => {
    const s = seedLeague(sovFixture(false))
    expect(s.records.MIA.pct).toBe(s.records.PIT.pct)
    expect(s.AFC.seeds[4].team).toBe('PIT')
    expect(s.AFC.seeds[4].reasons[0].rule).toBe('Strength of victory')
    expect(s.AFC.seeds[4].reasons[0].detail).toBe('PIT .667 vs MIA .429 strength of victory')
  })

  it('common games apply with four or more', () => {
    const s = seedLeague(sovFixture(true))
    expect(s.records.MIA.pct).toBe(s.records.PIT.pct)
    expect(s.AFC.seeds[4].team).toBe('MIA')
    expect(s.AFC.seeds[4].reasons[0]).toMatchObject({ rule: 'Common games', detail: 'MIA 4-0 vs PIT 0-4 in common games' })
  })

  it('strength of schedule', () => {
    const s = seedLeague([
      ...afcLeaders(),
      W('MIA', 'DAL'), W('MIA', 'NYG'), W('SF', 'MIA'),
      W('PIT', 'PHI'), W('PIT', 'WSH'), W('SEA', 'PIT'), W('SEA', 'ARI'),
    ])
    expect(seeds(s, 'AFC').slice(4, 6)).toEqual(['PIT', 'MIA'])
    expect(s.AFC.seeds[4].reasons[0]).toMatchObject({ rule: 'Strength of schedule', winner: 'PIT' })
  })

  const coinFixture = (generated: boolean) => [
    ...afcLeaders(),
    g('MIA', 'DAL', generated ? 21 : 20, 10, generated), g('MIA', 'NYG', 20, 10), g('PHI', 'MIA', 20, 10),
    g('PIT', 'WSH', 20, 10), g('PIT', 'CHI', 20, 10), g('GB', 'PIT', 20, 10),
  ]

  it('coin toss is deterministic and order-independent', () => {
    const a = seedLeague(coinFixture(false))
    const b = seedLeague([...coinFixture(false)].reverse())
    const expected = COIN[TEAM_INDEX.get('MIA')!] > COIN[TEAM_INDEX.get('PIT')!] ? 'MIA' : 'PIT'
    expect(a.AFC.seeds[4].team).toBe(expected)
    expect(b.AFC.seeds[4].team).toBe(expected)
    const steps = a.AFC.seeds[4].reasons
    expect(steps[steps.length - 1].rule).toBe('Coin toss')
    expect(steps[steps.length - 1].usedGeneratedPoints).toBeUndefined()
  })

  it('flags points steps that used generated scores', () => {
    const s = seedLeague(coinFixture(true))
    const r = s.AFC.seeds[4].reasons
    expect(s.AFC.seeds[4].team).toBe('MIA')
    expect(r[0].rule).toMatch(/Points rank|Net points/)
    expect(r[0].usedGeneratedPoints).toBe(true)
  })

  it('explain:false gives the same seeds with no reasons', () => {
    const fx = sovFixture(true)
    const a = seedLeague(fx)
    const b = seedLeague(fx, { explain: false })
    expect(seeds(b, 'AFC')).toEqual(seeds(a, 'AFC'))
    expect(seeds(b, 'NFC')).toEqual(seeds(a, 'NFC'))
    expect(b.AFC.others).toEqual(a.AFC.others)
    expect(b.AFC.seeds.every((x) => x.reasons.length === 0)).toBe(true)
  })
})

describe('draft order', () => {
  it('lower strength of schedule picks first among equal records', () => {
    // MIA and PIT both 0-1. MIA lost to a 1-1 team, PIT to a 2-0 team (SEA) -> MIA picks first.
    const res = [W('SF', 'MIA'), W('SEA', 'PIT'), W('SEA', 'ARI'), W('ARI', 'SF')]
    const s = seedLeague(res, { explain: false })
    const order = draftOrder(res, s, {})
    expect(order.indexOf('MIA')).toBeLessThan(order.indexOf('PIT'))
  })

  it('playoff teams pick by round reached', () => {
    const res = afcLeaders()
    const s = seedLeague(res, { explain: false })
    const rounds: Record<string, number> = {}
    for (const c of ['AFC', 'NFC'] as const) for (const x of s[c].seeds) rounds[x.team] = 1
    rounds[s.AFC.seeds[0].team] = 5
    rounds[s.NFC.seeds[0].team] = 4
    const order = draftOrder(res, s, rounds)
    expect(order).toHaveLength(32)
    expect(new Set(order).size).toBe(32)
    expect(order[31]).toBe(s.AFC.seeds[0].team)
    expect(order[30]).toBe(s.NFC.seeds[0].team)
    const playoff = new Set(Object.keys(rounds))
    expect(order.slice(0, 18).every((t) => !playoff.has(t))).toBe(true)
  })
})
