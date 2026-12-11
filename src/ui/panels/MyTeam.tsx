// "My team": headline odds, who to root for, and team-strength sliders.
import { memo, useState } from 'react'
import type { DivisionName, LeverageRow, TeamId } from '../../engine/types'
import { CONFERENCE_OF, DIVISIONS } from '../../engine/divisions'
import { ELO_PER_POINT } from '../../engine/elo'
import { useStore } from '../../state/store'
import { InfoTip, Popover } from '../InfoTip'
import { TeamLogo, useTeamColor } from '../TeamLogo'
import { ClinchChip, PanelHeader, Segmented, SkeletonRows, shownP } from '../common'
import { leverageFor, type LeverageTarget } from '../../engine/leverage'
import { pct, pts, tint } from '../format'
import { IconCheck, IconChevronDown, IconHeart, IconX } from '../icons'
import { SeedDetail } from './Picture'

export function MyTeamPanel() {
  const myTeam = useStore((s) => s.myTeam)
  return (
    <div className="space-y-4">
      <PanelHeader title="My team" right={<TeamPicker />} />
      {!myTeam ? (
        <div className="rounded-2xl border border-line bg-surface p-3">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-muted"><IconHeart size={14} /> Pick your team</div>
          <TeamGrid />
        </div>
      ) : (
        <>
          <TeamOverview team={myTeam} />
          <RootFor team={myTeam} />
        </>
      )}
      <StrengthPanel />
    </div>
  )
}

function TeamPicker() {
  const myTeam = useStore((s) => s.myTeam)
  const setMyTeam = useStore((s) => s.setMyTeam)
  return (
    <Popover
      label="Choose team"
      align="end"
      buttonClassName="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-2 text-xs font-semibold hover:bg-surface-2"
      trigger={<>{myTeam ? <TeamLogo team={myTeam} size={18} /> : null}{myTeam ?? 'Choose'}<IconChevronDown size={13} className="text-muted" /></>}
      className="w-[min(22rem,calc(100vw-16px))] p-3"
    >
      {(close) => <TeamGrid onPick={close} />}
    </Popover>
  )
}

/** Team grid by division. Defaults to choosing My Team; pass value/onSelect to use it for something else. */
function TeamGrid({ onPick, value, onSelect }: { onPick?: () => void; value?: TeamId | null; onSelect?: (t: TeamId) => void }) {
  const storeTeam = useStore((s) => s.myTeam)
  const setStoreTeam = useStore((s) => s.setMyTeam)
  const myTeam = onSelect ? value ?? null : storeTeam
  const setMyTeam = (t: TeamId | null) => { if (onSelect) { if (t) onSelect(t) } else setStoreTeam(t) }
  return (
    <div className="space-y-2">
      {(['AFC', 'NFC'] as const).map((c) => (
        <div key={c}>
          <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-faint">{c}</div>
          <div className="grid grid-cols-4 gap-1">
            {(Object.keys(DIVISIONS) as DivisionName[]).filter((d) => d.startsWith(c)).map((d) => (
              <div key={d} className="flex flex-col gap-1" role="group" aria-label={d}>
                {DIVISIONS[d].map((t) => (
                  <button key={t} type="button" onClick={() => { setMyTeam(t); onPick?.() }} aria-label={t} aria-pressed={t === myTeam}
                    className={`flex h-8 items-center gap-1.5 rounded-lg px-1.5 text-xs font-semibold transition-colors ${t === myTeam ? 'bg-accent/15 text-accent' : 'hover:bg-surface-2'}`}>
                    <TeamLogo team={t} size={18} />{t}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      ))}
      {myTeam && onPick && !onSelect && (
        <button type="button" onClick={() => { setMyTeam(null); onPick() }} className="w-full rounded-lg py-1.5 text-xs font-semibold text-muted hover:bg-surface-2">Clear</button>
      )}
    </div>
  )
}

function TeamOverview({ team }: { team: TeamId }) {
  const t = useStore((s) => s.teamsById[team])
  const r = useStore((s) => s.sim?.teams[team])
  const rec = useStore((s) => { const x = s.records[team]; return x ? (x.t ? `${x.w}-${x.l}-${x.t}` : `${x.w}-${x.l}`) : '' })
  const clinch = useStore((s) => s.clinch[team])
  const color = useTeamColor(team)
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="flex items-center gap-3 px-4 py-3" style={{ background: `linear-gradient(120deg, ${tint(color, 28)}, transparent 70%)` }}>
        <TeamLogo team={team} size={44} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-base font-bold">{t?.displayName ?? team}</div>
          <div className="flex items-center gap-2 text-xs text-muted">
            <span className="tabular-nums">{rec}</span>
            {r && <span className="tabular-nums">· proj. {r.meanWins.toFixed(1)} W</span>}
          </div>
        </div>
        <ClinchChip c={clinch} />
      </div>
      {!r ? (
        <div className="p-3"><SkeletonRows n={1} className="h-16" /></div>
      ) : (
        <div className="grid grid-cols-4 divide-x divide-line border-t border-line">
          <Stat label="Playoffs" p={r.pPlayoffs} shown={shownP(r.pPlayoffs, clinch, 'playoffs')} color={color} />
          <Stat label="Division" p={r.pDivision} shown={shownP(r.pDivision, clinch, 'division')} color={color} />
          <Stat label="#1 seed" p={r.pBye} shown={shownP(r.pBye, clinch, 'bye')} color={color} />
          <Stat label="Title" p={r.pWinSuperBowl} color={color} />
        </div>
      )}
      {r && (
        <div className="border-t border-line p-3">
          <SeedDetail team={team} conf={CONFERENCE_OF[team]} reasons={[]} compact />
        </div>
      )}
    </div>
  )
}

function Stat({ label, p, shown = p, color }: { label: string; p: number; shown?: number; color: string }) {
  return (
    <div className="px-2 py-2.5 text-center">
      <div className="text-lg font-black tabular-nums leading-tight">{pct(shown)}</div>
      <div className="text-[10px] font-semibold uppercase tracking-wide text-faint">{label}</div>
      <div className="mx-auto mt-1.5 h-1 w-10 overflow-hidden rounded-full bg-surface-3">
        <div className="h-full rounded-full" style={{ width: `${Math.min(1, p) * 100}%`, background: color }} />
      </div>
    </div>
  )
}

const TARGET_WORDS: Record<LeverageTarget, string> = { playoffs: 'playoff', division: 'division', bye: '#1 seed' }

function RootFor({ team }: { team: TeamId }) {
  const [target, setTarget] = useState<LeverageTarget>('playoffs')
  const rows = useStore((s) => leverageFor(s.sim, team, target))
  const hasSim = useStore((s) => !!s.sim)
  return (
    <section>
      <div className="mb-2 flex items-center gap-1.5">
        <h3 className="text-sm font-bold">Root for</h3>
        <InfoTip label="About root for">
          Games that move {team}'s {TARGET_WORDS[target]} odds the most. Number = % gained if that team wins vs. if it loses. Tap to pick it.
        </InfoTip>
        <Segmented<LeverageTarget> label="Root for goal" size="xs" className="ml-auto" value={target} onChange={setTarget}
          options={[{ value: 'playoffs', label: 'Playoffs' }, { value: 'division', label: 'Division' }, { value: 'bye', label: '#1' }]} />
      </div>
      {!hasSim ? (
        <SkeletonRows n={4} className="h-11" />
      ) : !rows?.length ? (
        <div className="rounded-2xl border border-line bg-surface py-6 text-center text-xs text-muted">Nothing left to root for</div>
      ) : (
        <ul className="overflow-hidden rounded-2xl border border-line bg-surface">
          {rows.slice(0, 10).map((r) => <RootRow key={r.gameId} row={r} me={team} />)}
        </ul>
      )}
    </section>
  )
}

const RootRow = memo(function RootRow({ row, me }: { row: LeverageRow; me: TeamId }) {
  const g = useStore((s) => s.gamesById[row.gameId])
  const pick = useStore((s) => s.scenario.picks[row.gameId])
  const setPick = useStore((s) => s.setPick)
  const color = useTeamColor(row.rootFor)
  if (!g) return null
  const other = row.rootFor === g.home ? g.away : g.home
  const picked = pick?.kind === 'winner' && pick.team === row.rootFor
  const swing = Math.abs(row.swing)
  return (
    <li className="border-b border-line/60 last:border-0">
      <button
        type="button"
        onClick={() => setPick(g.id, picked ? undefined : { kind: 'winner', team: row.rootFor })}
        aria-pressed={picked}
        aria-label={`Root for ${row.rootFor} over ${other}, week ${g.week}`}
        className="flex h-12 w-full items-center gap-2.5 px-3 text-left transition-colors hover:bg-surface-2"
      >
        <span className="w-10 shrink-0 whitespace-nowrap text-[10px] font-bold uppercase text-faint">Wk {g.week}</span>
        <span className="flex items-center gap-1.5 rounded-lg px-1.5 py-1" style={{ background: tint(color, 18) }}>
          <TeamLogo team={row.rootFor} size={20} />
          <span className="text-xs font-bold">{row.rootFor}</span>
        </span>
        <span className="text-[11px] text-faint">over</span>
        <span className={`flex items-center gap-1.5 ${other === me ? '' : 'opacity-60'}`}>
          <TeamLogo team={other} size={16} />
          <span className="text-xs font-semibold">{other}</span>
        </span>
        <span className="ml-auto flex items-center gap-2">
          <span className="text-sm font-bold tabular-nums text-good" title={`${pct(row.pIfHome)} if ${g.home} wins · ${pct(row.pIfAway)} if ${g.away} wins`}>{pts(swing)}</span>
          <span className={`flex size-5 items-center justify-center rounded-full ${picked ? 'bg-good text-white' : 'border border-line text-transparent'}`}><IconCheck size={12} /></span>
        </span>
      </button>
    </li>
  )
})

function StrengthPanel() {
  const myTeam = useStore((s) => s.myTeam)
  const strength = useStore((s) => s.scenario.strength)
  const setStrength = useStore((s) => s.setStrength)
  const clearStrength = useStore((s) => s.clearStrength)
  const [chosen, setChosen] = useState<TeamId | null>(null)
  const team = chosen ?? myTeam
  const v = team ? strength[team] ?? 0 : 0
  const adjusted = Object.entries(strength).filter(([, x]) => x)
  const fmt = (elo: number) => {
    const p = elo / ELO_PER_POINT
    const s = Math.abs(p) % 1 ? Math.abs(p).toFixed(1) : String(Math.abs(p))
    return p > 0 ? `+${s}` : p < 0 ? `−${s}` : '0'
  }
  return (
    <section>
      <div className="mb-2 flex items-center gap-1.5">
        <h3 className="text-sm font-bold">Team strength</h3>
        <InfoTip label="About team strength">
          Make any team better or worse, in points per game vs. an average opponent. Only affects games without market odds or your own pick. {ELO_PER_POINT} Elo = 1 point.
        </InfoTip>
        {adjusted.length > 0 && (
          <button type="button" onClick={() => clearStrength()} className="ml-auto rounded-lg px-2 py-1 text-xs font-semibold text-muted hover:bg-surface-2 hover:text-fg">Reset all</button>
        )}
      </div>
      <div className="rounded-2xl border border-line bg-surface p-3">
        <div className="flex items-center gap-3">
          <Popover
            label="Team to adjust"
            align="start"
            buttonClassName="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-line px-1.5 text-xs font-semibold hover:bg-surface-2"
            trigger={<>{team ? <TeamLogo team={team} size={20} /> : null}{team ?? 'Team'}<IconChevronDown size={12} className="text-muted" /></>}
            className="w-[min(22rem,calc(100vw-16px))] p-3"
          >
            {(close) => <TeamGrid value={team} onSelect={(t) => { setChosen(t); close() }} />}
          </Popover>
          <input
            type="range"
            min={-150}
            max={150}
            step={12.5}
            value={v}
            disabled={!team}
            onChange={(e) => { if (team) setStrength(team, Number(e.target.value)) }}
            onDoubleClick={() => { if (team) clearStrength(team) }}
            aria-label={`${team ?? 'Team'} strength adjustment`}
            aria-valuetext={`${fmt(v)} points`}
            className="min-w-0 flex-1 disabled:opacity-40"
          />
          <span className={`w-14 shrink-0 text-right text-sm font-bold tabular-nums ${v > 0 ? 'text-good' : v < 0 ? 'text-bad' : 'text-muted'}`}>{fmt(v)} pts</span>
        </div>
        {adjusted.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5 border-t border-line pt-3">
            {adjusted.map(([t, x]) => (
              <span key={t} className={`inline-flex h-7 items-center gap-1 rounded-full pl-1 pr-1 text-xs font-semibold ${t === team ? 'bg-accent/15' : 'bg-surface-2'}`}>
                <button type="button" onClick={() => setChosen(t)} aria-label={`Adjust ${t}`} className="inline-flex items-center gap-1.5 rounded-full pl-0.5 pr-1">
                  <TeamLogo team={t} size={16} />
                  {t}
                  <span className={`tabular-nums ${x > 0 ? 'text-good' : 'text-bad'}`}>{fmt(x)}</span>
                </button>
                <button type="button" onClick={() => clearStrength(t)} aria-label={`Reset ${t} strength`} className="flex size-5 items-center justify-center rounded-full text-faint hover:bg-surface-3 hover:text-fg">
                  <IconX size={11} />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
