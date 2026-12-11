import { useEffect } from 'react'
import { useStore } from './state/store'
import { Header } from './ui/Header'
import { GamesPane } from './ui/games/GamesPane'
import { MobileTabBar, Sidebar } from './ui/Sidebar'
import { Toasts } from './ui/Toasts'
import { IconReset } from './ui/icons'

export default function App() {
  const status = useStore((s) => s.status)
  const mobileTab = useStore((s) => s.mobileTab)
  useEffect(() => { void useStore.getState().init() }, [])

  return (
    <div className="min-h-dvh bg-bg text-fg">
      <Header />
      {status === 'error' ? (
        <LoadError />
      ) : (
        <main className="mx-auto max-w-[1440px] px-3 pb-24 sm:px-5 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(380px,440px)] lg:gap-8 lg:pb-10">
          <section aria-label="Games" className={mobileTab === 'games' ? 'min-w-0' : 'hidden min-w-0 lg:block'}>
            <GamesPane />
          </section>
          <aside aria-label="Results" className={mobileTab === 'games' ? 'hidden min-w-0 lg:block' : 'min-w-0'}>
            <Sidebar />
          </aside>
        </main>
      )}
      <MobileTabBar />
      <Toasts />
    </div>
  )
}

function LoadError() {
  const err = useStore((s) => s.loadError)
  return (
    <div className="mx-auto mt-24 max-w-sm rounded-2xl border border-line bg-surface p-6 text-center">
      <div className="text-base font-bold">Couldn't load season data</div>
      <div className="mt-1 text-xs text-muted">{err}</div>
      <button type="button" onClick={() => void useStore.getState().init()}
        className="mt-4 inline-flex h-9 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-white">
        <IconReset size={15} /> Retry
      </button>
    </div>
  )
}
