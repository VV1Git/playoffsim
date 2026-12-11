// Projected draft order 1-32 with the chance of landing the #1 pick.
import { useStore } from '../../state/store'
import { TeamLogo } from '../TeamLogo'
import { Meter, PanelHeader, SkeletonRows } from '../common'
import { pct } from '../format'

export function DraftPanel() {
  const draft = useStore((s) => s.sim?.projectedDraft)
  const myTeam = useStore((s) => s.myTeam)
  const maxFirst = draft ? Math.max(0.01, ...draft.map((d) => d.pFirst)) : 1
  return (
    <div>
      <PanelHeader
        title="Draft order"
        info={
          <div className="space-y-1.5">
            <p>Projected order from the simulations. Picks 1–18: non-playoff teams, worst first. 19–32: playoff teams by exit round.</p>
            <p><b>#1</b> = chance of the first overall pick.</p>
          </div>
        }
      />
      {!draft ? (
        <SkeletonRows n={12} className="h-9" />
      ) : (
        <ol className="overflow-hidden rounded-2xl border border-line bg-surface">
          {draft.map((d) => <DraftRow key={d.pick} pick={d.pick} team={d.team} pFirst={d.pFirst} max={maxFirst} mine={d.team === myTeam} />)}
        </ol>
      )}
    </div>
  )
}

function DraftRow({ pick, team, pFirst, max, mine }: { pick: number; team: string; pFirst: number; max: number; mine: boolean }) {
  const t = useStore((s) => s.teamsById[team])
  const rec = useStore((s) => { const r = s.records[team]; return r ? (r.t ? `${r.w}-${r.l}-${r.t}` : `${r.w}-${r.l}`) : '' })
  return (
    <li className={`flex h-10 items-center gap-2.5 border-b border-line/60 px-3 last:border-0 ${mine ? 'bg-gold/8' : ''} ${pick === 19 ? 'border-t-2 border-t-line' : ''}`}>
      <span className="w-5 text-right text-xs font-black tabular-nums text-muted">{pick}</span>
      <TeamLogo team={team} size={22} />
      <span className="flex min-w-0 flex-1 items-baseline gap-2">
        <span className="truncate text-sm font-semibold">{t?.name ?? team}</span>
        <span className="text-xs tabular-nums text-faint">{rec}</span>
      </span>
      {pFirst > 0.0005 && (
        <span className="flex w-24 items-center gap-2" title="Chance of #1 pick">
          <Meter p={pFirst / max} className="flex-1" />
          <span className="w-9 text-right text-xs font-semibold tabular-nums">{pct(pFirst)}</span>
        </span>
      )}
    </li>
  )
}
