/**
 * Sessions on this computer: where they are kept and how they are saved and reopened. Plain functions, not a
 * feature of their own, because more than the Sessions feature needs them: the stale-tab sweeper and the
 * compass gestures save tabs before closing them, and an assistant's recipes do too.
 *
 * Storage is `storage.local` (per computer, and much more room than sync, which allows 8 KB per item). Every
 * change goes through the worker, one at a time, so two of them finishing together cannot overwrite each other.
 */
import { holdDuplicatePrevention } from '../shared/duplicate-hold'
import { type GroupInput, type Session, type SessionGroup, type SessionSource, type SessionTab, addSession, buildSession, defaultSessionName, isRestorable, normalizeSessions, removeSession, renameSession, restoreOrder } from '../../lib/sessions'

export const SESSIONS_KEY = 'sessions'

export async function loadSessions(): Promise<Session[]> {
  return normalizeSessions((await chrome.storage.local.get(SESSIONS_KEY))[SESSIONS_KEY])
}

let queue: Promise<unknown> = Promise.resolve()
/** Read, change and write the list, after every change that was asked for before this one */
function change<T>(fn: (list: Session[]) => { list: Session[]; result: T }): Promise<T> {
  const run = queue.then(async () => {
    const { list, result } = fn(await loadSessions())
    await chrome.storage.local.set({ [SESSIONS_KEY]: list })
    return result
  })
  queue = run.catch(() => {})
  return run
}

async function groupsOf(tabs: readonly chrome.tabs.Tab[]): Promise<GroupInput[]> {
  const ids = [...new Set(tabs.map(t => t.groupId).filter(id => id !== undefined && id !== chrome.tabGroups.TAB_GROUP_ID_NONE))]
  const groups = await Promise.all(ids.map(id => chrome.tabGroups.get(id).catch(() => undefined)))
  return groups.flatMap(g => (g ? [{ id: g.id, title: g.title, color: g.color, collapsed: g.collapsed }] : []))
}

/** Saves these tabs as a new session, and tells which tabs went into it (the ones that can be opened again) */
export async function saveTabs(tabs: readonly chrome.tabs.Tab[], options: { name?: string; label?: string; source: SessionSource }) {
  const now = Date.now()
  const session = buildSession({
    id: crypto.randomUUID(),
    name: options.name?.trim() || defaultSessionName(options.label ?? 'Tabs', now),
    now,
    source: options.source,
    tabs,
    groups: await groupsOf(tabs),
  })
  if (!session.tabs.length) return { session: undefined, saved: [] as chrome.tabs.Tab[] }
  await change(list => ({ list: addSession(list, session), result: undefined }))
  return { session, saved: tabs.filter(t => isRestorable(t.url || t.pendingUrl)) }
}

export async function saveWindow(windowId: number, options: { name?: string; source: SessionSource }) {
  const tabs = await chrome.tabs.query({ windowId })
  return (await saveTabs(tabs, { ...options, label: 'Window' })).session
}

export async function saveGroup(groupId: number, options: { name?: string; source: SessionSource }) {
  const tabs = await chrome.tabs.query({ groupId })
  const group = await chrome.tabGroups.get(groupId).catch(() => undefined)
  return (await saveTabs(tabs, { name: options.name, label: group?.title || 'Group', source: options.source })).session
}

/**
 * Saves tabs, and only when that worked closes them: what is closed is always in a session, so closing is never final.
 * Tabs that could not be saved (browser pages, files) are left open.
 */
export async function archiveAndClose(tabs: readonly chrome.tabs.Tab[], options: { name?: string; label: string; source: SessionSource }) {
  if (!tabs.length) return { session: undefined, closed: 0 }
  const { session, saved } = await saveTabs(tabs, options)
  const ids = saved.flatMap(t => (t.id === undefined ? [] : [t.id]))
  if (!session || !ids.length) return { session, closed: 0 }
  await chrome.tabs.remove(ids)
  return { session, closed: ids.length }
}

/** Opens a saved session, in a new window or in the window given, and puts the tabs back into their groups */
export async function restoreSession(id: string, where: 'new' | 'here' = 'new', windowId?: number) {
  const session = (await loadSessions()).find(s => s.id === id)
  if (!session) throw new Error('That session no longer exists')
  return openTabs(restoreOrder(session), session.groups, where, windowId)
}

/** Opens tabs, in a new window or in one that is open, and puts them into their tab groups (also used for shared groups) */
export async function openTabs(order: readonly SessionTab[], groups: readonly SessionGroup[], where: 'new' | 'here' = 'new', windowId?: number) {
  if (!order.length) return { opened: 0 }
  // Every tab comes back, even one whose page is already open: duplicate prevention waits
  await holdDuplicatePrevention(order.length).catch(() => {})

  const tabIds: number[] = []
  let target: number
  let first = 0
  if (where === 'new') {
    const created = await chrome.windows.create({ url: order[0].url, focused: true })
    target = created!.id!
    const [tab] = await chrome.tabs.query({ windowId: target })
    tabIds.push(tab.id!)
    if (order[0].pinned) await chrome.tabs.update(tab.id!, { pinned: true })
    first = 1
  } else {
    target = windowId ?? (await chrome.windows.getCurrent()).id!
  }
  for (const t of order.slice(first)) {
    const tab = await chrome.tabs.create({ windowId: target, url: t.url, active: false, pinned: t.pinned })
    tabIds.push(tab.id!)
  }

  for (let g = 0; g < groups.length; g++) {
    const members = tabIds.filter((_, i) => order[i].group === g)
    if (!members.length) continue
    const groupId = await chrome.tabs.group({ tabIds: members as [number, ...number[]], createProperties: { windowId: target } })
    await chrome.tabGroups.update(groupId, { title: groups[g].title, color: groups[g].color, collapsed: groups[g].collapsed })
  }
  return { opened: tabIds.length }
}

export const deleteSession = (id: string) => change(list => ({ list: removeSession(list, id), result: undefined }))
export const rename = (id: string, name: string) => change(list => ({ list: renameSession(list, id, name), result: undefined }))
