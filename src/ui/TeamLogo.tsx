import { memo, useState } from 'react'
import type { TeamId } from '../engine/types'
import { useStore } from '../state/store'
import { teamColor } from './format'

const ESPN_IMG = 'https://a.espncdn.com/i/'

/**
 * ESPN serves 500px logos (up to ~280 KB each). Its image combiner returns a resized copy
 * (~4 KB) with the same CORS headers, so use that at 2x the displayed size.
 */
export function logoUrl(src: string, size: number): string {
  if (!src.startsWith(ESPN_IMG)) return src
  const px = size <= 40 ? 80 : 160
  return `https://a.espncdn.com/combiner/i?img=/i/${src.slice(ESPN_IMG.length)}&h=${px}&w=${px}`
}

/** ESPN team logo with a coloured-initials fallback. Fixed size: no layout shift. */
export const TeamLogo = memo(function TeamLogo({ team, size = 24, className = '' }: { team: TeamId | undefined; size?: number; className?: string }) {
  const t = useStore((s) => (team ? s.teamsById[team] : undefined))
  const scheme = useStore((s) => s.scheme)
  const [failed, setFailed] = useState(false)
  const box = { width: size, height: size }
  if (!team) return <span className={`inline-block shrink-0 rounded-full bg-surface-2 ${className}`} style={box} aria-hidden="true" />
  const src = t ? (scheme === 'dark' ? t.logoDark || t.logo : t.logo || t.logoDark) : ''
  if (!src || failed) {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white ${className}`}
        style={{ ...box, background: teamColor(t, scheme), fontSize: Math.max(8, size * 0.34) }}
        aria-hidden="true"
      >
        {team}
      </span>
    )
  }
  return (
    <img
      src={logoUrl(src, size)}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setFailed(true)}
      className={`shrink-0 object-contain ${className}`}
      style={box}
    />
  )
})

/** Team accent colour for the current colour scheme. */
export function useTeamColor(team: TeamId | undefined): string {
  const t = useStore((s) => (team ? s.teamsById[team] : undefined))
  const scheme = useStore((s) => s.scheme)
  return teamColor(t, scheme)
}
