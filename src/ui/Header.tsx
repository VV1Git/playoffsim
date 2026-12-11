// Top bar: brand, data freshness, share, saved scenarios, image export, settings, reset.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { hasEdits, ITERATION_OPTIONS, useStore } from '../state/store'
import { deleteSaved, exportPng, listSaved, loadSaved, renameSaved, saveScenario, shareUrl, type SavedScenario } from '../share'
import { lastLiveRefreshAt } from '../data/load'
import { InfoTip, Popover } from './InfoTip'
import { ago, fullDate } from './format'
import { IconCheck, IconFolder, IconFootball, IconGear, IconImage, IconLink, IconPencil, IconReset, IconTrash, IconX } from './icons'

export function Header() {
  const ready = useStore((s) => s.status === 'ready')
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-bg/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-2 px-3 sm:px-5">
        <div className="flex items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-xl bg-accent text-white shadow-lg shadow-accent/30"><IconFootball size={18} /></span>
          <span className="hidden text-[15px] font-black tracking-tight sm:inline">Playoff Sim</span>
        </div>
        {ready && <Freshness />}
        <ScenarioName />
        <div className="ml-auto flex items-center gap-0.5">
          {ready && (
            <>
              <ShareButton />
              <ScenariosMenu />
              <ExportButton />
              <SettingsMenu />
              <ResetButton />
            </>
          )}
        </div>
      </div>
      <SimProgress />
    </header>
  )
}

const btnCls = 'inline-flex h-9 items-center justify-center gap-1.5 rounded-xl px-2.5 text-sm font-medium text-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-40'

function useTick(ms = 60_000) {
  const [, set] = useState(0)
  useEffect(() => {
    const id = setInterval(() => set((x) => x + 1), ms)
    return () => clearInterval(id)
  }, [ms])
}

function Freshness() {
  useTick()
  const oddsAt = useStore((s) => s.odds?.fetchedAt)
  const seasonAt = useStore((s) => s.season?.fetchedAt)
  const liveAt = useStore((s) => s.liveCheckedAt) ?? lastLiveRefreshAt()
  const anyLive = useStore((s) => s.season?.games.some((g) => g.status === 'live') ?? false)
  const iterations = useStore((s) => s.sim?.iterations)
  const ms = useStore((s) => s.sim?.elapsedMs)
  const label = oddsAt ? `Odds ${ago(oddsAt)}` : `Data ${ago(seasonAt)}`
  return (
    <InfoTip
      label="Data freshness"
      className="ml-1 h-7 gap-1.5 rounded-lg bg-surface-2 px-2 text-[11px] font-semibold text-muted"
      trigger={<>{anyLive && <span className="size-1.5 animate-pulse rounded-full bg-live" />}<span className="whitespace-nowrap">{label}</span></>}
    >
      <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <span className="text-muted">Odds</span><span>{oddsAt ? fullDate(oddsAt) : 'Elo only'}</span>
        <span className="text-muted">Schedule</span><span>{seasonAt ? fullDate(seasonAt) : '–'}</span>
        <span className="text-muted">Scores</span><span>{liveAt ? `checked ${ago(liveAt)}` : 'snapshot'}</span>
        {iterations != null && (<><span className="text-muted">Sims</span><span>{iterations.toLocaleString()} in {((ms ?? 0) / 1000).toFixed(1)}s</span></>)}
      </div>
      <p className="mt-1.5 text-muted">Odds: Kalshi markets, refreshed every 2h. Scores refresh live from ESPN.</p>
    </InfoTip>
  )
}

function ScenarioName() {
  const name = useStore((s) => s.scenarioName)
  const edits = useStore((s) => hasEdits(s.scenario))
  if (!name && !edits) return null
  return (
    <span className="ml-1 hidden max-w-[12rem] items-center gap-1.5 truncate rounded-lg px-2 py-1 text-xs font-semibold text-muted md:inline-flex">
      <span className={`size-1.5 rounded-full ${edits ? 'bg-accent' : 'bg-faint'}`} />
      <span className="truncate">{name ?? 'Custom'}</span>
    </span>
  )
}

function ShareButton() {
  const toast = useStore((s) => s.toast)
  const share = async () => {
    const { scenario, season } = useStore.getState()
    if (!season) return
    let url: string
    try { url = shareUrl(scenario, season) } catch { toast({ kind: 'error', text: 'Could not build link' }); return }
    try {
      await navigator.clipboard.writeText(url)
      toast({ kind: 'success', text: 'Link copied' })
    } catch {
      toast({ kind: 'info', text: 'Copy this link', details: [url], duration: 0 })
    }
  }
  return (
    <button type="button" onClick={share} className={btnCls} aria-label="Copy share link" title="Copy share link">
      <IconLink size={17} /><span className="hidden sm:inline">Share</span>
    </button>
  )
}

function ExportButton() {
  const toast = useStore((s) => s.toast)
  const [busy, setBusy] = useState(false)
  const run = async () => {
    const st = useStore.getState()
    if (!st.sim && !st.standings) { toast({ text: 'Nothing to export yet' }); return }
    setBusy(true)
    try {
      const target = st.panel === 'bracket' ? 'bracket' : 'picture'
      if (st.panel !== target) st.setPanel(target)
      const desktop = matchMedia('(min-width: 1024px)').matches
      if (!desktop && st.mobileTab !== target) st.setMobileTab(target)
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const el = [...document.querySelectorAll<HTMLElement>(`[data-export="${target}"]`)].find((e) => e.offsetParent !== null)
      if (!el) throw new Error('panel not visible')
      await exportPng(el, `playoff-${target}-${st.season?.season ?? ''}.png`)
      toast({ kind: 'success', text: 'Image saved' })
    } catch (e) {
      toast({ kind: 'error', text: 'Export failed', details: [e instanceof Error ? e.message : String(e)] })
    } finally {
      setBusy(false)
    }
  }
  return (
    <button type="button" onClick={run} disabled={busy} className={btnCls} aria-label="Export image of playoff picture or bracket" title="Export image">
      <IconImage size={17} />
    </button>
  )
}

function ResetButton() {
  const reset = useStore((s) => s.reset)
  const edits = useStore((s) => hasEdits(s.scenario))
  return (
    <button type="button" onClick={reset} disabled={!edits} className={btnCls} aria-label="Reset all picks" title="Reset all picks">
      <IconReset size={17} />
    </button>
  )
}

function SettingsMenu() {
  const iterations = useStore((s) => s.iterations)
  const setIterations = useStore((s) => s.setIterations)
  const sim = useStore((s) => s.sim)
  return (
    <Popover label="Settings" trigger={<IconGear size={17} />} buttonClassName={btnCls} className="w-72 p-3">
      <div className="mb-2 flex items-center gap-1.5">
        <span className="text-xs font-bold">Simulations</span>
        <InfoTip label="About simulations">More seasons = steadier % but slower updates. 20k is plenty for most uses.</InfoTip>
        {sim && <span className="ml-auto text-[11px] tabular-nums text-faint">{(sim.elapsedMs / 1000).toFixed(1)}s last run</span>}
      </div>
      <div className="grid grid-cols-5 gap-1" role="radiogroup" aria-label="Number of simulations">
        {ITERATION_OPTIONS.map((n) => (
          <button key={n} type="button" role="radio" aria-checked={n === iterations} onClick={() => setIterations(n)}
            className={`h-8 rounded-lg text-xs font-semibold tabular-nums transition-colors ${n === iterations ? 'bg-accent text-white' : 'bg-surface-2 text-muted hover:text-fg'}`}>
            {n / 1000}k
          </button>
        ))}
      </div>
    </Popover>
  )
}

function ScenariosMenu() {
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<SavedScenario[]>([])
  const [name, setName] = useState('')
  const [renaming, setRenaming] = useState<string | null>(null)
  const [renameVal, setRenameVal] = useState('')
  const [confirmDel, setConfirmDel] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const toast = useStore((s) => s.toast)
  const scenarioName = useStore((s) => s.scenarioName)
  const edits = useStore((s) => hasEdits(s.scenario))

  const refresh = () => setList(listSaved())
  useEffect(() => {
    if (!open) return
    refresh()
    setName(scenarioName && scenarioName !== 'Shared link' ? scenarioName : '')
    setRenaming(null)
    setConfirmDel(null)
    setTimeout(() => inputRef.current?.focus(), 30)
  }, [open, scenarioName])

  const save = (e: FormEvent) => {
    e.preventDefault()
    const { scenario, season, setScenarioName } = useStore.getState()
    if (!season) return
    const saved = saveScenario(name || `Scenario ${list.length + 1}`, scenario, season)
    setScenarioName(saved.name)
    refresh()
    toast({ kind: 'success', text: `Saved “${saved.name}”` })
  }
  const load = (s: SavedScenario) => {
    const { season, replaceScenario } = useStore.getState()
    if (!season) return
    const res = loadSaved(s.id, season)
    if (!res) { toast({ kind: 'error', text: 'Could not load scenario' }); return }
    replaceScenario(res.scenario, s.name)
    setOpen(false)
    if (res.warnings.length) toast({ kind: 'warn', text: `Loaded “${s.name}” with changes`, details: res.warnings, duration: 12000 })
    else toast({ kind: 'success', text: `Loaded “${s.name}”` })
  }
  const commitRename = (id: string) => {
    if (renameVal.trim()) {
      renameSaved(id, renameVal)
      if (list.find((x) => x.id === id)?.name === scenarioName) useStore.getState().setScenarioName(renameVal.trim())
    }
    setRenaming(null)
    refresh()
  }
  const del = (id: string) => {
    if (confirmDel !== id) { setConfirmDel(id); return }
    deleteSaved(id)
    setConfirmDel(null)
    refresh()
  }

  return (
    <Popover
      label="Saved scenarios"
      open={open}
      onOpenChange={setOpen}
      trigger={<><IconFolder size={17} /><span className="hidden sm:inline">Scenarios</span></>}
      buttonClassName={btnCls}
      className="w-[min(20rem,calc(100vw-16px))] p-3"
    >
      <form onSubmit={save} className="flex gap-2">
        <input
          ref={inputRef}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name this scenario"
          aria-label="Scenario name"
          maxLength={60}
          className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface-2 px-2.5 text-sm outline-none placeholder:text-faint focus:border-accent"
        />
        <button type="submit" disabled={!edits && !name} className="h-9 rounded-lg bg-accent px-3 text-sm font-semibold text-white disabled:opacity-40">Save</button>
      </form>
      <div className="mt-3">
        {list.length === 0 ? (
          <div className="py-4 text-center text-xs text-faint">No saved scenarios</div>
        ) : (
          <ul className="max-h-72 space-y-0.5 overflow-y-auto scrollbar-thin">
            {list.map((s) => (
              <li key={s.id} className="group flex items-center gap-1 rounded-lg hover:bg-surface-2">
                {renaming === s.id ? (
                  <form className="flex flex-1 items-center gap-1 p-1" onSubmit={(e) => { e.preventDefault(); commitRename(s.id) }}>
                    <input autoFocus value={renameVal} onChange={(e) => setRenameVal(e.target.value)} aria-label="New name" maxLength={60}
                      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setRenaming(null) } }}
                      className="h-8 min-w-0 flex-1 rounded-md border border-accent bg-surface-2 px-2 text-sm outline-none" />
                    <button type="submit" aria-label="Save name" className="flex size-8 items-center justify-center rounded-md text-good hover:bg-surface-3"><IconCheck size={15} /></button>
                    <button type="button" aria-label="Cancel rename" onClick={() => setRenaming(null)} className="flex size-8 items-center justify-center rounded-md text-muted hover:bg-surface-3"><IconX size={15} /></button>
                  </form>
                ) : (
                  <>
                    <button type="button" onClick={() => load(s)} className="min-w-0 flex-1 px-2 py-1.5 text-left" aria-label={`Load ${s.name}`}>
                      <div className="truncate text-sm font-semibold">{s.name}</div>
                      <div className="text-[11px] text-faint">{ago(s.savedAt)}</div>
                    </button>
                    <button type="button" aria-label={`Rename ${s.name}`} onClick={() => { setRenaming(s.id); setRenameVal(s.name) }}
                      className="flex size-8 items-center justify-center rounded-md text-faint hover:bg-surface-3 hover:text-fg"><IconPencil size={14} /></button>
                    <button type="button" aria-label={confirmDel === s.id ? `Confirm delete ${s.name}` : `Delete ${s.name}`} onClick={() => del(s.id)}
                      className={`flex h-8 items-center justify-center rounded-md px-2 text-xs font-semibold ${confirmDel === s.id ? 'bg-bad/15 text-bad' : 'text-faint hover:bg-surface-3 hover:text-bad'}`}>
                      {confirmDel === s.id ? 'Delete?' : <IconTrash size={14} />}
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Popover>
  )
}

function SimProgress() {
  const busy = useStore((s) => s.simBusy)
  const p = useStore((s) => s.simProgress)
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 overflow-hidden" role="progressbar" aria-label="Simulating" aria-valuemin={0} aria-valuemax={100} aria-valuenow={busy ? Math.round(p * 100) : undefined} aria-hidden={!busy}>
      <div
        className="h-full bg-accent transition-[width,opacity] duration-200"
        style={{ width: busy ? `${Math.max(4, p * 100)}%` : '100%', opacity: busy ? 1 : 0 }}
      />
    </div>
  )
}
