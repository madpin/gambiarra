/**
 * Tab rules: when a page of a site opens, pin it, mute it, or move it to a window of its own.
 *
 * Like auto-close, the sites are user data, so the `webNavigation` filter is built from the rules once the settings
 * are read: while it is on, only navigations to the sites a rule names wake the worker. A listener added after the
 * worker's first turn misses the event that woke it, so on a worker start the open tabs of those sites are looked at
 * once (`sweep`). What keeps that from acting on tabs it should not:
 *
 * - A rule acts once per tab (`seen`, in storage.session). Unpin a tab it pinned and it stays unpinned.
 * - Switching it on, or editing the rules, only marks the tabs open now as seen: rules apply to pages that open from
 *   then on. "Apply to open tabs now" in the settings is how you ask for the rest.
 * - After the browser starts (storage.session is empty), the restored tabs are only marked, never moved or muted.
 */
import { type Feature, type FeatureApi, reportError } from '../../core/runtime'
import { ruleFor } from '../../lib/closing'
import { type TabRule, isActive, navigationFilter, planWindow, tabQueryUrls } from '../../lib/tab-rules'

const SEEN_KEY = 'tabRules:seen'
const WINDOWS_KEY = 'tabRules:windows'
const SIGNATURE_KEY = 'tabRules:rules'
const STARTED_KEY = 'tabRules:started'
const SEEN_LIMIT = 500

type Rules = () => TabRule[]
/**
 * Navigations wait for the first sweep of this worker: after the browser starts, the restored tabs load (and commit)
 * while the sweep is still marking them as handled, and they must not be moved or re-pinned.
 */
let swept!: () => void
const firstSweep = new Promise<void>(resolve => (swept = resolve))
let navigationListener: Parameters<typeof chrome.webNavigation.onCommitted.addListener>[0] | undefined

/** storage.session read-change-write, one at a time (several tabs can load at once) */
let queue: Promise<unknown> = Promise.resolve()
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn)
  queue = run.catch(() => {})
  return run
}

/** Records that `rule` handled `tabId`; false when it already had */
const markSeen = (tabId: number, ruleId: string) =>
  serial(async () => {
    const key = `${tabId}:${ruleId}`
    const seen = ((await chrome.storage.session.get(SEEN_KEY))[SEEN_KEY] ?? []) as string[]
    if (seen.includes(key)) return false
    await chrome.storage.session.set({ [SEEN_KEY]: [...seen, key].slice(-SEEN_LIMIT) })
    return true
  })

const ruleWindows = async () => ((await chrome.storage.session.get(WINDOWS_KEY))[WINDOWS_KEY] ?? {}) as Record<string, number>
const setRuleWindow = (ruleId: string, windowId: number) =>
  serial(async () => chrome.storage.session.set({ [WINDOWS_KEY]: { ...(await ruleWindows()), [ruleId]: windowId } }))

/** The rule's window, if it is still open and can take this tab */
async function liveRuleWindow(ruleId: string, incognito: boolean) {
  const id = (await ruleWindows())[ruleId]
  if (id === undefined) return undefined
  const win = await chrome.windows.get(id).catch(() => undefined)
  return win && win.type === 'normal' && win.incognito === incognito ? id : undefined
}

/** Do what the rule says to the tab. `force`: also when it already did (the "apply now" button). */
async function apply(tabId: number, rule: TabRule, { force = false } = {}) {
  if (!(await markSeen(tabId, rule.id)) && !force) return false
  const tab = await chrome.tabs.get(tabId).catch(() => undefined)
  if (!tab || tab.id === undefined) return false
  // Popups, app windows and the like are left alone: a rule is about the tab strip
  const win = await chrome.windows.get(tab.windowId).catch(() => undefined)
  if (!win || win.type !== 'normal') return false

  let changed = false
  if (rule.ownWindow) {
    const target = await liveRuleWindow(rule.id, tab.incognito)
    const siblings = await chrome.tabs.query({ windowId: tab.windowId })
    const plan = planWindow(rule, tab.windowId, target, siblings.length)
    if (plan === 'existing' && target !== undefined) {
      await chrome.tabs.move(tab.id, { windowId: target, index: -1 })
      await chrome.tabs.update(tab.id, { active: true })
      await chrome.windows.update(target, { focused: true })
      changed = true
    } else if (plan === 'new') {
      const created = await chrome.windows.create({ tabId: tab.id, focused: true })
      if (created?.id !== undefined) await setRuleWindow(rule.id, created.id)
      changed = true
    } else if (plan === 'adopt') {
      await setRuleWindow(rule.id, tab.windowId)
    }
  }
  // After a move: a tab moved to another window does not keep its pin everywhere
  const current = changed ? await chrome.tabs.get(tab.id).catch(() => tab) : tab
  const update: chrome.tabs.UpdateProperties = {}
  if (rule.pin && !current.pinned) update.pinned = true
  if (rule.mute && !current.mutedInfo?.muted) update.muted = true
  if (Object.keys(update).length) {
    await chrome.tabs.update(tab.id, update)
    changed = true
  }
  return changed
}

function register(api: FeatureApi<'tabRules'>) {
  unregister()
  const rules: Rules = () => api.settings().rules.filter(isActive)
  const filter = navigationFilter(rules())
  if (!filter) return
  navigationListener = details => {
    if (details.frameId !== 0) return
    const rule = ruleFor(rules(), details.url)
    if (rule) firstSweep.then(() => apply(details.tabId, rule)).catch(reportError)
  }
  chrome.webNavigation.onCommitted.addListener(navigationListener, filter)
}

function unregister() {
  if (navigationListener) chrome.webNavigation.onCommitted.removeListener(navigationListener)
  navigationListener = undefined
}

/** What the rules act on: any change to it means "the user just edited the rules" */
const signature = (rules: TabRule[]) => JSON.stringify(rules.filter(isActive).map(r => [r.id, r.hosts, r.pathRegex, r.pin, r.mute, r.ownWindow]))

async function openTabsFor(rules: TabRule[]) {
  const urls = tabQueryUrls(rules)
  return urls.length ? chrome.tabs.query({ url: urls }) : []
}

/**
 * Look at the open tabs of the rules' sites once. On a worker restart in the same browser session, with the same
 * rules, the ones not handled yet are handled (that catches the navigation that woke the worker). Otherwise they are
 * only marked as handled.
 */
async function sweep(api: FeatureApi<'tabRules'>, { act }: { act: boolean }) {
  try {
    await sweepTabs(api, act)
  } finally {
    swept()
  }
}

async function sweepTabs(api: FeatureApi<'tabRules'>, act: boolean) {
  const rules = api.settings().rules.filter(isActive)
  const current = signature(rules)
  const stored = await chrome.storage.session.get([SIGNATURE_KEY, STARTED_KEY])
  await chrome.storage.session.set({ [SIGNATURE_KEY]: current, [STARTED_KEY]: true })
  const handle = act && stored[STARTED_KEY] === true && stored[SIGNATURE_KEY] === current
  for (const tab of await openTabsFor(rules)) {
    const rule = ruleFor(rules, tab.url)
    if (!rule || tab.id === undefined) continue
    if (handle) await apply(tab.id, rule).catch(reportError)
    else await markSeen(tab.id, rule.id)
  }
}

export const tabRules: Feature<'tabRules'> = {
  id: 'tabRules',
  listen({ onMessage, settings }) {
    // "Apply to open tabs now": the one way a rule reaches tabs that were open before it
    onMessage('applyNow', async () => {
      const rules = settings().rules.filter(isActive)
      let changed = 0
      for (const tab of await openTabsFor(rules)) {
        const rule = ruleFor(rules, tab.url)
        if (rule && tab.id !== undefined && (await apply(tab.id, rule, { force: true }).catch(() => false))) changed++
      }
      return { changed }
    })
  },
  activate: register,
  boot: api => sweep(api, { act: true }),
  turnedOn: api => sweep(api, { act: false }),
  async changed(api) {
    register(api)
    await sweep(api, { act: false })
  },
  async deactivate() {
    unregister()
    await chrome.storage.session.remove([SEEN_KEY, WINDOWS_KEY, SIGNATURE_KEY, STARTED_KEY])
  },
}
