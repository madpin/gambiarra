/**
 * Auto-group: puts tabs into tab groups by URL pattern.
 *
 * Group configurations are the user's data (see core/store.ts); this feature
 * is the engine that keeps the browser's tab groups in line with them.
 */
import type { Feature } from '../../core/runtime'
import { GROUP_ORDER_KEY, GROUP_PREFIX, saveGroups } from '../../core/store'
import * as conflict from '../../lib/conflict'
import { parseGroup, sameGroup } from '../../lib/groups'
import { stripTabCount } from '../../lib/tab-count'
import type { GroupConfiguration } from '../../lib/types'
import { assignTabsToGroup, groupable, NONE } from './assign'
import { getGroups, groupForUrl, invalidateGroups } from './engine'
import { allLive, clearLive, forget, getLive, remember } from './live-groups'

/** Tabs that are being dragged between windows must be left alone until they landed */
const detached = new Set<number>()

const windowTypes = new Map<number, string>()
async function isNormalWindow(windowId: number) {
  let type = windowTypes.get(windowId)
  if (type === undefined) {
    try {
      type = (await chrome.windows.get(windowId)).type ?? 'normal'
    } catch {
      return false
    }
    windowTypes.set(windowId, type)
  }
  return type === 'normal'
}

/** The configuration a tab belongs to, ignoring pinned tabs, URL-less tabs and pop-up windows */
async function groupForTab(tab: chrome.tabs.Tab) {
  if (tab.pinned || !tab.url) return undefined
  if (!(await isNormalWindow(tab.windowId))) return undefined
  return groupForUrl(tab.url)
}

/** The configuration behind a live tab group */
async function configForLiveGroup(tabGroup: chrome.tabGroups.TabGroup, groups: GroupConfiguration[]) {
  const known = await getLive(tabGroup.id)
  const byId = known && groups.find(g => g.id === known.configId)
  if (byId) return byId
  const byLook = groups.find(sameGroup(tabGroup))
  if (byLook) {
    await remember(tabGroup.id, { configId: byLook.id, title: byLook.title, color: byLook.color })
  }
  return byLook
}

/** Tabs that no group claims leave strict groups they are still sitting in */
async function ungroupStrict(tabs: chrome.tabs.Tab[]) {
  const candidates = groupable(tabs).filter(tab => tab.groupId !== NONE)
  if (!candidates.length) return
  const groups = await getGroups()
  if (!groups.some(g => g.options.strict)) return

  const liveGroups = new Map((await chrome.tabGroups.query({})).map(g => [g.id, g]))
  for (const tab of candidates) {
    const live = liveGroups.get(tab.groupId)
    if (!live) continue
    const config = await configForLiveGroup(live, groups)
    if (config?.options.strict) await chrome.tabs.ungroup(tab.id!)
  }
}

/**
 * Move groups configured to live in their own window out of shared windows.
 * Runs on full regroups only (start-up, configuration changes), never on
 * single tab updates; otherwise each unrelated tab the user opens in a
 * dedicated window would move the group.
 */
async function isolateDedicatedGroups(groups: GroupConfiguration[]) {
  const dedicated = groups.filter(g => g.options.dedicatedWindow)
  if (!dedicated.length) return

  const [tabGroups, tabs, windows] = await Promise.all([
    chrome.tabGroups.query({}),
    chrome.tabs.query({ windowType: 'normal' }),
    chrome.windows.getAll(),
  ])
  const incognito = new Map(windows.map(w => [w.id!, w.incognito]))

  for (const group of dedicated) {
    for (const tabGroup of tabGroups.filter(sameGroup(group))) {
      const sharesWindow = tabs.some(
        tab => tab.windowId === tabGroup.windowId && !tab.pinned && tab.groupId !== tabGroup.id,
      )
      if (!sharesWindow) continue
      try {
        // Windows cannot be created empty, start with a placeholder tab
        const created = await chrome.windows.create({
          focused: false,
          incognito: incognito.get(tabGroup.windowId) ?? false,
        })
        const placeholders = (created?.tabs ?? []).flatMap(tab => tab.id ?? [])
        await chrome.tabGroups.move(tabGroup.id, { windowId: created!.id!, index: -1 })
        if (placeholders.length) await chrome.tabs.remove(placeholders)
      } catch (error) {
        console.error('gambiarra: could not move tab group into its own window', error)
      }
    }
  }
}

/** Re-apply all rules to all open tabs */
export async function regroupAll() {
  const groups = await getGroups()
  const tabs = await chrome.tabs.query({ windowType: 'normal' })

  const buckets = new Map<string, { group: GroupConfiguration; tabs: chrome.tabs.Tab[] }>()
  const unassigned: chrome.tabs.Tab[] = []

  for (const tab of tabs) {
    const group = tab.pinned || !tab.url ? undefined : await groupForUrl(tab.url)
    if (!group) {
      unassigned.push(tab)
      continue
    }
    const key = `${tab.windowId}:${group.id}`
    const bucket = buckets.get(key) ?? { group, tabs: [] }
    bucket.tabs.push(tab)
    buckets.set(key, bucket)
  }

  for (const { group, tabs } of buckets.values()) {
    try {
      await assignTabsToGroup(tabs, group)
    } catch (error) {
      console.error('gambiarra: could not group tabs', error)
    }
  }
  await ungroupStrict(unassigned)
  await isolateDedicatedGroups(groups)
}

let regroupTimer: ReturnType<typeof setTimeout> | undefined
function scheduleRegroup() {
  clearTimeout(regroupTimer)
  regroupTimer = setTimeout(() => regroupAll().catch(console.error), 200)
}

async function onTabChanged(tabId: number) {
  if (detached.has(tabId)) return
  // Fetch current data instead of trusting the event: the tab may have moved windows
  const tab = await chrome.tabs.get(tabId)
  const group = await groupForTab(tab)
  if (group) await assignTabsToGroup([tab], group)
  else await ungroupStrict([tab])
}

/** The user renamed or recolored a group in the browser: carry that over to its configuration */
async function onTabGroupUpdated(tabGroup: chrome.tabGroups.TabGroup) {
  const groups = await getGroups()
  const known = await getLive(tabGroup.id)
  if (!known) {
    await configForLiveGroup(tabGroup, groups)
    return
  }

  const title = stripTabCount(tabGroup.title ?? '')
  // Collapsing, or only the tab count suffix changed: not ours to sync
  if (title === stripTabCount(known.title) && tabGroup.color === known.color) return

  const config = groups.find(g => g.id === known.configId)
  if (!config) return

  const updated: GroupConfiguration[] = JSON.parse(JSON.stringify(groups))
  // Duplicates are prevented by renaming the configuration we collide with
  const clash = updated.find(g => g.id !== config.id && sameGroup({ title, color: tabGroup.color })(g))
  if (clash) clash.title = conflict.withMarker(clash.title)

  const target = updated.find(g => g.id === config.id)!
  target.title = title
  target.color = tabGroup.color as GroupConfiguration['color']

  await remember(tabGroup.id, { configId: config.id, title, color: tabGroup.color })
  await saveGroups(updated)
}

/** Apply a title/color change of a configuration to the tab groups that carry it */
async function applyRename(oldConfig: GroupConfiguration, newConfig: GroupConfiguration) {
  const live = await chrome.tabGroups.query({})
  const matches = sameGroup(oldConfig)
  for (const tabGroup of live) {
    const known = await getLive(tabGroup.id)
    if (known ? known.configId !== newConfig.id : !matches(tabGroup)) continue
    // Remember first: the update below must not look like a rename by the user
    await remember(tabGroup.id, { configId: newConfig.id, title: newConfig.title, color: newConfig.color })
    if (stripTabCount(tabGroup.title ?? '') === newConfig.title && tabGroup.color === newConfig.color) continue
    try {
      await chrome.tabGroups.update(tabGroup.id, { title: newConfig.title, color: newConfig.color })
    } catch (error) {
      console.debug('gambiarra: could not rename tab group', error)
    }
  }
}

async function ungroupDeleted(config: GroupConfiguration) {
  const matches = sameGroup(config)
  for (const tabGroup of await chrome.tabGroups.query({})) {
    const known = await getLive(tabGroup.id)
    if (known ? known.configId !== config.id : !matches(tabGroup)) continue
    const tabs = await chrome.tabs.query({ groupId: tabGroup.id })
    const ids = tabs.flatMap(t => t.id ?? [])
    if (ids.length) await chrome.tabs.ungroup(ids as [number, ...number[]])
    await forget(tabGroup.id)
  }
}

const matchersKey = (g: GroupConfiguration) => JSON.stringify([g.matchers.toSorted(), g.options.strict, g.options.merge, g.options.dedicatedWindow])

async function onGroupsChanged(changes: Record<string, chrome.storage.StorageChange>) {
  invalidateGroups()
  let regroup = GROUP_ORDER_KEY in changes

  for (const [key, change] of Object.entries(changes)) {
    if (!key.startsWith(GROUP_PREFIX)) continue
    const before = parseGroup(change.oldValue)
    const after = parseGroup(change.newValue)
    if (!after) {
      if (before) await ungroupDeleted(before)
      continue
    }
    if (!before) {
      regroup = true
      continue
    }
    if (before.title !== after.title || before.color !== after.color) await applyRename(before, after)
    if (matchersKey(before) !== matchersKey(after)) regroup = true
  }

  if (regroup) scheduleRegroup()
}

export const autoGroup: Feature<'autoGroup'> = {
  id: 'autoGroup',
  listen({ on, onMessage }) {
    on(chrome.runtime.onStartup, () => regroupAll())
    // After installing or updating the extension, group what's already open
    on(chrome.runtime.onInstalled, () => regroupAll())

    on(chrome.tabs.onUpdated, (tabId, changes) => {
      // A tab that left its group is looked at again, one that merely changed is not
      const leftGroup = changes.groupId === NONE
      if (!changes.url && !leftGroup) return
      return onTabChanged(tabId)
    })
    on(chrome.tabs.onDetached, tabId => void detached.add(tabId))
    on(chrome.tabs.onAttached, tabId => void detached.delete(tabId))
    on(chrome.tabs.onRemoved, tabId => void detached.delete(tabId))

    on(chrome.tabGroups.onUpdated, onTabGroupUpdated)
    on(chrome.tabGroups.onRemoved, group => forget(group.id))
    on(chrome.windows.onRemoved, windowId => void windowTypes.delete(windowId))

    on(chrome.storage.onChanged, (changes, area) => {
      if (area === 'sync' && Object.keys(changes).some(k => k === GROUP_ORDER_KEY || k.startsWith(GROUP_PREFIX))) {
        return onGroupsChanged(changes)
      }
    })

    onMessage('regroup', () => regroupAll())
  },
  turnedOn: () => regroupAll(),
  async deactivate() {
    clearTimeout(regroupTimer)
    invalidateGroups()
    detached.clear()
    windowTypes.clear()
    await clearLive()
  },
}

// Exposed for tests
export { allLive }
