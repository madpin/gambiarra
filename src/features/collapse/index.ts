/**
 * Collapses tab groups: after a while without use, when opening or closing a
 * tab, or when switching to another group. The group holding the active tab is
 * never collapsed.
 *
 * State lives in session storage, because the worker may be restarted at any time.
 */
import type { Feature, FeatureApi } from '../../core/runtime'

const NONE = -1 // chrome.tabGroups.TAB_GROUP_ID_NONE
const SWEEP_ALARM = 'gambiarra:collapse-sweep'
const SETTLE_MS = 300

type State = {
  /** When did each group last stop being the one in use? */
  idleSince: Record<number, number>
  activeGroupByWindow: Record<number, number>
}

const KEY = 'collapse:state'

async function getState(): Promise<State> {
  const stored = (await chrome.storage.session.get(KEY))[KEY] as Partial<State> | undefined
  return { idleSince: {}, activeGroupByWindow: {}, ...stored }
}
const saveState = (state: State) => chrome.storage.session.set({ [KEY]: state })

async function activeGroupIds() {
  return new Set((await chrome.tabs.query({ active: true })).map(tab => tab.groupId))
}

async function collapse(groupId: number) {
  try {
    await chrome.tabGroups.update(groupId, { collapsed: true })
  } catch (error) {
    console.debug('gambiarra: could not collapse group', groupId, error)
  }
}

async function collapseOtherGroups(windowId: number) {
  const [groups, active] = await Promise.all([
    chrome.tabGroups.query({ windowId, collapsed: false }),
    activeGroupIds(),
  ])
  for (const group of groups) if (!active.has(group.id)) await collapse(group.id)
}

async function sweepIdleGroups(delaySeconds: number) {
  const [state, groups, active] = await Promise.all([
    getState(),
    chrome.tabGroups.query({ collapsed: false }),
    activeGroupIds(),
  ])
  const now = Date.now()
  const open = new Set<number>()

  for (const group of groups) {
    open.add(group.id)
    if (active.has(group.id)) {
      delete state.idleSince[group.id]
      continue
    }
    // Groups seen idle for the first time start their countdown now
    state.idleSince[group.id] ??= now
    if (now - state.idleSince[group.id] >= delaySeconds * 1000) {
      await collapse(group.id)
      delete state.idleSince[group.id]
    }
  }
  for (const id of Object.keys(state.idleSince)) {
    if (!open.has(Number(id))) delete state.idleSince[Number(id)]
  }
  await saveState(state)
}

async function syncAlarm(api: FeatureApi<'collapse'>) {
  const wanted = api.settings().afterDelay
  const existing = await chrome.alarms.get(SWEEP_ALARM)
  // Alarms can't fire more often than every 30 seconds
  if (wanted && !existing) await chrome.alarms.create(SWEEP_ALARM, { periodInMinutes: 0.5 })
  else if (!wanted && existing) await chrome.alarms.clear(SWEEP_ALARM)
}

export const collapseFeature: Feature<'collapse'> = {
  id: 'collapse',
  listen(api) {
    const { on, settings } = api

    on(chrome.tabs.onActivated, async ({ tabId, windowId }) => {
      const s = settings()
      if (!s.afterDelay && !s.othersOnSwitch) return
      const tab = await chrome.tabs.get(tabId)
      const state = await getState()

      // The group we left starts its countdown
      const previous = state.activeGroupByWindow[windowId]
      if (previous !== undefined && previous !== NONE && previous !== tab.groupId) {
        state.idleSince[previous] = Date.now()
      }
      state.activeGroupByWindow[windowId] = tab.groupId
      delete state.idleSince[tab.groupId]
      await saveState(state)

      if (s.othersOnSwitch && tab.groupId !== NONE) await collapseOtherGroups(windowId)
    })

    on(chrome.tabs.onCreated, tab => {
      if (!settings().onNewTab) return
      // Give the browser (and grouping by URL) a moment to place the tab
      setTimeout(() => collapseOtherGroups(tab.windowId).catch(console.error), SETTLE_MS)
    })

    on(chrome.tabs.onRemoved, (_id, info) => {
      // Nothing to tidy when the whole window goes away
      if (info.isWindowClosing || !settings().onTabClose) return
      // Let the browser pick the next active tab first
      setTimeout(() => collapseOtherGroups(info.windowId).catch(console.error), SETTLE_MS)
    })

    on(chrome.tabGroups.onUpdated, async group => {
      // A group that was just expanded gets a fresh countdown
      if (group.collapsed || !settings().afterDelay) return
      const state = await getState()
      state.idleSince[group.id] = Date.now()
      await saveState(state)
    })

    on(chrome.tabGroups.onRemoved, async group => {
      const state = await getState()
      delete state.idleSince[group.id]
      await saveState(state)
    })

    on(chrome.alarms.onAlarm, async alarm => {
      if (alarm.name === SWEEP_ALARM && settings().afterDelay) {
        await sweepIdleGroups(settings().delaySeconds)
      }
    })
  },
  activate: syncAlarm,
  changed: syncAlarm,
  async deactivate() {
    await chrome.alarms.clear(SWEEP_ALARM)
    await chrome.storage.session.remove(KEY)
  },
}

export { collapseFeature as collapse }
