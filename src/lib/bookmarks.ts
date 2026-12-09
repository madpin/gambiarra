/**
 * Bookmarks organizer: duplicate bookmarks, empty folders, links that are gone, and loose bookmarks that belong in
 * a folder named after one of your tab groups. Pure (no browser APIs), unit tested: the page reads the tree when it
 * opens and the worker does what you press.
 */
import { duplicateKey } from './duplicates'
import { type CompiledGroup, findMatch } from './match'

/** The parts of `chrome.bookmarks.BookmarkTreeNode` used here */
export type BookmarkNode = {
  id: string
  parentId?: string
  index?: number
  title: string
  url?: string
  dateAdded?: number
  unmodifiable?: string
  children?: BookmarkNode[]
}

export type Bookmark = {
  id: string
  parentId: string
  index: number
  title: string
  url: string
  dateAdded: number
  /** Folder titles from the top ("Bookmarks bar", "Work") */
  path: string[]
  /** The bookmark sits directly in a top folder (bookmarks bar, other, mobile) */
  loose: boolean
  /** In a folder the browser or a policy manages: cannot be changed */
  locked: boolean
}

export type Folder = { id: string; parentId: string; title: string; path: string[]; locked: boolean }

/** Every bookmark and folder, with the folder path to each. The root and its top folders are not listed as folders. */
export function flattenBookmarks(tree: readonly BookmarkNode[]): { bookmarks: Bookmark[]; folders: Folder[] } {
  const bookmarks: Bookmark[] = []
  const folders: Folder[] = []
  const walk = (node: BookmarkNode, path: string[], depth: number, locked: boolean) => {
    const isLocked = locked || !!node.unmodifiable
    for (const child of node.children ?? []) {
      if (child.url !== undefined) {
        bookmarks.push({ id: child.id, parentId: node.id, index: child.index ?? 0, title: child.title, url: child.url, dateAdded: child.dateAdded ?? 0, path, loose: depth === 1, locked: isLocked || !!child.unmodifiable })
      } else {
        const childPath = depth === 0 ? [child.title] : [...path, child.title]
        if (depth >= 1) folders.push({ id: child.id, parentId: node.id, title: child.title, path: childPath, locked: isLocked || !!child.unmodifiable })
        walk(child, childPath, depth + 1, isLocked)
      }
    }
  }
  for (const root of tree) walk(root, [], 0, false)
  return { bookmarks, folders }
}

/** Two bookmarks are the same when they open the same page (the rules of duplicate tabs); other addresses must be identical */
export const bookmarkKey = (url: string) => duplicateKey(url) ?? url

export type BookmarkDuplicates = { keep: Bookmark; extras: Bookmark[] }

/** Sets of bookmarks to the same page. The oldest stays (it is usually the one where you put it on purpose). */
export function findDuplicateBookmarks(bookmarks: readonly Bookmark[]): BookmarkDuplicates[] {
  const sets = new Map<string, Bookmark[]>()
  for (const b of bookmarks) {
    const key = bookmarkKey(b.url)
    const list = sets.get(key)
    if (list) list.push(b)
    else sets.set(key, [b])
  }
  const result: BookmarkDuplicates[] = []
  for (const list of sets.values()) {
    if (list.length < 2) continue
    const keep = list.reduce((a, b) => (b.dateAdded < a.dateAdded || (b.dateAdded === a.dateAdded && b.id < a.id) ? b : a))
    const extras = list.filter(b => b !== keep && !b.locked)
    if (extras.length) result.push({ keep, extras })
  }
  return result
}

/**
 * Folders without a single bookmark in them, however deep. Only the outermost of nested empty folders is listed
 * (removing it takes the ones inside). Top folders and locked folders are never listed.
 */
export function findEmptyFolders(tree: readonly BookmarkNode[]): Folder[] {
  const found: Folder[] = []
  const hasBookmark = (node: BookmarkNode): boolean => (node.children ?? []).some(c => c.url !== undefined || hasBookmark(c))
  const walk = (node: BookmarkNode, path: string[], depth: number, locked: boolean) => {
    const isLocked = locked || !!node.unmodifiable
    for (const child of node.children ?? []) {
      if (child.url !== undefined) continue
      const childPath = depth === 0 ? [child.title] : [...path, child.title]
      const childLocked = isLocked || !!child.unmodifiable
      if (depth >= 1 && !childLocked && !hasBookmark(child)) found.push({ id: child.id, parentId: node.id, title: child.title, path: childPath, locked: false })
      else walk(child, childPath, depth + 1, childLocked)
    }
  }
  for (const root of tree) walk(root, [], 0, false)
  return found
}

/** Whether a subtree may be removed as an empty folder: re-checked by the worker right before removing it */
export function isRemovableEmptyFolder(node: BookmarkNode, parentId: string | undefined, rootId: string): boolean {
  if (node.url !== undefined || node.unmodifiable || !parentId || parentId === rootId) return false
  const hasBookmark = (n: BookmarkNode): boolean => (n.children ?? []).some(c => c.url !== undefined || hasBookmark(c))
  return !hasBookmark(node)
}

// ---- Checking links ----

export type LinkVerdict = 'ok' | 'missing' | 'unreachable' | 'timeout' | 'skipped'

const PRIVATE_HOST = /^(localhost|.*\.local|.*\.internal|.*\.corp|.*\.lan|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|\[::1\])$/i

/**
 * Whether a bookmark can be checked from here: web addresses only, and not local or intranet ones (they look dead
 * whenever you are off that network, which would be a false alarm).
 */
export function checkable(rawUrl: string): boolean {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return false
  }
  if (!/^https?:$/.test(url.protocol)) return false
  const host = url.hostname
  return !PRIVATE_HOST.test(host) && host.includes('.')
}

/**
 * What an HTTP status says about a bookmark. Only "not found" and "gone" mean the page is gone: a refusal (401,
 * 403), a rate limit or a server error says nothing about the page, and many sites refuse requests from scripts.
 * Status 0 is an opaque answer (no access to read it): the site answered, which is all we know.
 */
export function verdictFor(status: number): LinkVerdict {
  return status === 404 || status === 410 ? 'missing' : 'ok'
}

/**
 * Most sites unreachable at once says more about this computer (offline, off the VPN, a proxy) than about the
 * bookmarks: a warning instead of a list to remove.
 */
export function looksOffline(verdicts: readonly LinkVerdict[]): boolean {
  const checked = verdicts.filter(v => v !== 'skipped')
  const failed = checked.filter(v => v === 'unreachable' || v === 'timeout').length
  return checked.length >= 5 && failed / checked.length > 0.5
}

/** Run `work` over `items`, at most `limit` at a time, reporting progress */
export async function inBatches<T, R>(items: readonly T[], limit: number, work: (item: T) => Promise<R>, progress?: (done: number) => void): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let next = 0
  let done = 0
  const runner = async () => {
    while (next < items.length) {
      const i = next++
      results[i] = await work(items[i])
      progress?.(++done)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, runner))
  return results
}

// ---- Sorting into folders by your tab groups ----

export type FolderMove = { id: string; title: string; url: string; folder: string; parentId: string; from: string[] }

/**
 * Loose bookmarks (directly in the bookmarks bar, Other bookmarks, …) whose address matches one of your tab groups:
 * each would go into a folder named after the group, inside the top folder it is in now. Bookmarks you already put
 * in a folder are left where they are.
 */
export function planFolderMoves(bookmarks: readonly Bookmark[], groups: readonly CompiledGroup[]): FolderMove[] {
  return bookmarks.flatMap(b => {
    if (!b.loose || b.locked) return []
    const match = findMatch(groups as CompiledGroup[], b.url)
    const folder = match?.group.title.trim()
    return folder ? [{ id: b.id, title: b.title, url: b.url, folder, parentId: b.parentId, from: b.path }] : []
  })
}

// ---- What was removed, so it can be put back ----

export type RemovedBookmark = { title: string; url: string; path: string[]; parentId: string; index: number; removedAt: number }

/**
 * How many removed bookmarks are kept (about 250 bytes each in storage.local). One removal is never larger than
 * this (the worker refuses it), so a removal can never push its own bookmarks out of the list.
 */
export const REMOVED_LIMIT = 5000

export function normalizeRemoved(raw: unknown): RemovedBookmark[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap(r => {
    if (typeof r !== 'object' || r === null) return []
    const o = r as Record<string, unknown>
    if (typeof o.url !== 'string' || !o.url) return []
    return [{
      title: typeof o.title === 'string' ? o.title : '',
      url: o.url,
      path: Array.isArray(o.path) ? o.path.filter((p): p is string => typeof p === 'string') : [],
      parentId: typeof o.parentId === 'string' ? o.parentId : '',
      index: Number.isInteger(o.index) ? (o.index as number) : 0,
      removedAt: typeof o.removedAt === 'number' ? o.removedAt : 0,
    }]
  }).slice(0, REMOVED_LIMIT)
}

/** Newest first, capped */
export const addRemoved = (list: readonly RemovedBookmark[], added: readonly RemovedBookmark[]) => [...added, ...list].slice(0, REMOVED_LIMIT)

/** Identifies an entry of the removed list: two copies of one address removed in one press differ by their place */
export const removedKey = (r: Pick<RemovedBookmark, 'url' | 'removedAt' | 'parentId' | 'index'>) => `${r.removedAt}|${r.parentId}|${r.index}|${r.url}`

// ---- The organizer as data, for assistants (ext.bookmarksReport) ----

export type ReportBookmark = { id: string; title: string; url: string; path: string }

const shown = (b: Bookmark): ReportBookmark => ({ id: b.id, title: b.title, url: b.url, path: b.path.join(' / ') })

/** Duplicates (the oldest of each set stays), outermost empty folders, and loose bookmarks that match a tab group */
export function bookmarksReport(tree: readonly BookmarkNode[], groups: readonly CompiledGroup[]) {
  const { bookmarks } = flattenBookmarks(tree)
  return {
    bookmarks: bookmarks.length,
    duplicates: findDuplicateBookmarks(bookmarks).map(d => ({ keep: shown(d.keep), extras: d.extras.map(shown) })),
    emptyFolders: findEmptyFolders(tree).map(f => ({ id: f.id, title: f.title, path: f.path.join(' / ') })),
    sortSuggestions: planFolderMoves(bookmarks, groups).map(m => ({ id: m.id, title: m.title, url: m.url, folder: m.folder, from: m.from.join(' / ') })),
  }
}

/**
 * What a link check found, by the rules of the organizer page: `missing` (the site said 404 or 410) can only be told
 * with site access (`canTellMissing`); `unreachable` includes timeouts. Most sites failing at once is a warning about
 * this computer (offline, off the VPN), not a list to remove. `skipped` verdicts were not checked (out of time).
 */
export function linkReport(candidates: readonly Bookmark[], verdicts: readonly LinkVerdict[], canTellMissing: boolean) {
  const pick = (want: (v: LinkVerdict) => boolean) => candidates.flatMap((b, i) => (want(verdicts[i]) ? [{ ...shown(b), verdict: verdicts[i] }] : []))
  const offline = looksOffline(verdicts)
  const notChecked = verdicts.filter(v => v === 'skipped').length
  return {
    checked: verdicts.length - notChecked,
    notChecked,
    canTellMissing,
    missing: pick(v => v === 'missing'),
    unreachable: pick(v => v === 'unreachable' || v === 'timeout'),
    offline,
    ...(offline ? { warning: 'Most sites did not answer: this computer may be offline or off a VPN. Do not remove these bookmarks on this evidence.' } : {}),
    ...(!canTellMissing ? { note: 'Without site access ("Read page content") a page that is gone cannot be told from one that answers: only unreachable sites are listed.' } : {}),
  }
}
