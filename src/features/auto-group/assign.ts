/**
 * Moving tabs into their group. Ported from the original extension; the logic
 * (and its guards) are the same, but it queries the browser on demand instead
 * of mirroring all tabs in memory.
 */
import { sameGroup } from '../../lib/groups'
import type { GroupConfiguration } from '../../lib/types'
import { remember } from './live-groups'

type Ids = [number, ...number[]]
const NONE = -1 // chrome.tabGroups.TAB_GROUP_ID_NONE
const DRAG_POLL_MS = 100
const DRAG_POLL_LIMIT = 600

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Pseudo window IDs used to track creation of dedicated-window groups,
 * which are not bound to a specific source window
 */
const DEDICATED = -1
const DEDICATED_INCOGNITO = -2

/**
 * Groups in the making. Needed when several tabs of the same group arrive in
 * quick succession, because otherwise several groups of the same name and
 * color would be created.
 */
const inflight = new Map<string, Promise<number>>()
const inflightKey = (windowKey: number, group: GroupConfiguration) => `${windowKey}:${group.id}`

/** Split view tabs currently make Chrome crash when grouped */
export function groupable(tabs: chrome.tabs.Tab[]) {
  return tabs.filter(
    tab =>
      tab.splitViewId === undefined ||
      tab.splitViewId === (chrome.tabs as { SPLIT_VIEW_ID_NONE?: number }).SPLIT_VIEW_ID_NONE,
  )
}

async function incognitoWindows() {
  const windows = await chrome.windows.getAll()
  return new Map(windows.map(w => [w.id!, w.incognito]))
}

/** Is everything (but pinned tabs) in this window part of the given tab group? */
async function windowExclusiveTo(windowId: number, tabGroupId: number) {
  const tabs = await chrome.tabs.query({ windowId })
  return tabs.every(tab => tab.pinned || tab.groupId === tabGroupId)
}

/**
 * Find an existing browser tab group for a configuration, either in the given
 * window or (if allowed) in any window with the same incognito state.
 */
async function findTabGroup(group: GroupConfiguration, windowId: number, acrossWindows: boolean) {
  const matches = sameGroup(group)
  if (!acrossWindows) {
    return (await chrome.tabGroups.query({ windowId })).find(matches)
  }

  const [all, incognito] = await Promise.all([chrome.tabGroups.query({}), incognitoWindows()])
  const mine = incognito.get(windowId) ?? false
  const candidates = all.filter(g => matches(g) && (incognito.get(g.windowId) ?? false) === mine)

  // Dedicated-window groups prefer an instance that already has a window to
  // itself. Otherwise one canonical instance is used so that duplicates in
  // several windows are consolidated.
  if (group.options.dedicatedWindow) {
    for (const candidate of candidates) {
      if (await windowExclusiveTo(candidate.windowId, candidate.id)) return candidate
    }
  }
  return candidates[0]
}

/** Is a window made up of nothing but the given tabs? (pinned tabs are ignored) */
async function windowConsistsOf(windowId: number, tabIds: number[]) {
  const tabs = await chrome.tabs.query({ windowId })
  return tabs.filter(t => !t.pinned).every(t => tabIds.includes(t.id!))
}

/**
 * Assign tabs (all from the same window) to the browser tab group of the
 * given configuration. The tab group is created if it doesn't exist yet.
 */
export async function assignTabsToGroup(tabs: chrome.tabs.Tab[], group: GroupConfiguration) {
  tabs = groupable(tabs)
  const ids = tabs.flatMap(tab => tab.id ?? [])
  if (ids.length === 0) return
  const tabIds = ids as Ids

  const acrossWindows = group.options.merge || group.options.dedicatedWindow

  for (let attempt = 0; attempt < DRAG_POLL_LIMIT; attempt++) {
    try {
      await attemptAssignment(tabs, tabIds, group, acrossWindows)
      return
    } catch (error) {
      // Checking for this error and polling is the officially recommended way to
      // handle dragged tabs, see
      // https://developer.chrome.com/docs/extensions/reference/tabs/#move-the-current-tab-to-the-first-position-when-clicked
      if (String(error).includes('user may be dragging')) {
        await sleep(DRAG_POLL_MS)
        continue
      }
      throw error
    }
  }
}

async function attemptAssignment(
  tabs: chrome.tabs.Tab[],
  tabIds: Ids,
  group: GroupConfiguration,
  acrossWindows: boolean,
) {
  // Query the tab again: it may have been dragged to another window
  const { windowId } = await chrome.tabs.get(tabIds[0])
  const incognito = (await incognitoWindows()).get(windowId) ?? false
  const key = inflightKey(
    group.options.dedicatedWindow ? (incognito ? DEDICATED_INCOGNITO : DEDICATED) : windowId,
    group,
  )

  let tabGroupId = (await findTabGroup(group, windowId, acrossWindows))?.id
  if (tabGroupId === undefined && inflight.has(key)) {
    tabGroupId = await inflight.get(key)!
  }

  if (tabGroupId === undefined) {
    // Dedicated-window groups get a fresh window, unless the source window
    // holds nothing but the tabs to be grouped anyway
    const needsOwnWindow =
      group.options.dedicatedWindow && !(await windowConsistsOf(windowId, tabIds))

    const creation: Promise<number> = (async () => {
      let targetWindowId = windowId
      if (needsOwnWindow) {
        const created = await chrome.windows.create({
          tabId: tabIds[0],
          focused: tabs.some(tab => tab.active),
        })
        targetWindowId = created!.id!
        if (tabIds.length > 1) {
          await chrome.tabs.move(tabIds.slice(1) as Ids, { windowId: targetWindowId, index: -1 })
        }
      }
      return (await chrome.tabs.group({ tabIds, createProperties: { windowId: targetWindowId } })) as number
    })()

    inflight.set(key, creation)
    try {
      tabGroupId = await creation
      await remember(tabGroupId, { configId: group.id, title: group.title, color: group.color })
      await chrome.tabGroups.update(tabGroupId, { title: group.title, color: group.color })
    } finally {
      inflight.delete(key)
    }
    return
  }

  // Existing group. Move focus along if the active tab ends up in another window.
  const currentWindow = await chrome.windows.getCurrent()
  const [currentTab] = await chrome.tabs.query({ active: true, windowId: currentWindow.id })

  await chrome.tabs.group({ tabIds, groupId: tabGroupId })
  await remember(tabGroupId, { configId: group.id, title: group.title, color: group.color })

  if (currentTab?.id !== undefined && tabIds.includes(currentTab.id)) {
    const targetWindowId = (await chrome.tabGroups.get(tabGroupId)).windowId
    if (currentWindow.id !== targetWindowId) {
      await chrome.windows.update(targetWindowId, { focused: true })
      await chrome.tabs.update(currentTab.id, { active: true })
    }
  }
}

export { NONE }
