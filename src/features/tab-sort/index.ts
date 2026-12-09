/**
 * Keeps the tabs inside a group in the order its configuration asks for.
 * The sort options live on each group (see auto-group); this feature is the
 * switch that makes them take effect.
 */
import type { Feature } from '../../core/runtime'
import { loadGroups } from '../../core/store'
import { planGroupSort } from '../../lib/group-sort'
import { sameGroup } from '../../lib/groups'
import { createWindowScheduler } from '../shared/window-scheduler'

const scheduler = createWindowScheduler(async windowId => {
  const configurations = (await loadGroups()).filter(({ options }) => options.sort !== 'none')
  if (!configurations.length) return

  const window = await chrome.windows.get(windowId)
  if (window.type !== 'normal') return

  for (const tabGroup of await chrome.tabGroups.query({ windowId })) {
    const configuration = configurations.find(c => sameGroup(c)(tabGroup))
    if (!configuration) continue

    const tabs = (await chrome.tabs.query({ windowId, groupId: tabGroup.id })).sort(
      (a, b) => a.index - b.index,
    )
    const order = planGroupSort(
      tabs.map(({ id, title, url, pendingUrl }) => ({ id: id!, title, url: url || pendingUrl })),
      configuration.options,
    )
    if (!order) continue

    // Place the tabs one by one, the group's first slot is where it starts
    const start = tabs[0].index
    for (const [offset, tabId] of order.entries()) {
      await chrome.tabs.move(tabId, { index: start + offset })
    }
  }
})

export const tabSort: Feature<'tabSort'> = {
  id: 'tabSort',
  listen({ on }) {
    on(chrome.runtime.onStartup, () => scheduler.scheduleAll())
    on(chrome.runtime.onInstalled, () => scheduler.scheduleAll())
    on(chrome.tabs.onCreated, tab => scheduler.schedule(tab.windowId))
    on(chrome.tabs.onMoved, (_id, info) => scheduler.scheduleOnMove(info.windowId))
    on(chrome.tabs.onAttached, (_id, info) => scheduler.schedule(info.newWindowId))
    on(chrome.tabs.onUpdated, (_id, changes, tab) => {
      if ('groupId' in changes || 'title' in changes || 'url' in changes) {
        scheduler.schedule(tab.windowId)
      }
    })
    // Sort options are edited on the group configurations
    on(chrome.storage.onChanged, (changes, area) => {
      if (area === 'sync' && Object.keys(changes).some(k => k.startsWith('g:'))) {
        scheduler.scheduleAll()
      }
    })
  },
  turnedOn: () => scheduler.scheduleAll(),
  deactivate: () => scheduler.cancel(),
}
