/**
 * Sessions: a named snapshot of some tabs (and the tab groups they were in) that can be reopened later.
 * Pure (no browser APIs), unit tested. Where they are stored and how they are reopened is in
 * src/features/sessions/store.ts.
 */

export const TAB_GROUP_COLORS = ['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange'] as const

export type SessionGroup = { title: string; color: (typeof TAB_GROUP_COLORS)[number]; collapsed: boolean }
export type SessionTab = { url: string; title: string; pinned: boolean; /** Index into the session's `groups` */ group?: number }
export type SessionSource = 'manual' | 'stale' | 'gesture' | 'assistant'
export type Session = {
  id: string
  name: string
  savedAt: number
  source: SessionSource
  groups: SessionGroup[]
  tabs: SessionTab[]
}

export const MAX_SESSIONS = 100
export const MAX_SESSION_TABS = 2000

/** Addresses that can be opened again: browser pages, extension pages and files cannot, so they are never saved (or closed) */
export const isRestorable = (url: string | undefined): url is string => !!url && /^(https?|ftp):\/\//i.test(url)

export type TabInput = { url?: string; pendingUrl?: string; title?: string; pinned?: boolean; groupId?: number; windowId?: number; index?: number }
export type GroupInput = { id: number; title?: string; color?: string; collapsed?: boolean }

const NO_GROUP = -1 // chrome.tabGroups.TAB_GROUP_ID_NONE

const asColor = (c: unknown): SessionGroup['color'] => ((TAB_GROUP_COLORS as readonly unknown[]).includes(c) ? (c as SessionGroup['color']) : 'grey')

/** Builds a session from tabs as the browser reports them. Tabs that cannot be reopened are left out. */
export function buildSession(input: { id: string; name: string; now: number; source: SessionSource; tabs: readonly TabInput[]; groups: readonly GroupInput[] }): Session {
  const ordered = [...input.tabs].sort((a, b) => (a.windowId ?? 0) - (b.windowId ?? 0) || (a.index ?? 0) - (b.index ?? 0))
  const groupIndex = new Map<number, number>()
  const groups: SessionGroup[] = []
  const tabs: SessionTab[] = []
  for (const t of ordered) {
    const url = t.url || t.pendingUrl
    if (!isRestorable(url) || tabs.length >= MAX_SESSION_TABS) continue
    const tab: SessionTab = { url, title: (t.title ?? '').slice(0, 200), pinned: !!t.pinned }
    if (t.groupId !== undefined && t.groupId !== NO_GROUP && !tab.pinned) {
      if (!groupIndex.has(t.groupId)) {
        const g = input.groups.find(x => x.id === t.groupId)
        if (g) {
          groupIndex.set(t.groupId, groups.length)
          groups.push({ title: (g.title ?? '').slice(0, 100), color: asColor(g.color), collapsed: !!g.collapsed })
        }
      }
      const at = groupIndex.get(t.groupId)
      if (at !== undefined) tab.group = at
    }
    tabs.push(tab)
  }
  return { id: input.id, name: input.name.trim().slice(0, 100) || 'Session', savedAt: input.now, source: input.source, groups, tabs }
}

const SOURCES: readonly SessionSource[] = ['manual', 'stale', 'gesture', 'assistant']
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function parseSession(raw: unknown): Session | undefined {
  if (!isObject(raw) || typeof raw.id !== 'string' || !raw.id || !Array.isArray(raw.tabs)) return undefined
  const groups: SessionGroup[] = Array.isArray(raw.groups)
    ? raw.groups.filter(isObject).map(g => ({ title: typeof g.title === 'string' ? g.title.slice(0, 100) : '', color: asColor(g.color), collapsed: g.collapsed === true }))
    : []
  const tabs: SessionTab[] = []
  for (const t of raw.tabs) {
    if (!isObject(t) || !isRestorable(typeof t.url === 'string' ? t.url : undefined) || tabs.length >= MAX_SESSION_TABS) continue
    const tab: SessionTab = { url: t.url as string, title: typeof t.title === 'string' ? t.title.slice(0, 200) : '', pinned: t.pinned === true }
    if (typeof t.group === 'number' && Number.isInteger(t.group) && t.group >= 0 && t.group < groups.length && !tab.pinned) tab.group = t.group
    tabs.push(tab)
  }
  const savedAt = Number(raw.savedAt)
  return {
    id: raw.id,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 100) : 'Session',
    savedAt: Number.isFinite(savedAt) ? savedAt : 0,
    source: SOURCES.includes(raw.source as SessionSource) ? (raw.source as SessionSource) : 'manual',
    groups,
    tabs,
  }
}

/** What is read back from storage: anything invalid is dropped, newest first */
export function normalizeSessions(raw: unknown): Session[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap(s => parseSession(s) ?? []).sort((a, b) => b.savedAt - a.savedAt).slice(0, MAX_SESSIONS)
}

/** Adds a session at the front. A full list drops its oldest sessions, never the new one. */
export const addSession = (list: readonly Session[], session: Session): Session[] => [session, ...list.filter(s => s.id !== session.id)].slice(0, MAX_SESSIONS)
/** Sessions from a backup added to the ones here: same id keeps the one here, newest first, within MAX_SESSIONS */
export const mergeSessions = (existing: readonly Session[], incoming: readonly Session[]): Session[] =>
  [...existing, ...incoming.filter(s => !existing.some(e => e.id === s.id))].sort((a, b) => b.savedAt - a.savedAt).slice(0, MAX_SESSIONS)
export const removeSession = (list: readonly Session[], id: string): Session[] => list.filter(s => s.id !== id)
export const renameSession = (list: readonly Session[], id: string, name: string): Session[] => {
  const clean = name.trim().slice(0, 100)
  return clean ? list.map(s => (s.id === id ? { ...s, name: clean } : s)) : [...list]
}

/** "Window, 4 Dec 20:31": the name a session gets when you do not give one */
export function defaultSessionName(label: string, now: number, locale?: string) {
  const when = new Date(now).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  return `${label}, ${when}`
}

export function describeSession(s: Pick<Session, 'tabs' | 'groups'>) {
  const tabs = `${s.tabs.length} ${s.tabs.length === 1 ? 'tab' : 'tabs'}`
  return s.groups.length ? `${tabs} in ${s.groups.length} ${s.groups.length === 1 ? 'group' : 'groups'}` : tabs
}

/**
 * The order tabs are opened in: pinned ones first (the browser keeps them in front anyway), then the rest as saved.
 * Each entry says which group it joins, so the caller can group the tabs once they exist.
 */
export function restoreOrder(s: Session): SessionTab[] {
  return [...s.tabs.filter(t => t.pinned), ...s.tabs.filter(t => !t.pinned)]
}
