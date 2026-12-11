// Toast stack (bottom centre). Warnings can carry a short details list and stay until dismissed.
import { useStore } from '../state/store'
import { IconCheck, IconInfo, IconX } from './icons'

export function Toasts() {
  const toasts = useStore((s) => s.toasts)
  const dismiss = useStore((s) => s.dismissToast)
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 px-3 lg:bottom-6">
      {toasts.map((t) => (
        <div key={t.id} role={t.kind === 'error' ? 'alert' : 'status'}
          className="pointer-events-auto w-full max-w-sm animate-slide-up rounded-2xl border border-line bg-surface-2 px-3 py-2.5 shadow-2xl shadow-black/40">
          <div className="flex items-center gap-2.5">
            <span className={`flex size-5 shrink-0 items-center justify-center rounded-full ${
              t.kind === 'success' ? 'bg-good/20 text-good' : t.kind === 'warn' ? 'bg-warn/20 text-warn' : t.kind === 'error' ? 'bg-bad/20 text-bad' : 'bg-accent/20 text-accent'
            }`}>
              {t.kind === 'success' ? <IconCheck size={12} /> : t.kind === 'error' ? <IconX size={12} /> : <IconInfo size={12} />}
            </span>
            <span className="flex-1 text-sm font-semibold">{t.text}</span>
            {t.action && (
              <button type="button" onClick={() => { t.action!.run(); dismiss(t.id) }} className="rounded-lg px-2 py-1 text-sm font-bold text-accent hover:bg-surface-3">
                {t.action.label}
              </button>
            )}
            <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss" className="flex size-7 items-center justify-center rounded-lg text-faint hover:bg-surface-3 hover:text-fg">
              <IconX size={14} />
            </button>
          </div>
          {t.details && t.details.length > 0 && (
            <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto pl-7 text-xs text-muted scrollbar-thin">
              {t.details.slice(0, 8).map((d, i) => <li key={i} className="break-all select-all">{d}</li>)}
              {t.details.length > 8 && <li className="text-faint">+{t.details.length - 8} more</li>}
            </ul>
          )}
        </div>
      ))}
    </div>
  )
}
