// STUB — owned by the data builder (keep signatures).
import type { Scenario, SeasonData } from '../engine/types'
import { emptyScenario } from '../engine/resolve'

export interface SavedScenario { id: string; name: string; savedAt: string; code: string }

/** Compact, URL-safe encoding of a scenario. */
export function encodeScenario(s: Scenario, season: SeasonData): string { return '' }
/** Decode; warnings list e.g. overrides of games whose real result has since changed. */
export function decodeScenario(code: string, season: SeasonData): { scenario: Scenario; warnings: string[] } {
  return { scenario: emptyScenario(), warnings: [] }
}
/** Reads `#s=...` from location.hash, or null. */
export function scenarioFromUrl(season: SeasonData): { scenario: Scenario; warnings: string[] } | null { return null }
/** Full shareable URL for the current page with `#s=...`. */
export function shareUrl(s: Scenario, season: SeasonData): string { return location.href }

export function listSaved(): SavedScenario[] { return [] }
export function saveScenario(name: string, s: Scenario, season: SeasonData): SavedScenario { return { id: '', name, savedAt: '', code: '' } }
export function deleteSaved(id: string): void {}
export function renameSaved(id: string, name: string): void {}
export function loadSaved(id: string, season: SeasonData): { scenario: Scenario; warnings: string[] } | null { return null }

/** Download a PNG of an element. */
export async function exportPng(el: HTMLElement, filename: string): Promise<void> {}
