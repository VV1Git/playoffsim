// (i) explanation bubble: opens on hover (mouse), on tap (touch) and on keyboard focus.
import { useId, useRef, useState, type ReactNode, type PointerEvent as RPointerEvent } from 'react'
import { Floating } from './Floating'
import { IconInfo } from './icons'

interface InfoTipProps {
  /** tooltip content: keep it short */
  children: ReactNode
  /** accessible label for the trigger button */
  label?: string
  /** custom trigger content (defaults to an (i) icon) */
  trigger?: ReactNode
  className?: string
  size?: number
}

export function InfoTip({ children, label = 'More info', trigger, className = '', size = 14 }: InfoTipProps) {
  const [mode, setMode] = useState<'closed' | 'hover' | 'pinned'>('closed')
  const btn = useRef<HTMLButtonElement>(null)
  const timer = useRef<number | undefined>(undefined)
  const id = useId()
  const open = mode !== 'closed'

  const enter = (e: RPointerEvent) => {
    if (e.pointerType !== 'mouse') return
    window.clearTimeout(timer.current)
    setMode((m) => (m === 'pinned' ? m : 'hover'))
  }
  const leave = (e: RPointerEvent) => {
    if (e.pointerType !== 'mouse') return
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setMode((m) => (m === 'hover' ? 'closed' : m)), 120)
  }

  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-label={label}
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        onPointerEnter={enter}
        onPointerLeave={leave}
        onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) setMode((m) => (m === 'closed' ? 'hover' : m)) }}
        onBlur={() => setMode((m) => (m === 'hover' ? 'closed' : m))}
        onClick={(e) => { e.stopPropagation(); setMode((m) => (m === 'pinned' ? 'closed' : 'pinned')) }}
        className={`inline-flex shrink-0 items-center justify-center rounded-full text-faint transition-colors hover:text-fg focus-visible:text-fg ${className}`}
      >
        {trigger ?? <IconInfo size={size} />}
      </button>
      <Floating
        anchor={btn}
        open={open}
        onClose={() => setMode('closed')}
        role="tooltip"
        id={id}
        onPointerEnter={() => window.clearTimeout(timer.current)}
        onPointerLeave={() => setMode((m) => (m === 'hover' ? 'closed' : m))}
        className="max-w-[min(17rem,calc(100vw-16px))] rounded-xl border border-line bg-surface-2 px-3 py-2 text-left text-xs leading-relaxed font-normal normal-case tracking-normal text-fg shadow-xl shadow-black/30"
      >
        {children}
      </Floating>
    </>
  )
}

/** Generic click popover attached to a trigger button. */
export function Popover({ trigger, label, children, align = 'end', className = '', buttonClassName = '', open: openProp, onOpenChange }: {
  trigger: ReactNode
  label: string
  children: ReactNode | ((close: () => void) => ReactNode)
  align?: 'start' | 'center' | 'end'
  className?: string
  buttonClassName?: string
  open?: boolean
  onOpenChange?: (o: boolean) => void
}) {
  const [own, setOwn] = useState(false)
  const open = openProp ?? own
  const set = (o: boolean) => { setOwn(o); onOpenChange?.(o) }
  const btn = useRef<HTMLButtonElement>(null)
  const close = () => set(false)
  return (
    <>
      <button ref={btn} type="button" aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => set(!open)} className={buttonClassName}>
        {trigger}
      </button>
      <Floating anchor={btn} open={open} onClose={close} align={align} role="dialog"
        className={`rounded-2xl border border-line bg-surface shadow-2xl shadow-black/40 ${className}`}>
        {typeof children === 'function' ? children(close) : children}
      </Floating>
    </>
  )
}
