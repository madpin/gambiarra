import type { Feature } from '../../core/runtime'
import { planGroupsFirst } from '../../lib/group-order'
import { createWindowScheduler } from '../shared/window-scheduler'

const scheduler = createWindowScheduler(async windowId => {
  const window = await chrome.windows.get(windowId)
  if (window.type !== 'normal') return

  const tabs = (await chrome.tabs.query({ windowId })).sort((a, b) => a.index - b.index)
  for (const { groupId, index } of planGroupsFirst(
    tabs.map(tab => ({ pinned: tab.pinned, groupId: tab.groupId })),
  )) {
    await chrome.tabGroups.move(groupId, { index })
  }
})

export const groupsFirst: Feature<'groupsFirst'> = {
  id: 'groupsFirst',
  listen({ on }) {
    on(chrome.runtime.onStartup, () => scheduler.scheduleAll())
    // After installing or updating the extension, tidy what's already open
    on(chrome.runtime.onInstalled, () => scheduler.scheduleAll())
    on(chrome.tabs.onCreated, tab => scheduler.schedule(tab.windowId))
    on(chrome.tabs.onMoved, (_id, info) => scheduler.scheduleOnMove(info.windowId))
    on(chrome.tabs.onAttached, (_id, info) => scheduler.schedule(info.newWindowId))
    on(chrome.tabs.onUpdated, (_id, changes, tab) => {
      if ('groupId' in changes || 'pinned' in changes) scheduler.schedule(tab.windowId)
    })
    on(chrome.tabGroups.onCreated, group => scheduler.schedule(group.windowId))
    on(chrome.tabGroups.onMoved, group => scheduler.scheduleOnMove(group.windowId))
  },
  turnedOn: () => scheduler.scheduleAll(),
  deactivate: () => scheduler.cancel(),
}
