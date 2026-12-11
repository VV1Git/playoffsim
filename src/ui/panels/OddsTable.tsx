// Sortable probability table: playoffs, division, #1 seed, Super Bowl, vs Polymarket.
import { useMemo, useState } from 'react'
import type { Conference, TeamId } from '../../engine/types'
import { CONFERENCE_OF } from '../../engine/divisions'
import { useStore } from '../../state/store'
import { InfoTip } from '../InfoTip'
import { TeamLogo } from '../TeamLogo'
import { ClinchChip, PanelHeader, Segmented, SkeletonRows, shownP } from '../common'
import { pct } from '../format'

type Col = 'playoffs' | 'division' | 'bye' | 'sb' | 'mkt' | 'team'
type ConfFilter = Conference | 'ALL'
type MktKind = 'playoffs' | 'division'

interface Row { team: TeamId; playoffs: number; division: number; bye: number; sb: number; mkt?: number; mktDelta?: number; wins: number }

export function OddsPanel() {
  const sim = useStore((s) => s.sim)
  const poly = useStore((s) => s.odds?.polymarket)
  const myTeam = useStore((s) => s.myTeam)
  const [conf, setConf] = useState<ConfFilter>(() => (myTeam ? CONFERENCE_OF[myTeam] ?? 'AFC' : 'AFC'))
  const [sort, setSort] = useState<{ col: Col; dir: 1 | -1 }>({ col: 'playoffs', dir: -1 })
  const [mktKind, setMktKind] = useState<MktKind>('playoffs')
  const hasPlayoffMkt = !!poly && Object.keys(poly.makePlayoffs ?? {}).length > 0
  const hasDivMkt = !!poly && Object.keys(poly.division ?? {}).length > 0
  const kind: MktKind = hasPlayoffMkt && hasDivMkt ? mktKind : hasPlayoffMkt ? 'playoffs' : 'division'

  const rows = useMemo<Row[]>(() => {
    if (!sim) return []
    const out = Object.values(sim.teams)
      .filter((t) => conf === 'ALL' || CONFERENCE_OF[t.team] === conf)
      .map((t) => {
        const m = kind === 'playoffs' ? poly?.makePlayoffs?.[t.team] : poly?.division?.[t.team]
        const ours = kind === 'playoffs' ? t.pPlayoffs : t.pDivision
        return { team: t.team, playoffs: t.pPlayoffs, division: t.pDivision, bye: t.pBye, sb: t.pWinSuperBowl, mkt: m, mktDelta: m != null ? ours - m : undefined, wins: t.meanWins }
      })
    const key = (r: Row): number | string =>
      sort.col === 'team' ? r.team : sort.col === 'mkt' ? (r.mktDelta ?? -Infinity) : r[sort.col]
    return out.sort((a, b) => {
      const ka = key(a), kb = key(b)
      const c = typeof ka === 'string' ? ka.localeCompare(kb as string) : (ka as number) - (kb as number)
      return c * sort.dir || b.playoffs - a.playoffs || b.wins - a.wins
    })
  }, [sim, poly, conf, sort, kind])

  const hasMarket = kind === 'playoffs' ? hasPlayoffMkt : hasDivMkt
  const th = (col: Col, label: string, tip?: string) => {
    const active = sort.col === col
    return (
      <th scope="col" className="px-1 py-2 text-right font-semibold" aria-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
        <button
          type="button"
          title={tip}
          onClick={() => setSort((s) => (s.col === col ? { col, dir: (s.dir * -1) as 1 | -1 } : { col, dir: col === 'team' ? 1 : -1 }))}
          className={`inline-flex items-center gap-0.5 rounded px-1 transition-colors ${active ? 'text-fg' : 'text-faint hover:text-fg'}`}
        >
          {label}
          <span className={`text-[8px] ${active ? '' : 'invisible'}`}>{sort.dir === -1 ? '▼' : '▲'}</span>
        </button>
      </th>
    )
  }

  return (
    <div>
      <PanelHeader
        title="Odds"
        info={
          <div className="space-y-1.5">
            <p>Share of simulated seasons where each thing happens.</p>
            <p><b>Playoffs</b> make it · <b>Div</b> win division · <b>#1</b> top seed · <b>SB</b> win Super Bowl.</p>
            {hasMarket && <p><b>vs Mkt</b>: our % minus Polymarket's. Green = we're higher.</p>}
            <p>Tap a header to sort.</p>
          </div>
        }
        right={
          <Segmented<ConfFilter> label="Conference" size="xs" value={conf} onChange={setConf}
            options={[{ value: 'AFC', label: 'AFC' }, { value: 'NFC', label: 'NFC' }, { value: 'ALL', label: 'All' }]} />
        }
      />
      {!sim ? (
        <SkeletonRows n={12} className="h-8" />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-line bg-surface">
          <table className="w-full table-fixed text-xs">
            <colgroup>
              <col />
              <col className="w-[3.4rem]" />
              <col className="w-[3.1rem]" />
              <col className="w-[3.1rem]" />
              <col className="w-[3.1rem]" />
              {hasMarket && <col className="w-[3.4rem]" />}
            </colgroup>
            <thead className="border-b border-line">
              <tr>
                <th scope="col" className="py-2 pl-3 text-left font-semibold">
                  <button type="button" onClick={() => setSort({ col: 'team', dir: 1 })} className={`${sort.col === 'team' ? 'text-fg' : 'text-faint hover:text-fg'}`}>Team</button>
                </th>
                {th('playoffs', 'Playoffs', 'Make playoffs')}
                {th('division', 'Div', 'Win division')}
                {th('bye', '#1', '#1 seed (bye)')}
                {th('sb', 'SB', 'Win Super Bowl')}
                {hasMarket && th('mkt', 'vs Mkt', `${kind === 'playoffs' ? 'Playoff' : 'Division'} % vs Polymarket`)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => <OddsRow key={r.team} r={r} hasMarket={hasMarket} />)}
            </tbody>
          </table>
        </div>
      )}
      {(hasPlayoffMkt || hasDivMkt) && (
        <div className="mt-2 flex items-center gap-1.5 px-1 text-[11px] text-faint">
          vs Polymarket
          {hasPlayoffMkt && hasDivMkt && (
            <Segmented<MktKind> label="Market" size="xs" value={kind} onChange={setMktKind}
              options={[{ value: 'playoffs', label: 'Playoffs' }, { value: 'division', label: 'Division' }]} />
          )}
          <InfoTip label="About market comparison">Polymarket prices for making the playoffs or winning the division, shown as our % minus theirs. Hover a value for the raw price.</InfoTip>
        </div>
      )}
    </div>
  )
}

function OddsRow({ r, hasMarket }: { r: Row; hasMarket: boolean }) {
  const t = useStore((s) => s.teamsById[r.team])
  const clinch = useStore((s) => s.clinch[r.team])
  const mine = useStore((s) => s.myTeam === r.team)
  return (
    <tr className={`border-b border-line/60 last:border-0 ${mine ? 'bg-gold/8' : ''}`}>
      <td className="py-1.5 pl-3">
        <div className="flex items-center gap-2">
          <TeamLogo team={r.team} size={20} />
          <span className="font-semibold" title={t?.displayName}>{r.team}</span>
          <ClinchChip c={clinch} />
        </div>
      </td>
      <HeatCell p={r.playoffs} shown={shownP(r.playoffs, clinch, 'playoffs')} strong />
      <HeatCell p={r.division} shown={shownP(r.division, clinch, 'division')} />
      <HeatCell p={r.bye} shown={shownP(r.bye, clinch, 'bye')} />
      <HeatCell p={r.sb} />
      {hasMarket && (
        <td className="px-1 py-1.5 pr-3 text-right tabular-nums" title={r.mkt != null ? `Polymarket ${pct(r.mkt)}` : 'No market'}>
          {r.mktDelta == null ? <span className="text-faint">–</span> : <Delta d={r.mktDelta} />}
        </td>
      )}
    </tr>
  )
}

function HeatCell({ p, shown = p, strong }: { p: number; shown?: number; strong?: boolean }) {
  const alpha = Math.round(Math.min(1, p) * 28)
  return (
    <td className="px-1 py-1.5 text-right">
      <span
        className={`inline-block min-w-[2.7rem] rounded-md px-1.5 py-0.5 tabular-nums ${strong ? 'font-bold' : 'font-medium'} ${p < 0.005 ? 'text-faint' : ''}`}
        style={{ background: p > 0.005 ? `color-mix(in oklab, var(--c-accent) ${alpha}%, transparent)` : undefined }}
      >
        {pct(shown)}
      </span>
    </td>
  )
}

export function Delta({ d }: { d: number }) {
  const v = Math.round(d * 100)
  if (v === 0) return <span className="text-faint">0</span>
  return <span className={`font-semibold ${v > 0 ? 'text-good' : 'text-bad'}`}>{v > 0 ? `+${v}` : `−${-v}`}</span>
}
