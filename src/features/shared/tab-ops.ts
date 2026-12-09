/**
 * Things done to many tabs at once, shared by the features that offer them (popup, settings), the compass gestures
 * and the assistants' recipes. Everything here that closes tabs saves them to a session first, unless the tab that
 * stays open shows the very same page (duplicates), so nothing is lost for good.
 */
import { hostMatches } from '../../lib/closing'
import { type DuplicateOptions, duplicatesOf, findDuplicates } from '../../lib/duplicates'
import { isRestorable } from '../../lib/sessions'
import { type StaleOptions, findStale } from '../../lib/stale'
import { archiveAndClose } from '../sessions/store'

const asDup = (t: chrome.tabs.Tab) => ({ id: t.id!, windowId: t.windowId, url: t.url, pinned: t.pinned, audible: t.audible, active: t.active, lastAccessed: t.lastAccessed })

/** Closes the extra tabs of every page that is open more than once. `windowId` limits it to one window when windows are not compared. */
export async function closeDuplicateTabs(options: DuplicateOptions, windowId?: number) {
  const tabs = await chrome.tabs.query(!options.allWindows && windowId !== undefined ? { windowId } : {})
  const ids = findDuplicates(tabs.filter(t => t.id !== undefined).map(asDup), options).flatMap(s => s.extras.map(t => t.id))
  if (ids.length) await chrome.tabs.remove(ids)
  return { closed: ids.length }
}

/** Closes the other tabs that show the same page as this one */
export async function closeDuplicatesOfTab(tab: chrome.tabs.Tab, options: DuplicateOptions) {
  const tabs = await chrome.tabs.query({})
  const ids = duplicatesOf(asDup(tab), tabs.filter(t => t.id !== undefined).map(asDup), options).map(t => t.id)
  if (ids.length) await chrome.tabs.remove(ids)
  return { closed: ids.length }
}

/** Tabs that were not used for `days`, as the popup and the sweeper both see them */
export async function staleTabs(options: StaleOptions) {
  return findStale(await chrome.tabs.query({}), Date.now(), options)
}

/** Puts the unused tabs away: saved to a session, then closed */
export async function sweepStaleTabs(options: StaleOptions) {
  const { session, closed } = await archiveAndClose(await staleTabs(options), { label: 'Unused tabs', source: 'stale' })
  return { closed, session: session?.name }
}

/** Saves, then closes, every tab of a site (the site and its subdomains). Pinned tabs and pages that cannot be reopened stay. */
export async function closeSiteTabs(host: string, source: 'assistant' | 'manual' = 'manual') {
  const wanted = host.trim().toLowerCase().replace(/^\*?\./, '')
  if (!wanted) throw new Error('No site given')
  const tabs = (await chrome.tabs.query({})).filter(t => {
    if (t.pinned || !isRestorable(t.url)) return false
    try {
      return hostMatches(new URL(t.url!).hostname, wanted)
    } catch {
      return false
    }
  })
  const { session, closed } = await archiveAndClose(tabs, { label: wanted, source })
  return { closed, session: session?.name }
}
