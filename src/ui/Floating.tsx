// Portal-positioned floating layer used by InfoTip, popovers and menus.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

export type Align = 'center' | 'start' | 'end'

/** Open order of floating layers: a click inside a layer opened later (e.g. an (i) tip inside a
 * popover) is not an outside click for the earlier one. */
let openSeq = 0

interface FloatingProps {
  anchor: RefObject<HTMLElement | null>
  open: boolean
  onClose: () => void
  align?: Align
  className?: string
  children: ReactNode
  role?: string
  id?: string
  /** close when clicking outside (default true) */
  dismissOnOutside?: boolean
  onPointerEnter?: () => void
  onPointerLeave?: () => void
}

export function Floating({ anchor, open, onClose, align = 'center', className = '', children, role, id, dismissOnOutside = true, onPointerEnter, onPointerLeave }: FloatingProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const seq = useRef(0)

  useLayoutEffect(() => {
    if (!open) { setPos(null); return }
    const update = () => {
      const a = anchor.current?.getBoundingClientRect()
      const el = ref.current
      if (!a || !el) return
      const w = el.offsetWidth, h = el.offsetHeight
      const vw = window.innerWidth, vh = window.innerHeight
      let top = a.bottom + 6
      if (top + h > vh - 8 && a.top - h - 6 > 8) top = a.top - h - 6
      let left = align === 'center' ? a.left + a.width / 2 - w / 2 : align === 'end' ? a.right - w : a.left
      left = Math.max(8, Math.min(left, vw - w - 8))
      setPos({ top: Math.max(8, top), left })
    }
    update()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
    if (ro && ref.current) ro.observe(ref.current)
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      ro?.disconnect()
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [open, align, anchor])

  useEffect(() => {
    if (!open) return
    seq.current = ++openSeq
    ref.current?.setAttribute('data-floating', String(seq.current))
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { closeRef.current(); anchor.current?.focus?.() } }
    const onDown = (e: PointerEvent) => {
      if (!dismissOnOutside) return
      const t = e.target as Node
      if (ref.current?.contains(t) || anchor.current?.contains(t)) return
      const layer = (t instanceof Element ? t : t.parentElement)?.closest<HTMLElement>('[data-floating]')
      if (layer && Number(layer.dataset.floating) > seq.current) return
      closeRef.current()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown, true)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onDown, true)
    }
  }, [open, dismissOnOutside, anchor])

  if (!open) return null
  return createPortal(
    <div
      ref={ref}
      id={id}
      role={role}
      data-floating=""
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      style={{ position: 'fixed', top: pos?.top ?? -9999, left: pos?.left ?? -9999, visibility: pos ? 'visible' : 'hidden' }}
      className={`z-50 animate-pop ${className}`}
    >
      {children}
    </div>,
    document.body,
  )
}
