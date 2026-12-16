/**
 * Preventing duplicates: a page that arrives in a tab while another tab already shows it sends you to that tab.
 *
 * It listens to committed navigations (`webNavigation.onCommitted`, so a link that redirects is judged by where it
 * lands), filtered to the pages it acts on: the sites with a "same page" rule and the user's list, or every web
 * page when the user chose that. The filter comes from the settings, so the listener is added here rather than in
 * `listen`; `listen` has a wider one that lives only until the settings are known (`onWake`), which catches the
 * navigation that woke the worker.
 *
 * Left alone: reloads, back and forward, restored sessions and "Duplicate tab" (all reloads to Chromium), pinned
 * tabs, tabs an assistant opened or is driving, private windows matched against normal ones.
 */
import type { FeatureSettings } from '../../core/settings'
import { reportError } from '../../core/runtime'
import { FRESH_TAB_MS, asDup, duplicateKey, ignoredNavigation, inPreventScope, openCopyOf, preventFilter } from '../../lib/duplicates'
import { ownedTabs } from '../bridge/own-tabs'
import { assistantBusy } from '../shared/assistant-activity'
import { duplicatePreventionHeld } from '../shared/duplicate-hold'
import { notifyActive } from '../shared/notify'

type Settings = () => FeatureSettings['duplicates']
type Commit = chrome.webNavigation.WebNavigationTransitionCallbackDetails

const FRESH_KEY = 'duplicates:fresh'
const FRESH_LIMIT = 100
/** The new tab page a tab sent back may land on: nothing worth keeping */
const BLANK = /^(chrome|edge|brave|vivaldi):\/\/(newtab|new-tab-page)\/?$|^about:(blank|newtab)$|^chrome-search:\/\/local-ntp/

let commitListener: ((d: Commit) => void) | undefined
let createdListener: ((tab: chrome.tabs.Tab) => void) | undefined
/**
 * One navigation at a time. Two new tabs arriving at the same page together must not each find the other and both
 * close: in turn, the first is switched away from, and the second then finds no other copy and stays.
 */
let queue: Promise<unknown> = Promise.resolve()
function serial(work: () => Promise<unknown>) {
  const run = queue.then(work)
  queue = run.catch(() => {})
  return run
}

/** A tab was just created: it has nothing to go back to (only kept while "leave tabs that showed something alone" is chosen) */
export async function markFresh(tab: chrome.tabs.Tab) {
  if (tab.id === undefined) return
  const fresh = ((await chrome.storage.session.get(FRESH_KEY))[FRESH_KEY] ?? {}) as Record<string, number>
  const now = Date.now()
  const kept = Object.entries(fresh).filter(([, at]) => now - at < FRESH_TAB_MS).slice(-FRESH_LIMIT)
  await chrome.storage.session.set({ [FRESH_KEY]: Object.fromEntries([...kept, [String(tab.id), now]]) })
}

/** Whether the tab was created moments ago; asking forgets it, so its next page counts as a page of a used tab */
async function takeFresh(tabId: number) {
  const fresh = ((await chrome.storage.session.get(FRESH_KEY))[FRESH_KEY] ?? {}) as Record<string, number>
  const at = fresh[String(tabId)]
  if (at === undefined) return false
  delete fresh[String(tabId)]
  await chrome.storage.session.set({ [FRESH_KEY]: fresh })
  return Date.now() - at < FRESH_TAB_MS
}

/** Back to where the tab was; a tab with nothing to go back to (or only the new tab page) is closed */
async function sendBack(tabId: number) {
  try {
    await chrome.tabs.goBack(tabId)
  } catch {
    await chrome.tabs.remove(tabId)
    return
  }
  for (let i = 0; i < 10; i++) {
    await new Promise(resolve => setTimeout(resolve, 150))
    const tab = await chrome.tabs.get(tabId).catch(() => undefined)
    if (!tab) return
    const url = tab.pendingUrl ?? tab.url ?? ''
    if (BLANK.test(url)) {
      await chrome.tabs.remove(tabId)
      return
    }
    if (tab.status === 'complete') return
  }
}

/** A page arrived in a tab: if another tab already shows it, go there instead */
export function handleCommit(d: Commit, settings: Settings) {
  if (d.frameId !== 0 || d.tabId < 0) return
  if ((d as { documentLifecycle?: string }).documentLifecycle === 'prerender') return
  if (ignoredNavigation(d.transitionType, d.transitionQualifiers ?? [])) return
  if (!inPreventScope(d.url, settings()) || assistantBusy()) return
  return serial(() => switchToCopy(d, settings()))
}

async function switchToCopy(d: Commit, s: ReturnType<Settings>) {
  const fresh = s.sameTab === 'leave' ? await takeFresh(d.tabId) : false
  if (await duplicatePreventionHeld()) return
  // Normal windows only: a sign-in or payment popup is neither switched away from nor switched to
  const tabs = (await chrome.tabs.query({ windowType: 'normal' })).filter(t => t.id !== undefined)
  const tab = tabs.find(t => t.id === d.tabId)
  if (!tab || tab.pinned) return
  if ((await ownedTabs())[String(d.tabId)]) return
  const copy = openCopyOf({ ...asDup(tab), url: d.url }, tabs.map(asDup), s)
  if (!copy) return
  if (s.sameTab === 'leave' && !fresh) return
  // Both still there, and still showing that page (either may have moved on while we looked)
  const [now, other] = await Promise.all([chrome.tabs.get(d.tabId).catch(() => undefined), chrome.tabs.get(copy.id).catch(() => undefined)])
  const key = duplicateKey(d.url, s.ignoreHash, s)
  if (!now || !other || duplicateKey(other.url || other.pendingUrl, s.ignoreHash, s) !== key) return
  if (now.url && duplicateKey(now.url, s.ignoreHash, s) !== key) return

  await chrome.tabs.update(copy.id, { active: true })
  await chrome.windows.update(copy.windowId, { focused: true }).catch(() => {})
  if (s.sameTab === 'back') await sendBack(d.tabId)
  else await chrome.tabs.remove(d.tabId)
  notifyActive(copy.windowId, 'Already open: switched to it').catch(() => {})
}

/** Listen to exactly what the settings ask for (nothing when prevention is off) */
export function register(settings: Settings) {
  unregister()
  const s = settings()
  const filter = preventFilter(s)
  if (!filter) return
  commitListener = d => void handleCommit(d, settings)?.catch(reportError)
  chrome.webNavigation.onCommitted.addListener(commitListener, filter)
  if (s.sameTab === 'leave') {
    createdListener = tab => void markFresh(tab).catch(reportError)
    chrome.tabs.onCreated.addListener(createdListener)
  }
}

export function unregister() {
  if (commitListener) chrome.webNavigation.onCommitted.removeListener(commitListener)
  if (createdListener) chrome.tabs.onCreated.removeListener(createdListener)
  commitListener = createdListener = undefined
}

export const forgetFresh = () => chrome.storage.session.remove(FRESH_KEY)
