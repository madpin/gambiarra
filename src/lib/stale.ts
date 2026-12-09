/**
 * Which tabs have gone unused for long enough to be put away. Pure (no browser APIs), unit tested.
 *
 * A tab is never stale when it is the one you are looking at, pinned, playing sound, in a tab group you made
 * (when asked to leave those alone), of a kind that cannot be reopened (browser pages, files), or when the
 * browser does not know when it was last used.
 */
import { isRestorable } from './sessions'

export const MIN_STALE_DAYS = 1
export const MAX_STALE_DAYS = 365
export const DEFAULT_STALE_DAYS = 14
const DAY = 24 * 60 * 60 * 1000
const NO_GROUP = -1 // chrome.tabGroups.TAB_GROUP_ID_NONE

export function clampStaleDays(value: unknown) {
  const n = Math.round(Number(value))
  return Number.isFinite(n) ? Math.min(MAX_STALE_DAYS, Math.max(MIN_STALE_DAYS, n)) : DEFAULT_STALE_DAYS
}

export type StaleTab = { id?: number; url?: string; pinned?: boolean; audible?: boolean; active?: boolean; groupId?: number; lastAccessed?: number }
export type StaleOptions = { days: number; skipGrouped: boolean }

export function findStale<T extends StaleTab>(tabs: readonly T[], now: number, { days, skipGrouped }: StaleOptions): T[] {
  const limit = now - clampStaleDays(days) * DAY
  return tabs.filter(
    t =>
      t.lastAccessed !== undefined &&
      t.lastAccessed <= limit &&
      !t.active &&
      !t.pinned &&
      !t.audible &&
      isRestorable(t.url) &&
      !(skipGrouped && t.groupId !== undefined && t.groupId !== NO_GROUP),
  )
}
