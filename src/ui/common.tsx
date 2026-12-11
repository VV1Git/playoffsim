// Small shared building blocks: segmented control, badges, skeletons, panel header.
import type { ReactNode } from 'react'
import type { ClinchResult } from '../engine/types'
import { InfoTip } from './InfoTip'
import { pct } from './format'

export function Segmented<T extends string>({ value, options, onChange, label, size = 'sm', className = '' }: {
  value: T
  options: { value: T; label: ReactNode; title?: string }[]
  onChange: (v: T) => void
  label: string
  size?: 'xs' | 'sm'
  className?: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className={`inline-flex rounded-lg bg-surface-2 p-0.5 ${className}`}>
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            title={o.title}
            onClick={() => onChange(o.value)}
            className={`rounded-md font-semibold transition-colors ${size === 'xs' ? 'px-2 py-0.5 text-[11px]' : 'px-3 py-1 text-xs'} ${
              on ? 'bg-surface-3 text-fg shadow-sm' : 'text-muted hover:text-fg'
            }`}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

/** Probability badge, coloured by magnitude. */
export function PctBadge({ p, className = '', strong = false }: { p: number | undefined; className?: string; strong?: boolean }) {
  const v = p ?? 0
  const tone =
    p == null ? 'text-faint' : v >= 0.995 ? 'text-good' : v >= 0.75 ? 'text-good' : v >= 0.35 ? 'text-fg' : v >= 0.05 ? 'text-muted' : 'text-faint'
  return (
    <span className={`inline-block min-w-[2.6rem] text-right tabular-nums ${strong ? 'font-bold' : 'font-semibold'} ${tone} ${className}`}>
      {pct(p)}
    </span>
  )
}

/** Thin horizontal meter for a 0..1 value. */
export function Meter({ p, color = 'var(--c-accent)', className = '' }: { p: number; color?: string; className?: string }) {
  return (
    <div className={`h-1 overflow-hidden rounded-full bg-surface-3 ${className}`}>
      <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.max(0, Math.min(1, p)) * 100}%`, background: color }} />
    </div>
  )
}

const TAG_STYLE: Record<string, string> = {
  z: 'bg-gold/20 text-gold',
  y: 'bg-good/15 text-good',
  x: 'bg-accent/15 text-accent',
  e: 'bg-bad/12 text-bad',
}

const TAG_LABEL = { z: 'Clinched #1 seed', y: 'Clinched division', x: 'Clinched playoff spot', e: 'Eliminated' } as const

/** Plain-words status for a clinch tag, e.g. 'Clinched division' or 'Eliminated (every simulation)'. */
export function clinchText(c: ClinchResult | undefined): string | null {
  if (!c?.tag) return null
  return c.exact ? TAG_LABEL[c.tag] : `${TAG_LABEL[c.tag]} in every simulation (not proven)`
}

/**
 * Clinch tag chip. `tip` (default) makes it a tap/hover (i)-style tooltip; pass `tip={false}`
 * when it sits inside another button (the row's own popover then explains it).
 */
export function ClinchChip({ c, tip = true }: { c: ClinchResult | undefined; tip?: boolean }) {
  if (!c?.tag) return <span className="inline-block w-6" aria-hidden="true" />
  const chip = (
    <span className={`inline-flex h-5 min-w-6 items-center justify-center rounded-md px-1 text-[11px] font-bold ${TAG_STYLE[c.tag]}`}>
      {c.exact ? '' : '~'}
      {c.tag}
    </span>
  )
  if (!tip) return <span aria-label={clinchText(c) ?? undefined}>{chip}</span>
  return <InfoTip label={clinchText(c) ?? 'Clinch status'} trigger={chip}>{clinchText(c)}</InfoTip>
}

/** Proven or sim-only certainty: true only for an exact tag that settles the question. */
export function provenIn(c: ClinchResult | undefined, level: 'playoffs' | 'division' | 'bye'): boolean {
  if (!c?.exact || !c.tag || c.tag === 'e') return false
  return level === 'playoffs' ? true : level === 'division' ? c.tag !== 'x' : c.tag === 'z'
}

/**
 * A sim probability for display: 100% only when proven (else '>99%'), and for the playoffs 0%
 * only when proven eliminated (else '<1%'). Every simulation agreeing is not a proof.
 */
export function shownP(p: number | undefined, c: ClinchResult | undefined, level: 'playoffs' | 'division' | 'bye'): number | undefined {
  if (p == null) return p
  if (p >= 1 && !provenIn(c, level)) return 0.999
  if (p <= 0 && level === 'playoffs' && !(c?.exact && c.tag === 'e')) return 0.001
  return p
}

export function ClinchLegend({ tiebreakDot = false }: { tiebreakDot?: boolean }) {
  return (
    <div className="space-y-1">
      <div className="grid grid-cols-[1.5rem_1fr] items-center gap-x-2 gap-y-1">
        <b className="text-gold">z</b><span>Clinched #1 seed</span>
        <b className="text-good">y</b><span>Clinched division</span>
        <b className="text-accent">x</b><span>Clinched playoff spot</span>
        <b className="text-bad">e</b><span>Eliminated</span>
        <b className="text-muted">~</b><span>True in every simulation, not yet proven</span>
        {tiebreakDot && (<><span className="ml-1 size-1.5 rounded-full bg-accent" /><span>Placed by a tiebreaker right now</span></>)}
      </div>
    </div>
  )
}

export function PanelHeader({ title, info, right }: { title: ReactNode; info?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center gap-2">
      <h2 className="text-sm font-bold tracking-tight">{title}</h2>
      {info && <InfoTip label={`About ${typeof title === 'string' ? title : 'this panel'}`}>{info}</InfoTip>}
      <div className="ml-auto flex items-center gap-2">{right}</div>
    </div>
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-line bg-surface ${className}`}>{children}</div>
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-shimmer rounded-lg bg-surface-2 ${className}`} />
}

export function SkeletonRows({ n = 7, className = 'h-9' }: { n?: number; className?: string }) {
  return (
    <div className="space-y-2" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => <Skeleton key={i} className={className} />)}
    </div>
  )
}

export function Empty({ icon, text }: { icon?: ReactNode; text: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-10 text-center text-sm text-muted">
      {icon && <div className="text-faint">{icon}</div>}
      {text}
    </div>
  )
}

export function IconButton({ label, onClick, children, className = '', disabled, active }: {
  label: string
  onClick?: () => void
  children: ReactNode
  className?: string
  disabled?: boolean
  active?: boolean
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-xl px-2.5 text-sm font-medium transition-colors disabled:opacity-40 ${
        active ? 'bg-accent/15 text-accent' : 'text-muted hover:bg-surface-2 hover:text-fg'
      } ${className}`}
    >
      {children}
    </button>
  )
}
