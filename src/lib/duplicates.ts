/**
 * Finding tabs that show the same page. Pure (no browser APIs), unit tested.
 *
 * Two tabs are duplicates when their addresses are the same after the small differences that never change the
 * page are ignored: tracking parameters, the order of the other parameters, a trailing slash, the case of the
 * host and (when asked) the `#fragment`. Pinned and audible tabs are never offered for closing, and of a set
 * the tab to keep is the one you are looking at, then a pinned one, then the one used most recently.
 */
import { cleanUrl } from './closing'

export type DupTab = {
  id: number
  windowId: number
  url?: string
  pinned?: boolean
  audible?: boolean
  active?: boolean
  lastAccessed?: number
}

export type DuplicateOptions = {
  /** Treat `page#a` and `page#b` as the same page (off: they are different pages, as in many web apps) */
  ignoreHash: boolean
  /** Compare tabs of every window (off: only tabs sharing a window) */
  allWindows: boolean
}

export const defaultDuplicateOptions = (): DuplicateOptions => ({ ignoreHash: false, allWindows: true })

/** The identity of a page, or undefined for addresses that are not compared (browser pages, extension pages, files) */
export function duplicateKey(rawUrl: string | undefined, ignoreHash = false): string | undefined {
  if (!rawUrl) return undefined
  let url: URL
  try {
    url = new URL(cleanUrl(rawUrl))
  } catch {
    return undefined
  }
  if (!/^https?:$/.test(url.protocol)) return undefined
  url.searchParams.sort()
  if (ignoreHash) url.hash = ''
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname
  return `${url.protocol}//${url.host}${path}${url.search}${url.hash}`
}

export type DuplicateSet = { keep: DupTab; extras: DupTab[] }

const rank = (t: DupTab) => [t.active ? 1 : 0, t.pinned ? 1 : 0, t.lastAccessed ?? 0]
function better(a: DupTab, b: DupTab) {
  const [ra, rb] = [rank(a), rank(b)]
  for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] > rb[i]
  return a.id < b.id
}

const closable = (t: DupTab) => !t.pinned && !t.audible

/** Every set of tabs showing the same page, with the tab that stays and the ones that could go */
export function findDuplicates(tabs: readonly DupTab[], options: DuplicateOptions = defaultDuplicateOptions()): DuplicateSet[] {
  const sets = new Map<string, DupTab[]>()
  for (const tab of tabs) {
    const key = duplicateKey(tab.url, options.ignoreHash)
    if (!key) continue
    const scope = options.allWindows ? key : `${tab.windowId}|${key}`
    const list = sets.get(scope)
    if (list) list.push(tab)
    else sets.set(scope, [tab])
  }
  const result: DuplicateSet[] = []
  for (const list of sets.values()) {
    if (list.length < 2) continue
    const keep = list.reduce((a, b) => (better(b, a) ? b : a))
    const extras = list.filter(t => t !== keep && closable(t))
    if (extras.length) result.push({ keep, extras })
  }
  return result
}

/** The other tabs showing the same page as `tab`: what "close the duplicates of this tab" closes */
export function duplicatesOf(tab: DupTab, tabs: readonly DupTab[], options: DuplicateOptions = defaultDuplicateOptions()): DupTab[] {
  const key = duplicateKey(tab.url, options.ignoreHash)
  if (!key) return []
  return tabs.filter(t => t.id !== tab.id && closable(t) && duplicateKey(t.url, options.ignoreHash) === key && (options.allWindows || t.windowId === tab.windowId))
}

export const countExtras = (sets: readonly DuplicateSet[]) => sets.reduce((n, s) => n + s.extras.length, 0)
