// App state (Zustand). Holds data, the user's scenario, and simulation output.
// Any change to season/odds/scenario/iterations re-runs the worker simulation (debounced).
import { create } from 'zustand'
import type {
  ClinchResult, Game, LeagueSeeding, OddsData, Pick, Scenario, SeasonData, SimOutput, Team, TeamId, TeamRecord,
} from '../engine/types'
import { decidedResults, emptyScenario } from '../engine/resolve'
import { computeRecords } from '../engine/standings'
import { seedLeague } from '../engine/seeding'
import { eloGameProb } from '../engine/elo'
import { seedsOf, validBracketPicks, type BracketSeeds } from '../engine/playoffs'
import { loadOdds, loadSeason, startLivePolling, lastLiveRefreshAt } from '../data/load'
import { clearUrlScenario, scenarioFromUrl } from '../share'
import { cancelSimulation, getSimWorker, isSimCancelled } from '../worker/client'

export type PanelId = 'picture' | 'odds' | 'bracket' | 'standings' | 'draft' | 'myteam'
export type MobileTab = 'games' | PanelId
export type Scheme = 'dark' | 'light'

export interface ToastMsg {
  id: number
  text: string
  kind?: 'info' | 'success' | 'warn' | 'error'
  details?: string[]
  action?: { label: string; run: () => void }
  /** ms before auto-dismiss; 0 = stays until dismissed */
  duration?: number
}

export interface WeekInfo {
  current: number
  remaining: number[]
  played: number[]
  all: number[]
}

export const ITERATION_OPTIONS = [5000, 10000, 20000, 50000, 100000]
const LS_TEAM = 'playoffsim.myTeam'
const LS_ITER = 'playoffsim.iterations'

export interface AppState {
  status: 'loading' | 'ready' | 'error'
  loadError: string | null
  season: SeasonData | null
  odds: OddsData | null
  gamesById: Record<string, Game>
  teamsById: Record<TeamId, Team>
  /** game ids per week, sorted by kickoff */
  weekGames: Record<number, string[]>
  weeks: WeekInfo
  scenario: Scenario
  /** records from decided games (finals + picks), computed on the main thread */
  records: Record<TeamId, TeamRecord>
  sim: SimOutput | null
  simBusy: boolean
  simProgress: number
  simError: string | null
  standings: LeagueSeeding | null
  clinch: Record<TeamId, ClinchResult>
  week: number
  myTeam: TeamId | null
  iterations: number
  panel: PanelId
  mobileTab: MobileTab
  scheme: Scheme
  liveCheckedAt: string | null
  /** name of the saved scenario last loaded/saved (display only) */
  scenarioName: string | null
  toasts: ToastMsg[]

  init: () => Promise<void>
  setPick: (gameId: string, pick: Pick | undefined) => void
  pickFavorites: (week: number) => void
  clearWeek: (week: number) => void
  setStrength: (team: TeamId, elo: number) => void
  clearStrength: (team?: TeamId) => void
  setBracketPick: (slot: string, team: TeamId | undefined) => void
  clearBracket: () => void
  replaceScenario: (s: Scenario, name?: string | null) => void
  reset: () => void
  setWeek: (w: number) => void
  setMyTeam: (t: TeamId | null) => void
  setIterations: (n: number) => void
  setPanel: (p: PanelId) => void
  setMobileTab: (t: MobileTab) => void
  setScenarioName: (n: string | null) => void
  toast: (t: Omit<ToastMsg, 'id'>) => number
  dismissToast: (id: number) => void
}

const readLS = (k: string): string | null => {
  try { return localStorage.getItem(k) } catch { return null }
}
const writeLS = (k: string, v: string | null) => {
  try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v) } catch { /* ignore */ }
}

const initialScheme = (): Scheme =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'

const initialIterations = () => {
  const n = Number(readLS(LS_ITER))
  return ITERATION_OPTIONS.includes(n) ? n : 20000
}

function computeWeeks(games: Game[]): { weeks: WeekInfo; weekGames: Record<number, string[]> } {
  const by: Record<number, Game[]> = {}
  for (const g of games) (by[g.week] ??= []).push(g)
  const all = Object.keys(by).map(Number).sort((a, b) => a - b)
  const weekGames: Record<number, string[]> = {}
  for (const w of all) weekGames[w] = by[w].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)).map((g) => g.id)
  const remaining = all.filter((w) => by[w].some((g) => g.status !== 'final'))
  const played = all.filter((w) => !remaining.includes(w))
  const current = remaining[0] ?? all[all.length - 1] ?? 1
  return { weeks: { current, remaining, played, all }, weekGames }
}

let toastSeq = 1
let started = false
let stopPolling: (() => void) | null = null

export const useStore = create<AppState>()((set, get) => ({
  status: 'loading',
  loadError: null,
  season: null,
  odds: null,
  gamesById: {},
  teamsById: {},
  weekGames: {},
  weeks: { current: 1, remaining: [], played: [], all: [] },
  scenario: emptyScenario(),
  records: {},
  sim: null,
  simBusy: false,
  simProgress: 0,
  simError: null,
  standings: null,
  clinch: {},
  week: 1,
  myTeam: readLS(LS_TEAM),
  iterations: initialIterations(),
  panel: 'picture',
  mobileTab: 'games',
  scheme: initialScheme(),
  liveCheckedAt: null,
  scenarioName: null,
  toasts: [],

  async init() {
    if (started) return
    started = true
    set({ status: 'loading', loadError: null })
    try {
      const [season, odds] = await Promise.all([loadSeason(), loadOdds()])
      applySeason(season, true)
      set({ odds })
      let fromUrl: ReturnType<typeof scenarioFromUrl> = null
      try { fromUrl = scenarioFromUrl(season) } catch { fromUrl = null }
      if (fromUrl) {
        set({ scenario: fromUrl.scenario, scenarioName: 'Shared link' })
        if (fromUrl.warnings.length)
          get().toast({ kind: 'warn', text: 'Some shared picks changed', details: fromUrl.warnings, duration: 12000 })
        else get().toast({ kind: 'success', text: 'Shared scenario loaded' })
      }
      set({ status: 'ready' })
      stopPolling?.()
      stopPolling = startLivePolling(
        () => get().season!,
        (s) => { applySeason(s, false); set({ liveCheckedAt: lastLiveRefreshAt() ?? new Date().toISOString() }) },
      )
    } catch (e) {
      started = false
      set({ status: 'error', loadError: e instanceof Error ? e.message : String(e) })
    }
  },

  setPick(gameId, pick) {
    const picks = { ...get().scenario.picks }
    if (pick) picks[gameId] = pick
    else delete picks[gameId]
    setScenario({ ...get().scenario, picks })
  },

  pickFavorites(week) {
    const s = get()
    const picks = { ...s.scenario.picks }
    let n = 0
    for (const id of s.weekGames[week] ?? []) {
      const g = s.gamesById[id]
      if (!g || g.status === 'final') continue
      const cur = picks[id]
      if (cur && cur.kind !== 'prob') continue
      const p = homeProbOf(s, g)
      picks[id] = { kind: 'winner', team: p >= 0.5 ? g.home : g.away }
      n++
    }
    if (n) setScenario({ ...s.scenario, picks })
  },

  clearWeek(week) {
    const s = get()
    const ids = s.weekGames[week] ?? []
    if (!ids.some((id) => s.scenario.picks[id])) return
    const picks = { ...s.scenario.picks }
    for (const id of ids) delete picks[id]
    setScenario({ ...s.scenario, picks })
  },

  setStrength(team, elo) {
    const strength = { ...get().scenario.strength }
    const v = Math.round(elo * 10) / 10
    if (!v) delete strength[team]
    else strength[team] = v
    setScenario({ ...get().scenario, strength })
  },

  clearStrength(team) {
    const s = get().scenario
    if (team == null) { if (Object.keys(s.strength).length) setScenario({ ...s, strength: {} }); return }
    if (!(team in s.strength)) return
    const strength = { ...s.strength }
    delete strength[team]
    setScenario({ ...s, strength })
  },

  setBracketPick(slot, team) {
    let bracketPicks = { ...get().scenario.bracketPicks }
    if (team) bracketPicks[slot] = team
    else delete bracketPicks[slot]
    // drop later-round picks that depended on a pick just removed (they vanish from the bracket)
    const seeds = bracketSeeds(get().sim)
    if (seeds) bracketPicks = validBracketPicks(seeds, bracketPicks)
    setScenario({ ...get().scenario, bracketPicks })
  },

  clearBracket() {
    if (Object.keys(get().scenario.bracketPicks).length) setScenario({ ...get().scenario, bracketPicks: {} })
  },

  replaceScenario(s, name = null) {
    set({ scenario: s, scenarioName: name })
    clearUrlScenario()
  },

  reset() {
    const prev = get().scenario
    const prevName = get().scenarioName
    const empty = !Object.keys(prev.picks).length && !Object.keys(prev.strength).length && !Object.keys(prev.bracketPicks).length
    if (empty) return
    set({ scenario: emptyScenario(), scenarioName: null })
    clearUrlScenario()
    get().toast({ text: 'Scenario reset', action: { label: 'Undo', run: () => set({ scenario: prev, scenarioName: prevName }) }, duration: 6000 })
  },

  setWeek: (week) => set({ week }),
  setMyTeam(t) {
    writeLS(LS_TEAM, t)
    set({ myTeam: t })
  },
  setIterations(n) {
    writeLS(LS_ITER, String(n))
    set({ iterations: n })
  },
  setPanel: (panel) => set({ panel }),
  setMobileTab: (mobileTab) => set(mobileTab === 'games' ? { mobileTab } : { mobileTab, panel: mobileTab }),
  setScenarioName: (scenarioName) => set({ scenarioName }),

  toast(t) {
    const id = toastSeq++
    set({ toasts: [...get().toasts.slice(-3), { ...t, id }] })
    const d = t.duration ?? 2600
    if (d > 0) setTimeout(() => get().dismissToast(id), d)
    return id
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((x) => x.id !== id) }),
}))

function setScenario(s: Scenario) {
  useStore.setState({ scenario: s })
  // the address bar link no longer matches what is on screen
  clearUrlScenario()
}

function applySeason(season: SeasonData, initial: boolean) {
  const gamesById: Record<string, Game> = {}
  for (const g of season.games) gamesById[g.id] = g
  const teamsById: Record<TeamId, Team> = {}
  for (const t of season.teams) teamsById[t.id] = t
  const { weeks, weekGames } = computeWeeks(season.games)
  const st = useStore.getState()
  const keepWeek = !initial && weeks.all.includes(st.week)
  useStore.setState({ season, gamesById, teamsById, weeks, weekGames, week: keepWeek ? st.week : weeks.current })
}

/** Base probability that the home team wins (sim > market > Elo > 50%). Ignores user picks. */
export function homeProbOf(s: Pick2<AppState, 'sim' | 'odds' | 'scenario'>, g: Game): number {
  const gp = s.sim?.gameProbs[g.id]
  if (gp) return gp.homeProb
  const pick = s.scenario.picks[g.id]
  if (pick?.kind === 'prob') return pick.homeProb
  if (g.status === 'live' && g.live?.homeWinProb != null) return g.live.homeWinProb
  const m = s.odds?.games[g.id]
  if (m) return m.homeProb
  if (s.sim?.ratings) return eloGameProb(g, s.sim.ratings)
  return 0.5
}
type Pick2<T, K extends keyof T> = { [P in K]: T[P] }

// ---------------- derived state + simulation scheduling ----------------

function recomputeRecords() {
  const { season, scenario } = useStore.getState()
  if (!season) return
  try {
    useStore.setState({ records: computeRecords(decidedResults(season, scenario)) })
  } catch {
    /* engine work in progress: keep previous */
  }
}

let debounce: ReturnType<typeof setTimeout> | undefined
let runToken = 0
let simErrorShown = false

function scheduleSim(delay = 250) {
  clearTimeout(debounce)
  debounce = setTimeout(runSim, delay)
}

async function runSim() {
  const { season, odds, scenario, iterations } = useStore.getState()
  if (!season) return
  const token = ++runToken
  const fresh = () => token === runToken
  cancelSimulation()
  useStore.setState({ simBusy: true, simProgress: 0 })

  let worker: ReturnType<typeof getSimWorker>
  try {
    worker = getSimWorker()
  } catch (e) {
    fallbackStandings(season, scenario)
    failSim(e)
    return
  }

  // standings only depend on decided games: run alongside the sim on the aux worker
  worker.currentStandings(season, scenario).then(
    (st) => { if (fresh()) useStore.setState({ standings: st }) },
    () => { if (fresh()) fallbackStandings(season, scenario) },
  )

  let lastProgress = 0
  try {
    const sim = await worker.simulate({ season, odds, scenario, iterations }, (f) => {
      if (!fresh()) return
      const now = performance.now()
      if (f < 1 && now - lastProgress < 60) return
      lastProgress = now
      useStore.setState({ simProgress: f })
    })
    if (!fresh()) return
    simErrorShown = false
    useStore.setState({ sim, simBusy: false, simProgress: 1, simError: null })
    if (pruneBracketPicks(sim)) return // scenario changed: a new run is scheduled
    worker.clinch(season, odds, scenario, sim).then(
      (rows) => {
        if (!fresh()) return
        const clinch: Record<TeamId, ClinchResult> = {}
        for (const r of rows) clinch[r.team] = r
        useStore.setState({ clinch })
      },
      () => { /* keep previous tags */ },
    )
  } catch (e) {
    if (isSimCancelled(e) || !fresh()) return
    failSim(e)
  }
}

/** Seeds the bracket panel is built from: exact seeds when decided, else the projected ones. */
export function bracketSeeds(sim: SimOutput | null): BracketSeeds | null {
  if (!sim) return null
  if (sim.exact) return seedsOf(sim.exact)
  const conf = (c: 'AFC' | 'NFC') => [...sim.projected[c]].sort((a, b) => a.seed - b.seed).map((p) => p.team)
  return { AFC: conf('AFC'), NFC: conf('NFC') }
}

/**
 * Bracket picks are made on the bracket drawn from the projected seeds. When the seeds change
 * (new game picks), picks whose matchup no longer exists would stay invisible but still steer
 * the simulation; remove them. Returns true if the scenario changed.
 */
function pruneBracketPicks(sim: SimOutput): boolean {
  const { scenario } = useStore.getState()
  const picks = scenario.bracketPicks
  const n = Object.keys(picks).length
  if (!n) return false
  const seeds = bracketSeeds(sim)
  if (!seeds) return false
  const valid = validBracketPicks(seeds, picks)
  const removed = n - Object.keys(valid).length
  if (removed <= 0) return false
  setScenario({ ...scenario, bracketPicks: valid })
  useStore.getState().toast({ kind: 'info', text: `Seeds changed: ${removed} bracket pick${removed === 1 ? '' : 's'} cleared` })
  return true
}

function failSim(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e)
  useStore.setState({ simBusy: false, simError: msg })
  if (!simErrorShown) {
    simErrorShown = true
    useStore.getState().toast({ kind: 'error', text: 'Simulation failed', details: [msg], duration: 0 })
  }
}

function fallbackStandings(season: SeasonData, scenario: Scenario) {
  try {
    useStore.setState({ standings: seedLeague(decidedResults(season, scenario)) })
  } catch {
    /* ignore */
  }
}

useStore.subscribe((s, prev) => {
  const dataChanged = s.season !== prev.season || s.scenario !== prev.scenario
  if (dataChanged) recomputeRecords()
  if (dataChanged || s.odds !== prev.odds || s.iterations !== prev.iterations) {
    if (s.season) scheduleSim(prev.season ? 250 : 0)
  }
})

if (typeof matchMedia !== 'undefined') {
  const mq = matchMedia('(prefers-color-scheme: light)')
  mq.addEventListener?.('change', (e) => useStore.setState({ scheme: e.matches ? 'light' : 'dark' }))
}

// ---------------- selectors ----------------

export const selectTeam = (id: TeamId | undefined) => (s: AppState) => (id ? s.teamsById[id] : undefined)
export const selectRecordStr = (id: TeamId | undefined) => (s: AppState) => {
  const r = id ? s.records[id] : undefined
  return r ? (r.t ? `${r.w}-${r.l}-${r.t}` : `${r.w}-${r.l}`) : ''
}

/** True if the scenario has any user input. */
export const hasEdits = (s: Scenario) =>
  Object.keys(s.picks).length > 0 || Object.keys(s.strength).length > 0 || Object.keys(s.bracketPicks).length > 0
