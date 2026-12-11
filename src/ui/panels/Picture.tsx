// Playoff picture: projected seeds 1-7 per conference plus the teams in the hunt.
import { memo, useMemo, useRef, useState } from 'react'
import type { Conference, LeagueSeeding, TeamId, TiebreakStep } from '../../engine/types'
import { CONFERENCE_OF, DIVISION_OF } from '../../engine/divisions'
import { useStore } from '../../state/store'
import { Floating } from '../Floating'
import { InfoTip } from '../InfoTip'
import { TeamLogo, useTeamColor } from '../TeamLogo'
import { ClinchChip, ClinchLegend, PanelHeader, PctBadge, SkeletonRows, clinchText, shownP } from '../common'
import { pct, tint } from '../format'

export interface PictureRow {
  seed: number
  team: TeamId
  prob?: number
  divisionWinner: boolean
  reasons: TiebreakStep[]
}

/** Seeds for a conference: exact when every game is decided, else projected from the sims. */
export function usePictureRows(conf: Conference): { rows: PictureRow[]; exact: boolean } | null {
  const sim = useStore((s) => s.sim)
  const standings = useStore((s) => s.standings)
  return useMemo(() => {
    if (sim?.exact) {
      const cs = sim.exact[conf]
      const divReasons = (t: TeamId) => sim.exact!.divisions[DIVISION_OF[t]]?.reasons ?? []
      return {
        exact: true,
        rows: cs.seeds.map((s) => ({
          seed: s.seed, team: s.team, prob: 1, divisionWinner: s.divisionWinner,
          reasons: [...s.reasons, ...(s.divisionWinner ? divReasons(s.team).filter((r) => r.teams.includes(s.team)) : [])],
        })),
      }
    }
    if (sim) {
      // Projected seeds have no single tiebreak story; show the tiebreaks that place each team in
      // the standings as of now (decided games only).
      const rows = [...sim.projected[conf]].sort((a, b) => a.seed - b.seed)
      return { exact: false, rows: rows.map((r) => ({ seed: r.seed, team: r.team, prob: r.prob, divisionWinner: r.seed <= 4, reasons: currentReasons(standings, r.team) })) }
    }
    if (standings) {
      return { exact: false, rows: standings[conf].seeds.map((s) => ({ seed: s.seed, team: s.team, divisionWinner: s.divisionWinner, reasons: s.reasons })) }
    }
    return null
  }, [sim, standings, conf])
}

/** Tiebreak steps that place `team` in the current standings (its seed, or its division spot). */
export function currentReasons(standings: LeagueSeeding | null, team: TeamId): TiebreakStep[] {
  if (!standings) return []
  const conf = CONFERENCE_OF[team]
  const seed = conf ? standings[conf]?.seeds.find((s) => s.team === team) : undefined
  const div = standings.divisions[DIVISION_OF[team]]?.reasons.filter((r) => r.teams.includes(team)) ?? []
  const out = [...(seed?.reasons ?? [])]
  for (const r of div) if (!out.some((x) => x.rule === r.rule && x.winner === r.winner && x.detail === r.detail)) out.push(r)
  return out
}

export function PicturePanel() {
  return (
    <div>
      <PanelHeader
        title="Playoff picture"
        info={
          <div className="space-y-2">
            <p>Most likely seeds from the simulations. Becomes exact once every game is decided.</p>
            <p><b>%</b> = chance to make the playoffs. Tap a team for its odds of each seed and any tiebreakers.</p>
            <ClinchLegend tiebreakDot />
          </div>
        }
      />
      <div data-export="picture" className="space-y-4 rounded-2xl bg-bg">
        <ConferencePicture conf="AFC" />
        <ConferencePicture conf="NFC" />
      </div>
    </div>
  )
}

const ConferencePicture = memo(function ConferencePicture({ conf }: { conf: Conference }) {
  const data = usePictureRows(conf)
  const sim = useStore((s) => s.sim)
  const hunt = useMemo(() => {
    if (!sim || !data) return []
    const inSeeds = new Set(data.rows.map((r) => r.team))
    return Object.values(sim.teams)
      .filter((t) => CONFERENCE_OF[t.team] === conf && !inSeeds.has(t.team) && t.pPlayoffs > 0)
      .sort((a, b) => b.pPlayoffs - a.pPlayoffs)
      .slice(0, 4)
  }, [sim, data, conf])

  return (
    <section aria-label={`${conf} playoff picture`} className="rounded-2xl border border-line bg-surface p-2">
      <div className="flex items-center justify-between px-2 pb-1.5 pt-1">
        <h3 className="text-xs font-black tracking-widest text-muted">{conf}</h3>
        {data?.exact && <span className="rounded-md bg-good/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-good">Final</span>}
      </div>
      {!data ? (
        <SkeletonRows n={7} className="h-10" />
      ) : (
        <ol className="space-y-0.5">
          {data.rows.map((r) => <SeedRow key={r.seed} row={r} conf={conf} />)}
        </ol>
      )}
      {hunt.length > 0 && (
        <>
          <div className="mx-2 mb-1 mt-3 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-faint">
            In the hunt
            <InfoTip label="About in the hunt" size={12}>Next teams out. % = chance to make the playoffs.</InfoTip>
          </div>
          <ul className="space-y-0.5">
            {hunt.map((t) => <HuntRow key={t.team} team={t.team} p={t.pPlayoffs} />)}
          </ul>
        </>
      )}
    </section>
  )
})

function SeedRow({ row, conf }: { row: PictureRow; conf: Conference }) {
  const t = useStore((s) => s.teamsById[row.team])
  const rec = useStore((s) => { const r = s.records[row.team]; return r ? (r.t ? `${r.w}-${r.l}-${r.t}` : `${r.w}-${r.l}`) : '' })
  const clinch = useStore((s) => s.clinch[row.team])
  const mine = useStore((s) => s.myTeam === row.team)
  const color = useTeamColor(row.team)
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  const generated = row.reasons.some((r) => r.usedGeneratedPoints)
  // Same number as the "in the hunt" rows: chance to make the playoffs (seed odds live in the popover).
  const pPlayoffs = useStore((s) => s.sim?.teams[row.team]?.pPlayoffs)
  const exactRow = useStore((s) => !!s.sim?.exact)
  const shown = shownP(pPlayoffs ?? row.prob, clinch, 'playoffs')
  return (
    <li>
      <button
        ref={btn}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={`Seed ${row.seed}: ${t?.displayName ?? row.team}`}
        className={`flex h-11 w-full items-center gap-2.5 rounded-xl px-2 text-left transition-colors hover:bg-surface-2 ${mine ? 'ring-1 ring-gold/50' : ''}`}
        style={row.seed === 1 ? { background: tint(color, 10) } : undefined}
      >
        <span className={`w-5 text-center text-sm font-black tabular-nums ${row.seed === 1 ? 'text-gold' : row.divisionWinner ? 'text-fg' : 'text-muted'}`}>{row.seed}</span>
        <TeamLogo team={row.team} size={26} />
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <span className="truncate text-sm font-semibold">{t?.name ?? row.team}</span>
          <span className="shrink-0 text-xs tabular-nums text-faint">{rec}</span>
          {row.reasons.length > 0 && <span className="size-1.5 shrink-0 self-center rounded-full bg-accent" aria-label="Placed by a tiebreaker" />}
          {generated && <span className="shrink-0 self-center text-[10px] text-warn" aria-label="Tiebreak used estimated points">*</span>}
        </span>
        <ClinchChip c={clinch} tip={false} />
        {shown != null && <PctBadge p={shown} className="text-xs" />}
      </button>
      <Floating anchor={btn} open={open} onClose={() => setOpen(false)} align="center" role="dialog"
        className="w-[min(20rem,calc(100vw-16px))] rounded-2xl border border-line bg-surface p-3 shadow-2xl shadow-black/40">
        <SeedDetail team={row.team} conf={conf} reasons={row.reasons} reasonsNow={!exactRow} />
      </Floating>
    </li>
  )
}

function HuntRow({ team, p }: { team: TeamId; p: number }) {
  const t = useStore((s) => s.teamsById[team])
  const rec = useStore((s) => { const r = s.records[team]; return r ? (r.t ? `${r.w}-${r.l}-${r.t}` : `${r.w}-${r.l}`) : '' })
  const clinch = useStore((s) => s.clinch[team])
  const mine = useStore((s) => s.myTeam === team)
  return (
    <li className={`flex h-9 items-center gap-2.5 rounded-xl px-2 ${mine ? 'ring-1 ring-gold/50' : ''}`}>
      <span className="w-5" />
      <TeamLogo team={team} size={20} className="opacity-80" />
      <span className="flex min-w-0 flex-1 items-baseline gap-2">
        <span className="truncate text-sm text-muted">{t?.name ?? team}</span>
        <span className="text-xs tabular-nums text-faint">{rec}</span>
      </span>
      <ClinchChip c={clinch} />
      <PctBadge p={shownP(p, clinch, 'playoffs')} className="text-xs" />
    </li>
  )
}

/** Popover body: seed distribution, playoff-round odds and tiebreak reasons for one team. */
export function SeedDetail({ team, conf, reasons, compact = false, reasonsNow = false }: {
  team: TeamId
  conf: Conference
  reasons: TiebreakStep[]
  compact?: boolean
  /** reasons come from the current standings, not from a final seeding */
  reasonsNow?: boolean
}) {
  const t = useStore((s) => s.teamsById[team])
  const r = useStore((s) => s.sim?.teams[team])
  const clinch = useStore((s) => s.clinch[team])
  const color = useTeamColor(team)
  const max = r ? Math.max(...r.pSeed, 1 - r.pPlayoffs, 0.01) : 1
  const status = clinchText(clinch)
  return (
    <div className="space-y-3">
      {!compact && <div className="flex items-center gap-2">
        <TeamLogo team={team} size={28} />
        <div className="min-w-0">
          <div className="truncate text-sm font-bold">{t?.displayName ?? team}</div>
          <div className="text-[11px] text-muted">{conf} · playoffs {pct(shownP(r?.pPlayoffs, clinch, 'playoffs'))}</div>
          {status && <div className="text-[11px] font-semibold text-fg">{status}</div>}
        </div>
      </div>}
      {r && (
        <div>
          <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-faint">Seed odds</div>
          <div className="flex h-20 items-end gap-1">
            {[...r.pSeed, 1 - r.pPlayoffs].map((p, i) => (
              <div key={i} className="flex flex-1 flex-col items-center gap-1">
                <span className="text-[9px] tabular-nums text-muted">{p >= 0.005 ? Math.round(p * 100) : ''}</span>
                <div className="w-full rounded-t" style={{ height: `${Math.max(2, (p / max) * 44)}px`, background: i < 7 ? color : 'var(--c-surface-3)' }} />
                <span className="text-[10px] font-semibold text-faint">{i < 7 ? i + 1 : 'Out'}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {r && r.pPlayoffs > 0 && (
        <div>
          <div className="mb-1 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-faint">
            Playoff run
            <InfoTip label="About playoff run" size={12}>Chance to reach each round, and to win it all.</InfoTip>
          </div>
          <div className="grid grid-cols-4 gap-1 text-center">
            {([['Div rd', r.pWinWildCard], ['Conf', r.pWinDivisional], ['SB', r.pWinConference], ['Champ', r.pWinSuperBowl]] as const).map(([label, p]) => (
              <div key={label} className="rounded-lg bg-surface-2 py-1">
                <div className="text-xs font-bold tabular-nums">{pct(p)}</div>
                <div className="text-[9px] font-semibold uppercase tracking-wide text-faint">{label}</div>
              </div>
            ))}
          </div>
        </div>
      )}
      {reasons.length > 0 && (
        <div>
          <div className="mb-1 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-faint">
            {reasonsNow ? 'Tiebreakers now' : 'Tiebreakers'}
            {reasonsNow && <InfoTip label="About tiebreakers now" size={12}>From the standings as they are now (decided games only).</InfoTip>}
          </div>
          <ul className="space-y-1.5">
            {reasons.map((s, i) => (
              <li key={i} className="rounded-lg bg-surface-2 px-2 py-1.5 text-xs">
                <div className="flex items-center gap-1.5">
                  <b>{s.winner}</b>
                  <span className="text-muted">over {s.teams.filter((x) => x !== s.winner).join(', ')}</span>
                  {s.usedGeneratedPoints && (
                    <InfoTip label="Estimated points" className="ml-auto" trigger={<span className="text-[10px] text-warn">est. pts</span>}>
                      Uses made-up scores for games picked without a score.
                    </InfoTip>
                  )}
                </div>
                <div className="text-muted"><span className="font-semibold text-fg">{s.rule}</span>{s.detail ? ` · ${s.detail}` : ''}</div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
