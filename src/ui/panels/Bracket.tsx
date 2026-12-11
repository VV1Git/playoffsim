// Clickable playoff bracket built from the projected seeds.
import { memo, useMemo } from 'react'
import type { BracketGame, Conference, PlayoffRound, TeamId } from '../../engine/types'
import { useStore } from '../../state/store'
import { winProb } from '../../engine/elo'
import { bracketView } from '../../engine/playoffs'
import { usePictureRows } from './Picture'
import { TeamLogo, useTeamColor } from '../TeamLogo'
import { PanelHeader, SkeletonRows } from '../common'
import { pct, tint } from '../format'
import { IconCheck, IconTrophy } from '../icons'

const ROUNDS: { round: PlayoffRound; label: string }[] = [
  { round: 'WC', label: 'Wild Card' },
  { round: 'DIV', label: 'Divisional' },
  { round: 'CONF', label: 'Conference' },
]

export function BracketPanel() {
  const afc = usePictureRows('AFC')
  const nfc = usePictureRows('NFC')
  const ratings = useStore((s) => s.sim?.ratings)
  const picks = useStore((s) => s.scenario.bracketPicks)
  const clearBracket = useStore((s) => s.clearBracket)

  const games = useMemo(() => {
    if (!afc || !nfc) return null
    const seeds = { AFC: afc.rows.map((r) => r.team), NFC: nfc.rows.map((r) => r.team) }
    const wp = (h: TeamId, a: TeamId, neutral: boolean) => (ratings ? winProb(ratings[h] ?? 1505, ratings[a] ?? 1505, neutral) : 0.5)
    return bracketView(seeds, picks, wp)
  }, [afc, nfc, ratings, picks])

  const bySlot = useMemo(() => Object.fromEntries((games ?? []).map((g) => [g.slot, g])), [games])
  const nPicks = Object.keys(picks).length

  return (
    <div>
      <PanelHeader
        title="Bracket"
        info={
          <div className="space-y-1.5">
            <p>Built from the projected seeds. Tap a team to advance it; tap again to undo.</p>
            <p><b>%</b> = chance to win that game, from team ratings.</p>
            <p>#1 seeds get a bye. Divisional round reseeds: #1 hosts the lowest seed left.</p>
          </div>
        }
        right={nPicks > 0 && (
          <button type="button" onClick={clearBracket} className="rounded-lg px-2 py-1 text-xs font-semibold text-muted hover:bg-surface-2 hover:text-fg">Clear picks</button>
        )}
      />
      {!games ? (
        <SkeletonRows n={8} className="h-14" />
      ) : (
        <div data-export="bracket" className="space-y-4 rounded-2xl bg-bg p-1">
          {ROUNDS.map(({ round, label }) => (
            <section key={round} aria-label={label}>
              <h3 className="mb-1.5 px-1 text-[10px] font-bold uppercase tracking-wider text-faint">{label}</h3>
              <div className="grid grid-cols-2 gap-2">
                {(['AFC', 'NFC'] as Conference[]).map((c) => (
                  <div key={c} className="space-y-2">
                    {round === 'WC' && <ByeCard team={(c === 'AFC' ? afc : nfc)?.rows[0]?.team} conf={c} />}
                    {slotsFor(c, round).map((slot) => bySlot[slot] && <Matchup key={slot} g={bySlot[slot]} />)}
                  </div>
                ))}
              </div>
            </section>
          ))}
          <section aria-label="Super Bowl">
            <h3 className="mb-1.5 flex items-center justify-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-gold"><IconTrophy size={12} /> Super Bowl</h3>
            <div className="mx-auto max-w-[15rem]">{bySlot.SB && <Matchup g={bySlot.SB} />}</div>
          </section>
        </div>
      )}
    </div>
  )
}

function slotsFor(c: Conference, round: PlayoffRound): string[] {
  if (round === 'WC') return [`${c}-WC-2`, `${c}-WC-3`, `${c}-WC-4`]
  if (round === 'DIV') return [`${c}-DIV-1`, `${c}-DIV-2`]
  return [`${c}-CONF`]
}

function ByeCard({ team, conf }: { team?: TeamId; conf: Conference }) {
  const p = useStore((s) => (team ? s.sim?.teams[team]?.pBye : undefined))
  return (
    <div className="flex h-9 items-center gap-2 rounded-xl border border-dashed border-line px-2 text-xs">
      <span className="w-3 text-[10px] font-bold text-gold">1</span>
      <TeamLogo team={team} size={18} />
      <span className="flex-1 truncate font-semibold">{team ?? conf}</span>
      <span className="text-[10px] font-bold uppercase tracking-wide text-faint" title={`#1 seed chance ${pct(p)}`}>Bye</span>
    </div>
  )
}

const Matchup = memo(function Matchup({ g }: { g: BracketGame }) {
  const setBracketPick = useStore((s) => s.setBracketPick)
  const pick = (t?: TeamId) => {
    if (!t || !g.home || !g.away) return
    setBracketPick(g.slot, g.winner === t ? undefined : t)
  }
  const ready = !!g.home && !!g.away
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      <Slot team={g.away} seed={g.awaySeed} winner={g.winner} prob={g.homeProb != null ? 1 - g.homeProb : undefined} ready={ready} onPick={() => pick(g.away)} />
      <div className="h-px bg-line" />
      <Slot team={g.home} seed={g.homeSeed} winner={g.winner} prob={g.homeProb} ready={ready} onPick={() => pick(g.home)} />
    </div>
  )
})

function Slot({ team, seed, winner, prob, ready, onPick }: {
  team?: TeamId
  seed?: number
  winner?: TeamId
  prob?: number
  ready: boolean
  onPick: () => void
}) {
  const color = useTeamColor(team)
  const won = !!team && winner === team
  const lost = !!winner && !!team && winner !== team
  if (!team) {
    return (
      <div className="flex h-9 items-center gap-2 px-2 text-xs text-faint">
        <span className="w-3" />
        <span className="size-[18px] rounded-full bg-surface-2" />
        <span>TBD</span>
      </div>
    )
  }
  return (
    <button
      type="button"
      disabled={!ready}
      onClick={onPick}
      aria-pressed={won}
      aria-label={`${team}${won ? ' advances' : ''}`}
      className={`flex h-9 w-full items-center gap-2 px-2 text-left text-xs transition-colors enabled:hover:bg-surface-2 ${lost ? 'opacity-40' : ''}`}
      style={won ? { background: tint(color, 16) } : undefined}
    >
      <span className="w-3 text-[10px] font-bold tabular-nums text-faint">{seed}</span>
      <TeamLogo team={team} size={18} />
      <span className={`flex-1 truncate ${won ? 'font-bold' : 'font-semibold'}`}>{team}</span>
      {won ? (
        <IconCheck size={14} className="text-good" />
      ) : winner ? null : (
        ready && prob != null && <span className="tabular-nums text-muted">{pct(prob)}</span>
      )}
    </button>
  )
}
