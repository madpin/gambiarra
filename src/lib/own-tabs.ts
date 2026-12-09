/**
 * Tabs an assistant opened through the bridge. Pure, unit tested; the worker keeps the map in storage.session
 * (features/bridge/own-tabs.ts).
 *
 * Two things follow from it: such tabs can go into an "Assistant" tab group, and an assistant may close the tabs
 * it opened itself without a yes. Client names are self-declared (any caller can say it is "claude"), so the
 * exemption covers only tabs some assistant opened under that same name, never a tab the user opened.
 */

/** tab id (as a string key) → the client that opened it */
export type OwnedTabs = Record<string, string>

/** The title of the tab group assistant tabs go into */
export const ASSISTANT_GROUP_TITLE = 'Assistant'
export const ASSISTANT_GROUP_COLOR = 'grey'

export function normalizeOwned(raw: unknown): OwnedTabs {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {}
  const out: OwnedTabs = {}
  for (const [k, v] of Object.entries(raw)) if (/^\d+$/.test(k) && typeof v === 'string' && v) out[k] = v
  return out
}

/** The tab ids of `tabs.remove(5)` or `tabs.remove([5, 6])`; undefined when they are not all integers */
export function tabIdsOf(arg: unknown): number[] | undefined {
  const list = Array.isArray(arg) ? arg : [arg]
  return list.length && list.every(id => Number.isInteger(id)) ? (list as number[]) : undefined
}

/**
 * Whether a `tabs.remove` may skip the yes: every tab it closes was opened by this same client. An empty list,
 * an id that is not a number, a tab nobody recorded or a tab of another client all mean no.
 */
export function ownTabsExempt(arg: unknown, owned: OwnedTabs, client: string): boolean {
  const ids = tabIdsOf(arg)
  return !!ids && ids.every(id => owned[String(id)] === client)
}

/**
 * Which tabs a successful call opened: `tabs.create` and `tabs.duplicate` return the tab, `windows.create` the window
 * with its tabs (only when it was given an address: an empty new window is not the assistant's page; never a tab it
 * moved there with `tabId`), and `ext.visit`
 * returns `tabId` only for a tab it left open (`keep`, or a sign-in page). A visit that closed its tab again opened none.
 */
export function openedTabIds(path: string, args: readonly unknown[], result: unknown): number[] {
  const r = (typeof result === 'object' && result !== null ? result : {}) as { id?: unknown; tabs?: unknown; tabId?: unknown }
  const ints = (list: unknown[]) => list.filter((id): id is number => Number.isInteger(id))
  if (path === 'tabs.create' || path === 'tabs.duplicate') return ints([r.id])
  if (path === 'windows.create') {
    const o = args[0] as { url?: unknown; tabId?: unknown } | undefined
    const hasUrl = typeof o?.url === 'string' ? !!o.url : Array.isArray(o?.url) && o.url.length > 0
    // `tabId` moves an existing tab (maybe the user's) into the new window, and it is listed with the new ones: never adopt it
    return hasUrl && Array.isArray(r.tabs) ? ints(r.tabs.map(t => (t as { id?: unknown })?.id)).filter(id => id !== o?.tabId) : []
  }
  // A page API is read like a visit, and leaves its tab open the same way
  if (path === 'ext.visit' || path === 'ext.pageApi' || path === 'ext.pageApiTry') return ints([r.tabId])
  return []
}

export const addOwned = (owned: OwnedTabs, ids: readonly number[], client: string): OwnedTabs => {
  const next = { ...owned }
  for (const id of ids) next[String(id)] = client
  return next
}

/** Only the tabs that are still open */
export function pruneOwned(owned: OwnedTabs, openIds: readonly number[]): OwnedTabs {
  const open = new Set(openIds.map(String))
  return Object.fromEntries(Object.entries(owned).filter(([id]) => open.has(id)))
}

export const forgetOwned = (owned: OwnedTabs, ids: readonly number[]): OwnedTabs => {
  const gone = new Set(ids.map(String))
  return Object.fromEntries(Object.entries(owned).filter(([id]) => !gone.has(id)))
}
