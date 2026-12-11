// Division standings from decided games (real finals + your picks).
import { useMemo, useState } from 'react'
import type { Conference, DivisionName, TeamId } from '../../engine/types'
import { CONFERENCE_OF, DIVISIONS } from '../../engine/divisions'
import { useStore } from '../../state/store'
import { InfoTip } from '../InfoTip'
import { TeamLogo } from '../TeamLogo'
import { ClinchChip, ClinchLegend, PanelHeader, Segmented, SkeletonRows } from '../common'
import { pctStr, wlt } from '../format'

export function StandingsPanel() {
  const standings = useStore((s) => s.standings)
  const myTeam = useStore((s) => s.myTeam)
  const [conf, setConf] = useState<Conference>(() => (myTeam ? CONFERENCE_OF[myTeam] ?? 'AFC' : 'AFC'))
  const divs = (Object.keys(DIVISIONS) as DivisionName[]).filter((d) => d.startsWith(conf))
  return (
    <div>
      <PanelHeader
        title="Standings"
        info={
          <div className="space-y-2">
            <p>Real results plus every game you've decided. Undecided games don't count here.</p>
            <p>Order uses the full NFL tiebreakers.</p>
            <ClinchLegend />
          </div>
        }
        right={<Segmented<Conference> label="Conference" size="xs" value={conf} onChange={setConf} options={[{ value: 'AFC', label: 'AFC' }, { value: 'NFC', label: 'NFC' }]} />}
      />
      {!standings ? (
        <SkeletonRows n={8} className="h-24" />
      ) : (
        <div className="space-y-3">
          {divs.map((d) => <DivisionTable key={d} division={d} order={standings.divisions[d]?.order ?? DIVISIONS[d]} />)}
        </div>
      )}
    </div>
  )
}

/** Teams whose points include a made-up score (a game picked by winner or tie, without a score). */
function useEstimatedPoints(): Set<TeamId> {
  const picks = useStore((s) => s.scenario.picks)
  const gamesById = useStore((s) => s.gamesById)
  return useMemo(() => {
    const out = new Set<TeamId>()
    for (const [id, p] of Object.entries(picks)) {
      const g = gamesById[id]
      if (g && (p.kind === 'winner' || p.kind === 'tie')) { out.add(g.home); out.add(g.away) }
    }
    return out
  }, [picks, gamesById])
}

function Est() {
  return (
    <InfoTip label="Estimated points" className="ml-0.5 align-super" trigger={<span className="text-[9px] font-bold text-warn">*</span>}>
      PF and PA include made-up scores for games you picked without a score.
    </InfoTip>
  )
}

function DivisionTable({ division, order }: { division: DivisionName; order: TeamId[] }) {
  const records = useStore((s) => s.standings?.records)
  const clinch = useStore((s) => s.clinch)
  const myTeam = useStore((s) => s.myTeam)
  const est = useEstimatedPoints()
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface">
      <table className="w-full text-xs tabular-nums">
        <caption className="sr-only">{division}</caption>
        <thead>
          <tr className="border-b border-line text-[10px] uppercase tracking-wider text-faint">
            <th scope="col" className="py-2 pl-3 text-left font-bold text-muted">{division.slice(4)}</th>
            <th scope="col" className="px-1 text-right font-semibold" title="Wins-losses-ties">W-L</th>
            <th scope="col" className="px-1 text-right font-semibold" title="Win percentage">Pct</th>
            <th scope="col" className="px-1 text-right font-semibold" title="Division record">Div</th>
            <th scope="col" className="px-1 text-right font-semibold" title="Conference record">Conf</th>
            <th scope="col" className="px-1 text-right font-semibold" title="Points for">PF</th>
            <th scope="col" className="px-1 text-right font-semibold" title="Points against">PA</th>
            <th scope="col" className="w-8 pr-2"><span className="sr-only">Clinch</span></th>
          </tr>
        </thead>
        <tbody>
          {order.map((t, i) => {
            const r = records?.[t]
            return (
              <tr key={t} className={`border-b border-line/60 last:border-0 ${t === myTeam ? 'bg-gold/8' : ''}`}>
                <td className="py-1.5 pl-3">
                  <div className="flex items-center gap-2">
                    <TeamLogo team={t} size={18} />
                    <span className={i === 0 ? 'font-bold' : 'font-semibold text-muted'}>{t}</span>
                  </div>
                </td>
                <td className="px-1 text-right font-semibold">{r ? wlt(r.w, r.l, r.t) : '–'}</td>
                <td className="px-1 text-right text-muted">{r ? pctStr(r.pct) : '–'}</td>
                <td className="px-1 text-right text-muted">{r ? wlt(r.divW, r.divL, r.divT) : '–'}</td>
                <td className="px-1 text-right text-muted">{r ? wlt(r.confW, r.confL, r.confT) : '–'}</td>
                <td className="px-1 text-right text-muted">{r?.pf ?? '–'}</td>
                <td className="px-1 text-right text-muted whitespace-nowrap">{r?.pa ?? '–'}{r && est.has(t) && <Est />}</td>
                <td className="pr-2 text-right"><ClinchChip c={clinch[t]} /></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
