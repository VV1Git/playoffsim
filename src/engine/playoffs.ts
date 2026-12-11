// Playoff bracket: 7 teams per conference, #1 seed bye, divisional round reseeds
// (#1 plays the lowest remaining seed), higher seed hosts, Super Bowl neutral.
import type { BracketGame, BracketSlot, Conference, PlayoffRound, TeamId } from './types'

export type WinProbFn = (home: TeamId, away: TeamId, neutral: boolean) => number

/** index 0 = seed 1 */
export interface BracketSeeds {
  AFC: TeamId[]
  NFC: TeamId[]
}

export const CONFERENCES: Conference[] = ['AFC', 'NFC']

/** Wild card pairings by seed: [home, away]. */
export const WC_PAIRS: [number, number][] = [
  [2, 7],
  [3, 6],
  [4, 5],
]

/** All 13 slot ids in display order. */
export const BRACKET_SLOTS: BracketSlot[] = [
  ...CONFERENCES.flatMap((c) => [`${c}-WC-2`, `${c}-WC-3`, `${c}-WC-4`, `${c}-DIV-1`, `${c}-DIV-2`, `${c}-CONF`]),
  'SB',
]

/** Divisional pairings given the three wild card winners' seeds. */
export function divisionalPairs(wcWinnerSeeds: number[]): { div1: [number, number]; div2: [number, number] } {
  const sorted = [...wcWinnerSeeds].sort((a, b) => a - b)
  const lowest = sorted[2]
  return { div1: [1, lowest], div2: [sorted[0], sorted[1]] }
}

const SLOT_NAMES = Object.fromEntries(
  CONFERENCES.map((c) => [c, { wc2: `${c}-WC-2`, wc3: `${c}-WC-3`, wc4: `${c}-WC-4`, div1: `${c}-DIV-1`, div2: `${c}-DIV-2`, conf: `${c}-CONF` }]),
) as Record<Conference, { wc2: string; wc3: string; wc4: string; div1: string; div2: string; conf: string }>

/**
 * Simulates one postseason. Fills `reached` for all 14 playoff teams:
 * 1 = lost wild card, 2 = lost divisional (incl. #1 seed), 3 = lost conference title,
 * 4 = lost Super Bowl, 5 = won Super Bowl. Returns the champion.
 * A bracket pick is honoured only when the picked team is in that slot's matchup.
 */
export function simulateBracket(
  seeds: BracketSeeds,
  picks: Record<BracketSlot, TeamId>,
  winProb: WinProbFn,
  rand: () => number,
  reached: Record<TeamId, number>,
): TeamId {
  const champs: TeamId[] = []
  for (const conf of CONFERENCES) {
    const s = seeds[conf]
    const n = SLOT_NAMES[conf]
    const play = (slot: string, hi: number, lo: number): number => {
      const home = s[hi - 1], away = s[lo - 1]
      const pk = picks[slot]
      if (pk !== undefined) {
        if (pk === home) return hi
        if (pk === away) return lo
      }
      return rand() < winProb(home, away, false) ? hi : lo
    }
    for (let i = 0; i < 7; i++) reached[s[i]] = 1
    reached[s[0]] = 2
    const wc = [play(n.wc2, 2, 7), play(n.wc3, 3, 6), play(n.wc4, 4, 5)]
    for (const w of wc) reached[s[w - 1]] = 2
    const { div1, div2 } = divisionalPairs(wc)
    const d1 = play(n.div1, div1[0], div1[1])
    const d2 = play(n.div2, div2[0], div2[1])
    reached[s[d1 - 1]] = 3
    reached[s[d2 - 1]] = 3
    const c = play(n.conf, Math.min(d1, d2), Math.max(d1, d2))
    reached[s[c - 1]] = 4
    champs.push(s[c - 1])
  }
  const [afc, nfc] = champs
  const pk = picks['SB']
  const champ = pk === afc || pk === nfc ? pk : rand() < winProb(afc, nfc, true) ? afc : nfc
  reached[champ] = 5
  return champ
}

// ---------- bracket view (partial knowledge, user picks) ----------

/** One possible postseason path so far: slot -> winning seed (within its conference). */
type World = Record<string, number>

interface SlotInfo {
  slot: BracketSlot
  round: PlayoffRound
  homeSeed?: number
  awaySeed?: number
  winnerSeed?: number
}

function uniq(xs: number[]): number | undefined {
  if (xs.length === 0) return undefined
  const v = xs[0]
  return xs.every((x) => x === v) ? v : undefined
}

/** Resolves one conference: which teams are certain in each slot and which picks are valid. */
function conferenceView(conf: Conference, s: TeamId[], picks: Record<BracketSlot, TeamId>): { slots: SlotInfo[]; champSeeds: number[] } {
  const slots: SlotInfo[] = []
  let worlds: World[] = [{}]

  // A round is a list of slots, each with a function giving its (home, away) seeds in a world.
  const playRound = (round: PlayoffRound, defs: { slot: string; pair: (w: World) => [number, number] }[]) => {
    for (const d of defs) {
      const pairs = worlds.map(d.pair)
      const homeSeed = uniq(pairs.map((p) => p[0]))
      const awaySeed = uniq(pairs.map((p) => p[1]))
      let winnerSeed: number | undefined
      const pk = picks[d.slot]
      if (pk !== undefined && homeSeed !== undefined && awaySeed !== undefined) {
        if (s[homeSeed - 1] === pk) winnerSeed = homeSeed
        else if (s[awaySeed - 1] === pk) winnerSeed = awaySeed
      }
      slots.push({ slot: d.slot, round, homeSeed, awaySeed, winnerSeed })
      const next: World[] = []
      for (let i = 0; i < worlds.length; i++) {
        const [h, a] = pairs[i]
        const options = winnerSeed !== undefined ? [winnerSeed] : [h, a]
        for (const o of options) next.push({ ...worlds[i], [d.slot]: o })
      }
      worlds = next
    }
  }

  playRound(
    'WC',
    WC_PAIRS.map(([h, a]) => ({ slot: `${conf}-WC-${h}`, pair: () => [h, a] as [number, number] })),
  )
  const wcWinners = (w: World) => WC_PAIRS.map(([h]) => w[`${conf}-WC-${h}`])
  playRound('DIV', [
    { slot: `${conf}-DIV-1`, pair: (w) => divisionalPairs(wcWinners(w)).div1 },
    { slot: `${conf}-DIV-2`, pair: (w) => divisionalPairs(wcWinners(w)).div2 },
  ])
  playRound('CONF', [
    {
      slot: `${conf}-CONF`,
      pair: (w) => {
        const a = w[`${conf}-DIV-1`], b = w[`${conf}-DIV-2`]
        return [Math.min(a, b), Math.max(a, b)]
      },
    },
  ])
  const champSeeds = [...new Set(worlds.map((w) => w[`${conf}-CONF`]))]
  return { slots, champSeeds }
}

/**
 * Builds all 13 bracket games from the seeds and the user's bracket picks.
 * Teams in later rounds are filled in only when they are certain (bye team, or earlier
 * slots picked). Picks that don't match their slot's current matchup are dropped.
 */
export function bracketView(seeds: BracketSeeds, picks: Record<string, TeamId>, winProb: WinProbFn): BracketGame[] {
  const games: BracketGame[] = []
  const champ: Partial<Record<Conference, { team?: TeamId; seed?: number }>> = {}
  for (const conf of CONFERENCES) {
    const s = seeds[conf] ?? []
    const { slots, champSeeds } = conferenceView(conf, s, picks)
    for (const si of slots) {
      const home = si.homeSeed !== undefined ? s[si.homeSeed - 1] : undefined
      const away = si.awaySeed !== undefined ? s[si.awaySeed - 1] : undefined
      const g: BracketGame = { slot: si.slot, round: si.round, conference: conf }
      if (home !== undefined) { g.home = home; g.homeSeed = si.homeSeed }
      if (away !== undefined) { g.away = away; g.awaySeed = si.awaySeed }
      if (home !== undefined && away !== undefined) g.homeProb = winProb(home, away, false)
      if (si.winnerSeed !== undefined) g.winner = s[si.winnerSeed - 1]
      games.push(g)
    }
    const cs = champSeeds.length === 1 ? champSeeds[0] : undefined
    champ[conf] = { seed: cs, team: cs !== undefined ? s[cs - 1] : undefined }
  }
  const sb: BracketGame = { slot: 'SB', round: 'SB', conference: null }
  const a = champ.AFC, n = champ.NFC
  if (a?.team !== undefined) { sb.home = a.team; sb.homeSeed = a.seed }
  if (n?.team !== undefined) { sb.away = n.team; sb.awaySeed = n.seed }
  if (sb.home !== undefined && sb.away !== undefined) {
    sb.homeProb = winProb(sb.home, sb.away, true)
    const pk = picks['SB']
    if (pk === sb.home || pk === sb.away) sb.winner = pk
  }
  games.push(sb)
  return games
}

/** The subset of bracket picks that are still valid for the current seeds. */
export function validBracketPicks(seeds: BracketSeeds, picks: Record<string, TeamId>): Record<string, TeamId> {
  const out: Record<string, TeamId> = {}
  for (const g of bracketView(seeds, picks, () => 0.5)) if (g.winner !== undefined) out[g.slot] = g.winner
  return out
}

/** Seed arrays from a LeagueSeeding-like object. */
export function seedsOf(seeding: { AFC: { seeds: { team: TeamId }[] }; NFC: { seeds: { team: TeamId }[] } }): BracketSeeds {
  return { AFC: seeding.AFC.seeds.map((s) => s.team), NFC: seeding.NFC.seeds.map((s) => s.team) }
}
