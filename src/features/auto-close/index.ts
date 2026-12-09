/**
 * Closes pages that have served their purpose, e.g. the Zoom "launching…" tab
 * that stays open after the app took over.
 *
 * The rules are user data, so the navigation filter is built from them at
 * runtime. A listener that's added after the worker's first turn can't receive
 * the event that woke the worker, so when the worker starts we also look at
 * the open tabs once (`sweep`) to catch what that event announced.
 */
import type { Feature, FeatureApi } from '../../core/runtime'
import type { CloseRule } from '../../core/settings'
import { ruleFor } from '../../lib/closing'

const ALARM_PREFIX = 'gambiarra:close:'
const SEEN_KEY = 'autoClose:seen'
const SEEN_LIMIT = 200
/** Longer waits than this use alarms: a pending timer doesn't keep the worker alive */
const TIMER_LIMIT_SECONDS = 20

type Rules = () => CloseRule[]
let navigationListener: Parameters<typeof chrome.webNavigation.onCompleted.addListener>[0] | undefined

function filterFor(rules: CloseRule[]): chrome.webNavigation.WebNavigationEventFilter | undefined {
  const url = rules.filter(r => r.enabled).flatMap(r => r.hosts.map(h => ({ hostSuffix: h })))
  return url.length ? { url } : undefined
}

async function markSeen(tabId: number) {
  const seen = ((await chrome.storage.session.get(SEEN_KEY))[SEEN_KEY] ?? []) as number[]
  if (seen.includes(tabId)) return false
  await chrome.storage.session.set({ [SEEN_KEY]: [...seen, tabId].slice(-SEEN_LIMIT) })
  return true
}

/** Close the tab if it still shows what the rule is about */
async function closeIfStillMatching(tabId: number, rules: Rules) {
  let tab: chrome.tabs.Tab
  try {
    tab = await chrome.tabs.get(tabId)
  } catch {
    return // already gone
  }
  if (!ruleFor(rules(), tab.url)) return

  // Closing the last tab would close the window (or the browser)
  const siblings = await chrome.tabs.query({ windowId: tab.windowId })
  if (siblings.length === 1) await chrome.tabs.create({ windowId: tab.windowId })
  await chrome.tabs.remove(tabId)
}

async function schedule(tabId: number, rule: CloseRule, rules: Rules) {
  if (!(await markSeen(tabId))) return
  if (rule.delaySeconds <= TIMER_LIMIT_SECONDS) {
    setTimeout(() => closeIfStillMatching(tabId, rules).catch(console.debug), rule.delaySeconds * 1000)
  } else {
    await chrome.alarms.create(ALARM_PREFIX + tabId, { when: Date.now() + rule.delaySeconds * 1000 })
  }
}

function register(api: FeatureApi<'autoClose'>): void {
  unregister()
  const rules = () => api.settings().rules
  const filter = filterFor(rules())
  if (!filter) return
  navigationListener = details => {
    if (details.frameId !== 0) return
    const rule = ruleFor(rules(), details.url)
    if (rule) schedule(details.tabId, rule, rules).catch(console.error)
  }
  chrome.webNavigation.onCompleted.addListener(navigationListener, filter)
}

function unregister() {
  if (navigationListener) chrome.webNavigation.onCompleted.removeListener(navigationListener)
  navigationListener = undefined
}

const SIGNATURE_KEY = 'autoClose:rules'

/** What the rules would close: any change to it means "the user just edited the rules" */
const signature = (rules: CloseRule[]) =>
  JSON.stringify(rules.filter(r => r.enabled).map(r => [r.id, r.hosts, r.pathRegex]))

/**
 * Look at the open tabs once. A listener added after the worker's first turn
 * can't receive the event that woke the worker, so on a plain worker start the
 * matching tabs are scheduled (`close: true`) to catch what that event announced.
 *
 * Whenever the rules were edited, or the feature was just switched on, the tabs
 * that are open right now are only *marked* as seen. The rules apply to pages
 * that load from now on, never retroactively: otherwise typing a rule would
 * close every tab on that host.
 */
async function sweep(api: FeatureApi<'autoClose'>, { close }: { close: boolean }) {
  const rules = () => api.settings().rules
  const current = signature(rules())
  const stored = (await chrome.storage.session.get(SIGNATURE_KEY))[SIGNATURE_KEY]
  await chrome.storage.session.set({ [SIGNATURE_KEY]: current })
  // Rules edited while the worker was asleep (that edit is what woke it)
  const unchanged = stored === current

  if (!filterFor(rules())) return
  const hosts = [...new Set(rules().flatMap(r => (r.enabled ? r.hosts : [])))]
  const urls = hosts.flatMap(h => [`*://*.${h}/*`, `*://${h}/*`])
  for (const tab of await chrome.tabs.query({ url: urls, status: 'complete' })) {
    const rule = ruleFor(rules(), tab.url)
    if (!rule || tab.id === undefined) continue
    if (close && unchanged) await schedule(tab.id, rule, rules)
    else await markSeen(tab.id)
  }
}

export const autoClose: Feature<'autoClose'> = {
  id: 'autoClose',
  listen({ on, settings }) {
    on(chrome.alarms.onAlarm, alarm => {
      if (!alarm.name.startsWith(ALARM_PREFIX)) return
      return closeIfStillMatching(Number(alarm.name.slice(ALARM_PREFIX.length)), () => settings().rules)
    })
  },
  activate: register,
  boot: api => sweep(api, { close: true }),
  async turnedOn(api) {
    await sweep(api, { close: false })
  },
  async changed(api) {
    register(api)
    await sweep(api, { close: false })
  },
  async deactivate() {
    unregister()
    for (const alarm of await chrome.alarms.getAll()) {
      if (alarm.name.startsWith(ALARM_PREFIX)) await chrome.alarms.clear(alarm.name)
    }
    await chrome.storage.session.remove([SEEN_KEY, SIGNATURE_KEY])
  },
}
