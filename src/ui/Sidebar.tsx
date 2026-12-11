// Right column (desktop) / panel view (phones), with tabs for each panel.
import type { ReactNode } from 'react'
import { useStore, type MobileTab, type PanelId } from '../state/store'
import { PicturePanel } from './panels/Picture'
import { OddsPanel } from './panels/OddsTable'
import { BracketPanel } from './panels/Bracket'
import { StandingsPanel } from './panels/Standings'
import { DraftPanel } from './panels/Draft'
import { MyTeamPanel } from './panels/MyTeam'
import { IconBracket, IconCalendar, IconHeart, IconList, IconPercent, IconTable, IconTrophy } from './icons'

export const PANELS: { id: PanelId; label: string; short: string; icon: ReactNode }[] = [
  { id: 'picture', label: 'Picture', short: 'Picture', icon: <IconTrophy size={18} /> },
  { id: 'odds', label: 'Odds', short: 'Odds', icon: <IconPercent size={18} /> },
  { id: 'bracket', label: 'Bracket', short: 'Bracket', icon: <IconBracket size={18} /> },
  { id: 'standings', label: 'Standings', short: 'Table', icon: <IconTable size={18} /> },
  { id: 'draft', label: 'Draft', short: 'Draft', icon: <IconList size={18} /> },
  { id: 'myteam', label: 'My Team', short: 'Team', icon: <IconHeart size={18} /> },
]

export function Sidebar() {
  const panel = useStore((s) => s.panel)
  const setPanel = useStore((s) => s.setPanel)
  return (
    <div className="lg:sticky lg:top-14 lg:flex lg:max-h-[calc(100dvh-3.5rem)] lg:flex-col">
      <div role="tablist" aria-label="Panels" className="hidden shrink-0 gap-0.5 overflow-x-auto pb-3 pt-3 scrollbar-none lg:flex">
        {PANELS.map((p) => (
          <button
            key={p.id}
            type="button"
            role="tab"
            aria-selected={panel === p.id}
            onClick={() => setPanel(p.id)}
            className={`h-8 shrink-0 rounded-lg px-2.5 text-xs font-semibold transition-colors ${
              panel === p.id ? 'bg-accent/15 text-accent' : 'text-muted hover:bg-surface-2 hover:text-fg'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="min-h-0 flex-1 pb-6 pt-3 lg:overflow-y-auto lg:pt-0 lg:pr-1 scrollbar-thin">
        <PanelBody id={panel} />
      </div>
    </div>
  )
}

function PanelBody({ id }: { id: PanelId }) {
  switch (id) {
    case 'picture': return <PicturePanel />
    case 'odds': return <OddsPanel />
    case 'bracket': return <BracketPanel />
    case 'standings': return <StandingsPanel />
    case 'draft': return <DraftPanel />
    case 'myteam': return <MyTeamPanel />
  }
}

/** Bottom tab bar on phones/tablets. */
export function MobileTabBar() {
  const tab = useStore((s) => s.mobileTab)
  const setTab = useStore((s) => s.setMobileTab)
  const items: { id: MobileTab; short: string; icon: ReactNode }[] = [
    { id: 'games', short: 'Games', icon: <IconCalendar size={18} /> },
    ...PANELS.map((p) => ({ id: p.id as MobileTab, short: p.short, icon: p.icon })),
  ]
  return (
    <nav aria-label="Sections" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
      <div role="tablist" className="mx-auto flex max-w-xl">
        {items.map((it) => {
          const on = tab === it.id
          return (
            <button
              key={it.id}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => { setTab(it.id); window.scrollTo({ top: 0 }) }}
              className={`flex h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${on ? 'text-accent' : 'text-faint'}`}
            >
              {it.icon}
              {it.short}
            </button>
          )
        })}
      </div>
    </nav>
  )
}
