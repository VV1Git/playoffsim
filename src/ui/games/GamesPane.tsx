// Left column: week tabs, week actions and the game cards grouped by day.
import { memo, useEffect, useMemo, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useStore } from '../../state/store'
import { InfoTip } from '../InfoTip'
import { GameCard } from './GameCard'
import { dayKey, dayLabel } from '../format'
import { Skeleton } from '../common'
import { IconStar, IconX } from '../icons'

export function GamesPane() {
  const status = useStore((s) => s.status)
  if (status !== 'ready') return <GamesSkeleton />
  return (
    <div className="@container">
      <WeekTabs />
      <WeekToolbar />
      <WeekGames />
    </div>
  )
}

function WeekTabs() {
  const { weeks, week, setWeek } = useStore(useShallow((s) => ({ weeks: s.weeks, week: s.week, setWeek: s.setWeek })))
  const picked = useStore(useShallow((s) => {
    const out: number[] = []
    for (const w of s.weeks.all) if ((s.weekGames[w] ?? []).some((id) => s.scenario.picks[id])) out.push(w)
    return out
  }))
  const inPlayed = weeks.played.includes(week)
  const lastPlayed = weeks.played[weeks.played.length - 1]

  const tab = (label: string, active: boolean, onClick: () => void, dot: boolean, key: string, aria?: string) => (
    <button
      key={key}
      type="button"
      role="tab"
      aria-selected={active}
      aria-label={aria}
      onClick={onClick}
      className={`relative h-9 shrink-0 rounded-xl px-3.5 text-sm font-semibold transition-colors ${
        active ? 'bg-fg text-bg' : 'text-muted hover:bg-surface-2 hover:text-fg'
      }`}
    >
      {label}
      {dot && <span className={`absolute right-1 top-1 size-1.5 rounded-full ${active ? 'bg-accent' : 'bg-accent'}`} />}
    </button>
  )

  return (
    <div className="sticky top-14 z-20 -mx-3 bg-bg/90 px-3 pb-2 pt-3 backdrop-blur sm:-mx-5 sm:px-5 lg:mx-0 lg:px-0">
      <div role="tablist" aria-label="Weeks" className="flex items-center gap-1 overflow-x-auto scrollbar-none">
        {weeks.played.length > 0 &&
          tab('Played', inPlayed, () => setWeek(inPlayed ? week : lastPlayed), weeks.played.some((w) => picked.includes(w)), 'played', 'Played weeks')}
        {weeks.remaining.map((w) => tab(`Wk ${w}`, w === week, () => setWeek(w), picked.includes(w), `w${w}`, `Week ${w}`))}
      </div>
      {inPlayed && (
        <div className="mt-2 flex items-center gap-1 overflow-x-auto scrollbar-none" role="tablist" aria-label="Played weeks">
          {weeks.played.map((w) => (
            <button
              key={w}
              type="button"
              role="tab"
              aria-selected={w === week}
              aria-label={`Week ${w}`}
              onClick={() => setWeek(w)}
              className={`relative h-7 min-w-8 shrink-0 rounded-lg px-2 text-xs font-semibold tabular-nums transition-colors ${
                w === week ? 'bg-surface-3 text-fg' : 'text-faint hover:text-fg'
              }`}
            >
              {w}
              {picked.includes(w) && <span className="absolute right-0.5 top-0.5 size-1 rounded-full bg-warn" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function WeekToolbar() {
  const week = useStore((s) => s.week)
  const played = useStore((s) => s.weeks.played.includes(s.week))
  const [decided, total, open, anyPick] = useStore(useShallow((s) => {
    const ids = s.weekGames[s.week] ?? []
    let d = 0, o = 0, any = false
    for (const id of ids) {
      const g = s.gamesById[id]
      const p = s.scenario.picks[id]
      if (p) any = true
      if (g.status === 'final' || (p && p.kind !== 'prob')) d++
      else if (!p || p.kind === 'prob') o++
    }
    return [d, ids.length, o, any] as const
  }))
  const pickFavorites = useStore((s) => s.pickFavorites)
  const clearWeek = useStore((s) => s.clearWeek)

  return (
    <div className="mb-3 flex items-center gap-2">
      <div className="flex items-center gap-1.5 text-xs text-muted">
        <span className="tabular-nums"><b className="text-fg">{decided}</b>/{total} decided</span>
        <InfoTip label="How picking works">
          <div className="space-y-1">
            <p>Tap a team to pick it. Tap again to clear.</p>
            <p><b>T</b> = tie. <b>⋯</b> = exact score or your own odds.</p>
            <p>Undecided games are simulated with market or Elo odds.</p>
            {played && <p>Editing a final result overrides the real score.</p>}
          </div>
        </InfoTip>
      </div>
      <div className="ml-auto flex items-center gap-1">
        {!played && (
          <button type="button" onClick={() => pickFavorites(week)} disabled={open === 0}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-40">
            <IconStar size={13} /> Favorites
          </button>
        )}
        <button type="button" onClick={() => clearWeek(week)} disabled={!anyPick}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-40">
          <IconX size={13} /> Clear
        </button>
      </div>
    </div>
  )
}

const WeekGames = memo(function WeekGames() {
  const week = useStore((s) => s.week)
  const ids = useStore((s) => s.weekGames[s.week])
  // A new week starts at its first game, not at the previous week's scroll position.
  const shownWeek = useRef(week)
  useEffect(() => {
    if (shownWeek.current === week) return
    shownWeek.current = week
    if (window.scrollY > 0) window.scrollTo({ top: 0 })
  }, [week])
  const dates = useStore(useShallow((s) => (s.weekGames[s.week] ?? []).map((id) => s.gamesById[id]?.date ?? '')))
  const groups = useMemo(() => {
    const out: { key: string; label: string; ids: string[] }[] = []
    ;(ids ?? []).forEach((id, i) => {
      const k = dayKey(dates[i])
      const last = out[out.length - 1]
      if (last && last.key === k) last.ids.push(id)
      else out.push({ key: k, label: dayLabel(dates[i]), ids: [id] })
    })
    return out
  }, [ids, dates])

  if (!ids?.length) return <div className="py-16 text-center text-sm text-muted">No games</div>
  return (
    <div className="space-y-5">
      {groups.map((g) => (
        <section key={g.key} aria-label={g.label}>
          <h3 className="mb-2 px-1 text-[11px] font-bold uppercase tracking-wider text-faint">{g.label}</h3>
          <div className="grid grid-cols-1 items-start gap-3 @2xl:grid-cols-2">
            {g.ids.map((id) => <GameCard key={id} id={id} />)}
          </div>
        </section>
      ))}
    </div>
  )
})

function GamesSkeleton() {
  return (
    <div className="@container pt-3" aria-busy="true" aria-label="Loading games">
      <div className="mb-4 flex gap-2">
        {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-9 w-16 rounded-xl" />)}
      </div>
      <div className="grid grid-cols-1 gap-3 @2xl:grid-cols-2">
        {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-[140px] rounded-2xl" />)}
      </div>
    </div>
  )
}
