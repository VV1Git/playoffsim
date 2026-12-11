// One game: away and home rows (click to pick), win-% bar, tie toggle and an editor for
// exact scores or custom odds.
import { memo, useState, type ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Game, Pick, ProbSource, TeamId } from '../../engine/types'
import { homeProbOf, useStore } from '../../state/store'
import { probToAmerican } from '../../engine/odds'
import { InfoTip } from '../InfoTip'
import { TeamLogo, useTeamColor } from '../TeamLogo'
import { IconChart, IconCheck, IconDots, IconSigma, IconUser } from '../icons'
import { kickoff, pctPair, fullDate, tint } from '../format'
import { GameEditor } from './GameEditor'

type Side = 'home' | 'away' | 'tie'

function realOutcome(g: Game): Side | null {
  if (g.status !== 'final' || g.homeScore == null || g.awayScore == null) return null
  return g.homeScore > g.awayScore ? 'home' : g.homeScore < g.awayScore ? 'away' : 'tie'
}

function pickOutcome(g: Game, p: Pick | undefined): Side | null {
  if (!p) return null
  if (p.kind === 'winner') return p.team === g.home ? 'home' : 'away'
  if (p.kind === 'tie') return 'tie'
  if (p.kind === 'score') return p.home > p.away ? 'home' : p.home < p.away ? 'away' : 'tie'
  return null
}

const SOURCE_INFO: Record<ProbSource, { icon: ReactNode; label: string; text: string }> = {
  market: { icon: <IconChart size={12} />, label: 'Market odds', text: 'Kalshi betting market price, vig removed.' },
  elo: { icon: <IconSigma size={12} />, label: 'Elo model', text: 'No market yet: Elo rating model (incl. home field).' },
  live: { icon: <span className="block size-2 animate-pulse rounded-full bg-live" />, label: 'Live', text: 'ESPN in-game win probability.' },
  user: { icon: <IconUser size={12} />, label: 'Your odds', text: 'Odds you entered for this game.' },
}

export const GameCard = memo(function GameCard({ id }: { id: string }) {
  const game = useStore((s) => s.gamesById[id])
  const pick = useStore((s) => s.scenario.picks[id])
  const [homeProb, source, spread] = useStore(
    useShallow((s): [number, ProbSource, number | undefined] => {
      const g = s.gamesById[id]
      const gp = s.sim?.gameProbs[id]
      const p = g ? homeProbOf(s, g) : 0.5
      let src: ProbSource = gp?.source ?? (s.scenario.picks[id]?.kind === 'prob' ? 'user' : g?.status === 'live' && g.live?.homeWinProb != null ? 'live' : s.odds?.games[id] ? 'market' : 'elo')
      if (s.scenario.picks[id]?.kind === 'prob') src = 'user'
      return [Math.round(p * 1000) / 1000, src, gp ? Math.round(gp.homeSpread * 2) / 2 : undefined]
    }),
  )
  const setPick = useStore((s) => s.setPick)
  const [editing, setEditing] = useState(false)
  if (!game) return null

  const real = realOutcome(game)
  const picked = pickOutcome(game, pick)
  const final = game.status === 'final'
  const live = game.status === 'live'
  const edited = final && !!pick && pick.kind !== 'prob'
  const outcome: Side | null = picked ?? (final ? real : null)
  const userProb = pick?.kind === 'prob'

  // displayed scores
  let scores: { home: number; away: number } | null = null
  if (pick?.kind === 'score') scores = { home: pick.home, away: pick.away }
  else if (!edited && (final || live) && game.homeScore != null && game.awayScore != null) scores = { home: game.homeScore, away: game.awayScore }

  const choose = (side: Side) => {
    if (final) {
      if (outcome === side) { if (edited && real !== side) setPick(id, undefined); return }
      if (real === side) { setPick(id, undefined); return }
    } else if (outcome === side) {
      setPick(id, undefined)
      return
    }
    setPick(id, side === 'tie' ? { kind: 'tie' } : { kind: 'winner', team: side === 'home' ? game.home : game.away })
  }

  const favHome = homeProb >= 0.5
  const favTeam = favHome ? game.home : game.away
  const favProb = favHome ? homeProb : 1 - homeProb
  const showOdds = outcome == null
  const src = SOURCE_INFO[source]
  const [awayPct, homePct] = pctPair(homeProb)

  return (
    <article
      aria-label={`${game.away} at ${game.home}`}
      className={`group relative flex flex-col overflow-hidden rounded-2xl border bg-surface transition-colors ${
        outcome && !final ? 'border-accent/40' : edited ? 'border-warn/50' : 'border-line'
      }`}
    >
      {/* meta line */}
      <div className="flex h-8 items-center gap-1.5 px-3 text-[11px] text-muted">
        {live ? (
          <span className="flex items-center gap-1.5 font-semibold text-live">
            <span className="size-1.5 animate-pulse rounded-full bg-live" />
            {game.live?.detail || 'Live'}
          </span>
        ) : final ? (
          <span className="font-semibold uppercase tracking-wide">Final</span>
        ) : (
          <span title={fullDate(game.date)}>{kickoff(game.date)}</span>
        )}
        {game.neutral && (
          <InfoTip label="Neutral site" trigger={<span className="rounded bg-surface-2 px-1 text-[10px] font-semibold">N</span>}>Neutral site: no home-field edge.</InfoTip>
        )}
        {edited && (
          <InfoTip label="Edited result" trigger={<span className="rounded-md bg-warn/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-warn">Edited</span>}>
            You changed this result. Real: {game.away} {game.awayScore} – {game.home} {game.homeScore}. Click the real winner to revert.
          </InfoTip>
        )}
        <div className="ml-auto flex items-center gap-1">
          {!final && (
            <InfoTip
              label={src.label}
              className={`h-6 gap-1 rounded-md px-1.5 ${source === 'user' ? 'text-accent' : ''}`}
              trigger={<>{src.icon}<span className="tabular-nums">{favTeam} {probToAmerican(favProb)}</span></>}
            >
              <div className="font-semibold">{src.label}</div>
              <div className="text-muted">{src.text}</div>
              <div className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 tabular-nums">
                <span>{game.away}</span><span>{awayPct} · {probToAmerican(1 - homeProb)}</span>
                <span>{game.home}</span><span>{homePct} · {probToAmerican(homeProb)}</span>
                {spread != null && spread !== 0 && (<><span>Spread</span><span>{spread > 0 ? game.home : game.away} −{Math.abs(spread)}</span></>)}
              </div>
            </InfoTip>
          )}
          <button
            type="button"
            onClick={() => choose('tie')}
            aria-pressed={outcome === 'tie'}
            aria-label="Tie"
            title="Tie"
            className={`h-6 w-6 rounded-md text-[11px] font-bold transition-colors ${outcome === 'tie' ? 'bg-accent text-white' : 'text-faint hover:bg-surface-2 hover:text-fg'}`}
          >
            T
          </button>
          <button
            type="button"
            onClick={() => setEditing((e) => !e)}
            aria-expanded={editing}
            aria-label="Score or odds"
            title="Score or odds"
            className={`flex h-6 w-6 items-center justify-center rounded-md transition-colors ${editing || pick?.kind === 'score' || userProb ? 'bg-surface-2 text-fg' : 'text-faint hover:bg-surface-2 hover:text-fg'}`}
          >
            <IconDots size={14} />
          </button>
        </div>
      </div>

      <TeamRow
        team={game.away}
        side="away"
        outcome={outcome}
        score={scores?.away}
        prob={showOdds ? awayPct : undefined}
        onClick={() => choose('away')}
      />
      <TeamRow
        team={game.home}
        side="home"
        outcome={outcome}
        score={scores?.home}
        prob={showOdds ? homePct : undefined}
        onClick={() => choose('home')}
      />

      {final ? <div className="h-2" aria-hidden="true" /> : <ProbBar away={game.away} home={game.home} homeProb={homeProb} dim={outcome != null} />}

      {editing && <GameEditor game={game} pick={pick} onClose={() => setEditing(false)} />}
    </article>
  )
})

function TeamRow({ team, side, outcome, score, prob, onClick }: {
  team: TeamId
  side: 'home' | 'away'
  outcome: Side | null
  score?: number
  /** display string, e.g. '62%' */
  prob?: string
  onClick: () => void
}) {
  const t = useStore((s) => s.teamsById[team])
  const rec = useStore((s) => {
    const r = s.records[team]
    return r ? (r.t ? `${r.w}-${r.l}-${r.t}` : `${r.w}-${r.l}`) : ''
  })
  const mine = useStore((s) => s.myTeam === team)
  const color = useTeamColor(team)
  const won = outcome === side
  const lost = outcome != null && outcome !== side && outcome !== 'tie'
  const tie = outcome === 'tie'
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={won}
      aria-label={`${t?.displayName ?? team}${won ? ' (picked to win)' : ''}`}
      className={`relative flex h-11 w-full items-center gap-2.5 px-3 text-left transition-[background,opacity] hover:bg-surface-2/70 ${lost ? 'opacity-40' : ''}`}
      style={won ? { background: tint(color, 14) } : undefined}
    >
      <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-r" style={{ background: won ? color : 'transparent' }} />
      <TeamLogo team={team} size={26} />
      <span className="flex min-w-0 flex-1 items-baseline gap-2">
        <span className={`truncate text-[15px] ${won ? 'font-bold' : 'font-semibold'}`}>
          {t?.name ?? team}
          {mine && <span className="ml-1 text-gold" aria-label="My team">★</span>}
        </span>
        <span className="shrink-0 text-xs tabular-nums text-faint">{rec}</span>
      </span>
      {score != null && <span className={`w-7 text-right text-base tabular-nums ${won ? 'font-bold' : 'font-semibold text-muted'}`}>{score}</span>}
      {prob != null && <span className="w-10 text-right text-sm font-semibold tabular-nums text-muted">{prob}</span>}
      {won && score == null && <IconCheck size={16} className="text-good" />}
      {tie && score == null && <span className="rounded bg-surface-3 px-1.5 py-0.5 text-[10px] font-bold text-muted">TIE</span>}
    </button>
  )
}

function ProbBar({ away, home, homeProb, dim }: { away: TeamId; home: TeamId; homeProb: number; dim: boolean }) {
  const ca = useTeamColor(away)
  const ch = useTeamColor(home)
  return (
    <div className={`mx-3 mb-3 mt-1 flex h-1.5 gap-0.5 overflow-hidden rounded-full transition-opacity ${dim ? 'opacity-25' : ''}`} aria-hidden="true">
      <div className="h-full rounded-l-full transition-[width] duration-500" style={{ width: `${(1 - homeProb) * 100}%`, background: ca }} />
      <div className="h-full flex-1 rounded-r-full" style={{ background: ch }} />
    </div>
  )
}
