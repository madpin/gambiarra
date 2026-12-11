/**
 * Searching pages (open tabs, bookmarks, history): the fields and weights a page is found by, shared by the command
 * center (in its page) and the address bar search (in the worker, through chrome.omnibox). Pure, unit tested.
 */
import { duplicateKey } from './duplicates'
import { type Candidate, asAddress, fields, rank, urlText } from './fuzzy'

export type Page = { url: string; title: string }
export type BookmarkNode = { url?: string; title: string; children?: BookmarkNode[] }
export type TabLike = { id?: number; windowId?: number; url?: string; title?: string; lastAccessed?: number }
export type HistoryLike = { url?: string; title?: string; visitCount?: number; typedCount?: number; lastVisitTime?: number }

/** A page is found by its title, then its host, then its path (and the bookmark folder, if any) */
export const pageFields = (title: string, url: string, extra?: string) => {
  const { host, path } = urlText(url)
  return fields({ text: title }, { text: host, weight: 0.85 }, { text: path, weight: 0.6, loose: false }, extra ? { text: extra, weight: 0.5, loose: false } : undefined)
}

/** Visited often and lately first: visits (typed ones count more), halved for every month since the last one */
export const historyBoost = (h: HistoryLike, now: number) =>
  (1 + (h.visitCount ?? 0) + (h.typedCount ?? 0) * 2) * 0.5 ** ((now - (h.lastVisitTime ?? 0)) / (30 * 864e5))

export function flattenBookmarks(nodes: readonly BookmarkNode[], path: string[] = [], out: { page: Page; folder: string }[] = []) {
  for (const n of nodes) {
    if (n.url) out.push({ page: { url: n.url, title: n.title }, folder: path.join(' › ') })
    if (n.children) flattenBookmarks(n.children, n.title ? [...path, n.title] : path, out)
  }
  return out
}

export type PageResult =
  | { kind: 'tab'; url: string; title: string; tabId: number; windowId: number }
  | { kind: 'bookmark'; url: string; title: string; folder: string }
  | { kind: 'history'; url: string; title: string }

export type PageSources = { tabs?: readonly TabLike[]; bookmarks?: readonly { page: Page; folder: string }[]; history?: readonly HistoryLike[] }

/**
 * The best pages for a query, in the command center's order (open tabs, bookmarks, history; a page once, as its open
 * tab if it has one), at most `limit` of them.
 */
export function searchPages(query: string, sources: PageSources, { now = Date.now(), limit = 8 } = {}): PageResult[] {
  if (!query.trim()) return []
  const key = (url?: string) => duplicateKey(url, true)
  const tabs = [...(sources.tabs ?? [])].filter(t => t.url && t.id !== undefined).sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))
  const candidates = {
    tabs: tabs.map((t, i): Candidate<PageResult> => ({ item: { kind: 'tab', url: t.url!, title: t.title ?? '', tabId: t.id!, windowId: t.windowId ?? -1 }, fields: pageFields(t.title ?? '', t.url!), key: key(t.url), boost: tabs.length - i })),
    bookmarks: (sources.bookmarks ?? []).map((b): Candidate<PageResult> => ({ item: { kind: 'bookmark', url: b.page.url, title: b.page.title, folder: b.folder }, fields: pageFields(b.page.title, b.page.url, b.folder), key: key(b.page.url) })),
    history: (sources.history ?? []).filter(h => h.url).map((h): Candidate<PageResult> => ({ item: { kind: 'history', url: h.url!, title: h.title ?? '' }, fields: pageFields(h.title ?? '', h.url!), key: key(h.url), boost: historyBoost(h, now) })),
  }
  return rank(query, candidates, { tabs: limit, bookmarks: limit, history: limit }).flatMap(s => s.items).slice(0, limit)
}

// --- The address bar (chrome.omnibox) ---

/** Suggestions are a tiny XML dialect: escape the text, mark the parts with <dim>, <url> and <match> */
export const xml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')

const shortUrl = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')

/** The query's words, marked where they appear in the text (case and accents aside), escaped */
export function markMatches(text: string, query: string): string {
  const words = query.toLowerCase().split(/\s+/).filter(w => w.length > 1)
  const lower = text.toLowerCase()
  const marks = new Array<boolean>(text.length).fill(false)
  for (const w of words) for (let at = lower.indexOf(w); at >= 0; at = lower.indexOf(w, at + w.length)) marks.fill(true, at, at + w.length)
  let out = ''
  let open = false
  for (let i = 0; i < text.length; i++) {
    if (marks[i] !== open) (out += open ? '</match>' : '<match>'), (open = marks[i])
    out += xml(text[i])
  }
  return open ? `${out}</match>` : out
}

const label: Record<PageResult['kind'], string> = { tab: 'Switch to tab', bookmark: 'Bookmark', history: 'History' }

/** One line of the address bar: "Switch to tab · Title · github.com/x", the query's words marked */
export function describeResult(r: PageResult, query: string): string {
  const title = r.title.replace(/\s+/g, ' ').trim() || shortUrl(r.url)
  return `<dim>${label[r.kind]}</dim> ${markMatches(title, query)} <url>${markMatches(shortUrl(r.url), query)}</url>`
}

/** What Enter does with the text as typed: the best page, else an address, else a web search */
export type EnterAction = { kind: 'page'; page: PageResult } | { kind: 'address'; url: string } | { kind: 'web'; text: string } | { kind: 'none' }

export function enterAction(text: string, results: readonly PageResult[], web: boolean): EnterAction {
  const address = asAddress(text)
  if (address?.sure) return { kind: 'address', url: address.url }
  if (results[0]) return { kind: 'page', page: results[0] }
  if (address) return { kind: 'address', url: address.url }
  if (web && text.trim()) return { kind: 'web', text: text.trim() }
  return { kind: 'none' }
}

/** The first line of the address bar, saying what Enter will do */
export function describeEnter(action: EnterAction, query: string): string {
  switch (action.kind) {
    case 'page': return describeResult(action.page, query)
    case 'address': return `<dim>Open</dim> <url>${xml(shortUrl(action.url))}</url>`
    case 'web': return `<dim>Search the web for</dim> ${xml(action.text)}`
    case 'none': return query.trim() ? `Nothing found for ${xml(query.trim())}` : 'Search your open tabs, bookmarks and history'
  }
}
