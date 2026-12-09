/**
 * Tabs assistants opened (lib/own-tabs.ts), kept in storage.session: gone when the browser restarts, as are the tab
 * ids themselves (Chromium never reuses a tab id within a session). Nothing listens for tabs closing: closed tabs are
 * forgotten the next time the map is written or checked.
 *
 * Every change, and putting tabs into the "Assistant" group, goes through one queue: commands run side by side, and
 * two `tabs.create` at once must not lose an id or make two groups.
 */
import { ASSISTANT_GROUP_COLOR, ASSISTANT_GROUP_TITLE, type OwnedTabs, addOwned, forgetOwned, normalizeOwned, ownTabsExempt, pruneOwned } from '../../lib/own-tabs'

export const OWN_TABS_KEY = 'bridge:ownTabs'
/** window id → the id of the "Assistant" group made there */
export const ASSISTANT_GROUPS_KEY = 'bridge:assistantGroups'

let queue: Promise<unknown> = Promise.resolve()
function serial<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work)
  queue = run.catch(() => {})
  return run
}

const openTabIds = async () => (await chrome.tabs.query({})).flatMap(t => (t.id === undefined ? [] : [t.id]))

async function loadOwned(): Promise<OwnedTabs> {
  return normalizeOwned((await chrome.storage.session.get(OWN_TABS_KEY))[OWN_TABS_KEY])
}

/** The open tabs assistants opened, closed ones dropped */
export async function ownedTabs(): Promise<OwnedTabs> {
  return pruneOwned(await loadOwned(), await openTabIds())
}

/** Whether every tab of a `tabs.remove` was opened by this client (closed ones forgotten first) */
export async function closesOnlyOwnTabs(arg: unknown, client: string) {
  return ownTabsExempt(arg, await ownedTabs(), client)
}

export function forgetTabs(ids: number[]) {
  return serial(async () => chrome.storage.session.set({ [OWN_TABS_KEY]: forgetOwned(await ownedTabs(), ids) }))
}

/** Records the tabs a call opened, and puts them into the window's "Assistant" group when the user wants that */
export function recordOwnTabs(ids: number[], client: string, group: boolean) {
  if (!ids.length) return Promise.resolve()
  return serial(async () => {
    await chrome.storage.session.set({ [OWN_TABS_KEY]: addOwned(await ownedTabs(), ids, client) })
    if (group) await groupTabs(ids)
  })
}

/** The "Assistant" group of a window: the one made before, while it still exists there and keeps its title, else any of that title */
async function findGroup(windowId: number, remembered: number | undefined) {
  if (remembered !== undefined) {
    const g = await chrome.tabGroups.get(remembered).catch(() => undefined)
    if (g && g.windowId === windowId && g.title === ASSISTANT_GROUP_TITLE) return g.id
  }
  return (await chrome.tabGroups.query({ windowId, title: ASSISTANT_GROUP_TITLE }))[0]?.id
}

async function groupTabs(ids: number[]) {
  if (!chrome.tabGroups) return
  const tabs = (await Promise.all(ids.map(id => chrome.tabs.get(id).catch(() => undefined)))).filter((t): t is chrome.tabs.Tab => !!t)
  const groups = ((await chrome.storage.session.get(ASSISTANT_GROUPS_KEY))[ASSISTANT_GROUPS_KEY] ?? {}) as Record<string, number>
  const byWindow = new Map<number, number[]>()
  // Grouping a pinned tab would unpin it; a tab already in a group (the user's, or Auto-group's) stays where it is
  for (const t of tabs) if (t.id !== undefined && !t.pinned && t.groupId === -1) byWindow.set(t.windowId, [...(byWindow.get(t.windowId) ?? []), t.id])
  for (const [windowId, tabIds] of byWindow) {
    try {
      const existing = await findGroup(windowId, groups[windowId])
      if (existing !== undefined) {
        await chrome.tabs.group({ groupId: existing, tabIds: tabIds as [number, ...number[]] })
        groups[windowId] = existing
      } else {
        const id = await chrome.tabs.group({ tabIds: tabIds as [number, ...number[]], createProperties: { windowId } })
        await chrome.tabGroups.update(id, { title: ASSISTANT_GROUP_TITLE, color: ASSISTANT_GROUP_COLOR, collapsed: false })
        groups[windowId] = id
      }
    } catch {
      // Popup and app windows cannot hold groups: the tab simply stays ungrouped
    }
  }
  await chrome.storage.session.set({ [ASSISTANT_GROUPS_KEY]: groups })
}
