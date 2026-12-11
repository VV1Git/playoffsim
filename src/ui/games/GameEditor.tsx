// Expanded editor inside a game card: exact score, or custom odds (% / moneyline / spread) for
// either team.
import { useState, type FormEvent } from 'react'
import type { Game, Pick } from '../../engine/types'
import { homeProbOf, useStore } from '../../state/store'
import { americanToFairProb, formatSpread, parseAmerican, probToAmerican, probToSpread, spreadToProb } from '../../engine/odds'
import { Segmented } from '../common'
import { InfoTip } from '../InfoTip'
import { pct } from '../format'

type Mode = 'score' | 'odds'
type Unit = 'pct' | 'ml' | 'spread'
export type OddsSide = 'home' | 'away'

const inputCls =
  'h-9 w-full rounded-lg border border-line bg-surface-2 px-2.5 text-sm tabular-nums text-fg outline-none placeholder:text-faint focus:border-accent'

/** The current line for one side, in the given format (used as the input placeholder). */
function currentLine(unit: Unit, homeProb: number, side: OddsSide): string {
  const p = side === 'home' ? homeProb : 1 - homeProb
  if (unit === 'pct') return String(Math.min(99, Math.max(1, Math.round(p * 100))))
  if (unit === 'ml') return probToAmerican(p)
  const homeMargin = probToSpread(homeProb)
  return formatSpread(side === 'home' ? homeMargin : -homeMargin)
}

export function GameEditor({ game, pick, onClose }: { game: Game; pick: Pick | undefined; onClose: () => void }) {
  const setPick = useStore((s) => s.setPick)
  const homeProb = useStore((s) => homeProbOf(s, game))
  const final = game.status === 'final'
  const [mode, setMode] = useState<Mode>(pick?.kind === 'prob' && !final ? 'odds' : 'score')
  const [away, setAway] = useState(pick?.kind === 'score' ? String(pick.away) : game.awayScore != null ? String(game.awayScore) : '')
  const [home, setHome] = useState(pick?.kind === 'score' ? String(pick.home) : game.homeScore != null ? String(game.homeScore) : '')
  const [unit, setUnit] = useState<Unit>('pct')
  // default to the favourite, so the box matches the line shown on the card
  const [side, setSide] = useState<OddsSide>(() => (homeProb >= 0.5 ? 'home' : 'away'))
  const [val, setVal] = useState(() => {
    if (pick?.kind !== 'prob') return ''
    const p = homeProb >= 0.5 ? pick.homeProb : 1 - pick.homeProb
    return String(Math.round(p * 100))
  })

  const scoreOk = /^\d{1,3}$/.test(away) && /^\d{1,3}$/.test(home)
  const prob = parseOdds(unit, val, side)
  const team = side === 'home' ? game.home : game.away

  const submitScore = (e: FormEvent) => {
    e.preventDefault()
    if (!scoreOk) return
    setPick(game.id, { kind: 'score', home: Number(home), away: Number(away) })
    onClose()
  }
  const submitOdds = (e: FormEvent) => {
    e.preventDefault()
    if (prob == null) return
    setPick(game.id, { kind: 'prob', homeProb: prob })
    onClose()
  }
  const clear = () => { setPick(game.id, undefined); onClose() }

  return (
    <div className="animate-slide-up border-t border-line bg-surface-2/50 px-3 py-3">
      <div className="mb-2.5 flex items-center gap-2">
        {!final ? (
          <Segmented<Mode> label="Edit mode" size="xs" value={mode} onChange={setMode}
            options={[{ value: 'score', label: 'Score' }, { value: 'odds', label: 'Odds' }]} />
        ) : (
          <span className="text-xs font-semibold text-muted">Override score</span>
        )}
        <InfoTip label="How editing works">
          {mode === 'score'
            ? 'A typed score decides the game and feeds points-based tiebreakers.'
            : 'Your odds replace market/Elo for this game. It is still simulated, not decided. A single moneyline has the usual bookmaker margin removed (-110 = 50%).'}
        </InfoTip>
        {pick && (
          <button type="button" onClick={clear} className="ml-auto text-xs font-semibold text-muted hover:text-fg">
            {final ? 'Revert' : 'Clear'}
          </button>
        )}
      </div>

      {mode === 'score' ? (
        <form onSubmit={submitScore} className="flex items-end gap-2">
          <label className="flex-1">
            <span className="mb-1 block text-[11px] font-semibold text-muted">{game.away}</span>
            <input className={inputCls} inputMode="numeric" value={away} onChange={(e) => setAway(e.target.value.replace(/\D/g, ''))} placeholder="0" aria-label={`${game.away} points`} />
          </label>
          <label className="flex-1">
            <span className="mb-1 block text-[11px] font-semibold text-muted">{game.home}</span>
            <input className={inputCls} inputMode="numeric" value={home} onChange={(e) => setHome(e.target.value.replace(/\D/g, ''))} placeholder="0" aria-label={`${game.home} points`} />
          </label>
          <button type="submit" disabled={!scoreOk} className="h-9 rounded-lg bg-accent px-4 text-sm font-semibold text-white disabled:opacity-40">Set</button>
        </form>
      ) : (
        <form onSubmit={submitOdds} className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Segmented<OddsSide> label="Odds for" size="xs" value={side} onChange={(v) => { setSide(v); setVal('') }}
              options={[{ value: 'away', label: game.away }, { value: 'home', label: game.home }]} />
            <Segmented<Unit> label="Odds format" size="xs" value={unit} onChange={(u) => { setUnit(u); setVal('') }}
              options={[{ value: 'pct', label: 'Win %' }, { value: 'ml', label: 'Moneyline' }, { value: 'spread', label: 'Spread' }]} />
          </div>
          <div className="flex items-end gap-2">
            <label className="flex-1">
              <span className="mb-1 block text-[11px] font-semibold text-muted">{team} {unit === 'pct' ? 'win %' : unit === 'ml' ? 'moneyline' : 'spread'}</span>
              <input className={inputCls} inputMode={unit === 'pct' ? 'decimal' : 'text'} value={val} onChange={(e) => setVal(e.target.value)}
                placeholder={currentLine(unit, homeProb, side)} aria-label={`${team} odds`} />
            </label>
            <span className="h-9 w-14 text-right text-sm leading-9 font-semibold tabular-nums text-muted" aria-live="polite">
              {prob != null ? pct(side === 'home' ? prob : 1 - prob) : ''}
            </span>
            <button type="submit" disabled={prob == null} className="h-9 rounded-lg bg-accent px-4 text-sm font-semibold text-white disabled:opacity-40">Set</button>
          </div>
        </form>
      )}
    </div>
  )
}

/**
 * Converts odds typed for one team (`side`, default home) into P(home wins), or null if invalid.
 * Moneylines are single-sided, so the usual bookmaker margin is taken out.
 */
export function parseOdds(unit: Unit, raw: string, side: OddsSide = 'home'): number | null {
  const v = raw.trim()
  if (!v) return null
  let p: number
  if (unit === 'pct') {
    const n = Number(v.replace('%', ''))
    if (!Number.isFinite(n) || n <= 0 || n >= 100) return null
    p = n / 100
  } else if (unit === 'ml') {
    const n = parseAmerican(v)
    if (n == null) return null
    p = americanToFairProb(n)
  } else {
    const n = Number(v)
    if (!Number.isFinite(n) || Math.abs(n) > 40) return null
    // betting convention: negative spread = that team favoured
    p = spreadToProb(-n)
  }
  if (!Number.isFinite(p)) return null
  const home = side === 'home' ? p : 1 - p
  return Math.min(0.99, Math.max(0.01, home))
}
