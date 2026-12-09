/**
 * Appends the number of tabs to the title of tab groups that belong to a
 * group configuration, e.g. "News (3)". The configuration keeps the plain title.
 */
import type { Feature, FeatureApi } from '../../core/runtime'
import { loadGroups } from '../../core/store'
import { sameGroup } from '../../lib/groups'
import { stripTabCount, withTabCount } from '../../lib/tab-count'

const DEBOUNCE_MS = 300
let timer: ReturnType<typeof setTimeout> | undefined
let running = false
let rerun = false

/** Groups we put a number on: they get it taken off again even if their configuration was renamed or deleted since. Group ids last as long as storage.session does. */
const NUMBERED_KEY = 'tabCountNumbered'

type Mode = { enabled: true; style: Parameters<typeof withTabCount>[2] } | { enabled: false }

/** How many updates failed (a tab being dragged makes the browser refuse), so the caller can try again */
async function applyCounts(mode: Mode) {
  let failed = 0
  const configurations = await loadGroups()
  const numbered = new Set<number>(((await chrome.storage.session.get(NUMBERED_KEY))[NUMBERED_KEY] as number[] | undefined) ?? [])
  const tabGroups = await chrome.tabGroups.query({})

  const counts = new Map<number, number>()
  if (mode.enabled) {
    for (const tab of await chrome.tabs.query({})) {
      counts.set(tab.groupId, (counts.get(tab.groupId) ?? 0) + 1)
    }
  }

  for (const tabGroup of tabGroups) {
    const title = tabGroup.title ?? ''
    const known = configurations.some(sameGroup(tabGroup))
    if (!known && !(!mode.enabled && numbered.has(tabGroup.id))) continue
    if (mode.enabled) numbered.add(tabGroup.id)
    const wanted = mode.enabled
      ? withTabCount(title, counts.get(tabGroup.id) ?? 0, mode.style)
      : stripTabCount(title)
    if (wanted === title) continue
    try {
      await chrome.tabGroups.update(tabGroup.id, { title: wanted })
    } catch (error) {
      failed++
      console.debug('gambiarra: could not update tab count', error)
    }
  }
  await chrome.storage.session.set({ [NUMBERED_KEY]: mode.enabled ? [...numbered] : [] })
  return failed
}

/** Runs never overlap; a run that overlapped with a change is repeated so stale counts can't win */
function schedule(mode: () => Mode) {
  clearTimeout(timer)
  timer = setTimeout(async () => {
    if (running) {
      rerun = true
      return
    }
    running = true
    let attempts = 0
    try {
      do {
        rerun = false
        const failed = await applyCounts(mode())
        // Leaving numbers behind after switching off is the worse failure: try a few more times
        if (failed && attempts++ < 3) {
          await new Promise(r => setTimeout(r, 1000))
          rerun = true
        }
      } while (rerun)
    } catch (error) {
      console.error('gambiarra: tab counts failed', error)
    } finally {
      running = false
    }
  }, DEBOUNCE_MS)
}

export const tabCount: Feature<'tabCount'> = {
  id: 'tabCount',
  listen(api: FeatureApi<'tabCount'>) {
    const update = () => schedule(() => ({ enabled: true, style: api.settings().style }))
    const { on } = api
    on(chrome.runtime.onStartup, update)
    on(chrome.runtime.onInstalled, update)
    on(chrome.tabs.onCreated, update)
    on(chrome.tabs.onRemoved, update)
    on(chrome.tabs.onAttached, update)
    on(chrome.tabs.onDetached, update)
    on(chrome.tabs.onUpdated, (_id, changes) => {
      if ('groupId' in changes) update()
    })
    on(chrome.tabGroups.onCreated, update)
    // The title is set only after tabs were moved into a new group. Our own
    // updates re-trigger this, but then nothing is left to change.
    on(chrome.tabGroups.onUpdated, update)
  },
  turnedOn: api => schedule(() => ({ enabled: true, style: api.settings().style })),
  changed: api => schedule(() => ({ enabled: true, style: api.settings().style })),
  // Leave no suffix behind once the feature is off
  deactivate: () => {
    clearTimeout(timer)
    schedule(() => ({ enabled: false }))
  },
}
