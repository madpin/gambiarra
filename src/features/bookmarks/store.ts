/**
 * The bookmarks organizer's work, as plain functions: the organizer's page (through its feature's messages) and the
 * browser bridge (`ext.bookmarks*`, capability "bookmarks") both use them, the bridge even while the organizer is off.
 *
 * Nothing removed is lost: every bookmark removed here is written to a list in storage.local first (title, address,
 * folder, position), and can be put back. Empty folders are re-checked right before they are removed.
 */
import { loadGroups } from '../../core/store'
import {
  type BookmarkNode,
  type LinkVerdict,
  REMOVED_LIMIT,
  type RemovedBookmark,
  addRemoved,
  bookmarksReport,
  checkable,
  flattenBookmarks,
  inBatches,
  isRemovableEmptyFolder,
  linkReport,
  normalizeRemoved,
  removedKey,
  verdictFor,
} from '../../lib/bookmarks'
import { compileGroups } from '../../lib/match'

export const REMOVED_KEY = 'bookmarks:removed'

export async function loadRemoved(): Promise<RemovedBookmark[]> {
  return normalizeRemoved((await chrome.storage.local.get(REMOVED_KEY))[REMOVED_KEY])
}

// One queue for every change to the list, whoever asks (the page, the bridge)
let queue: Promise<unknown> = Promise.resolve()
function changeRemoved<T>(fn: (list: RemovedBookmark[]) => { list: RemovedBookmark[]; result: T }): Promise<T> {
  const run = queue.then(async () => {
    const { list, result } = fn(await loadRemoved())
    await chrome.storage.local.set({ [REMOVED_KEY]: list })
    return result
  })
  queue = run.catch(() => {})
  return run
}

export const forgetRemoved = () => changeRemoved(() => ({ list: [], result: undefined }))

/** Only the strings of a list (ids, keys) */
export const strings = (raw: unknown): string[] => (Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : [])

async function tree() {
  return (await chrome.bookmarks.getTree()) as BookmarkNode[]
}

/** Folder titles from the top down to `id` (for the removed list, and to find a similar place on restore) */
async function pathTo(id: string | undefined): Promise<string[]> {
  const path: string[] = []
  while (id) {
    const [node] = await chrome.bookmarks.get(id).catch(() => [] as chrome.bookmarks.BookmarkTreeNode[])
    if (!node?.parentId) break
    path.unshift(node.title)
    id = node.parentId
  }
  return path
}

/** Removes bookmarks (never folders), writing each to the removed list first. `keys`: what restore takes to put them back. */
export async function removeBookmarks(list: string[]) {
  // A larger removal would push its own first bookmarks out of the removed list, and they could not be put back
  if (list.length > REMOVED_LIMIT) throw new Error(`Remove at most ${REMOVED_LIMIT} bookmarks at a time, so that every one of them can be put back`)
  const now = Date.now()
  const records: RemovedBookmark[] = []
  const targets: string[] = []
  for (const id of list) {
    const [node] = await chrome.bookmarks.get(id).catch(() => [] as chrome.bookmarks.BookmarkTreeNode[])
    if (!node?.url || node.unmodifiable || !node.parentId) continue
    records.push({ title: node.title, url: node.url, path: await pathTo(node.parentId), parentId: node.parentId, index: node.index ?? 0, removedAt: now })
    targets.push(id)
  }
  await changeRemoved(saved => ({ list: addRemoved(saved, records), result: undefined }))
  const keys: string[] = []
  for (const [i, id] of targets.entries()) {
    await chrome.bookmarks.remove(id).then(() => keys.push(removedKey(records[i])), () => {})
  }
  return { removed: keys.length, keys }
}

export async function removeEmptyFolders(list: string[]) {
  const rootId = (await tree())[0]?.id ?? '0'
  let removed = 0
  for (const id of list) {
    const [node] = await chrome.bookmarks.getSubTree(id).catch(() => [] as chrome.bookmarks.BookmarkTreeNode[])
    // Re-checked here: a bookmark may have been added since the page looked
    if (!node || !isRemovableEmptyFolder(node as BookmarkNode, node.parentId, rootId)) continue
    await chrome.bookmarks.removeTree(id).then(() => removed++, () => {})
  }
  return { removed }
}

/** Puts removed bookmarks back where they were, or as close as still exists (else in Other bookmarks) */
export async function restore(keys: string[]) {
  const wanted = new Set(keys)
  const top = (await tree())[0]?.children ?? []
  const fallback = (top.find(c => (c as { folderType?: string }).folderType === 'other') ?? top[1] ?? top[0])?.id
  // Taken off the list first, in the queue: two restores of the same key at once (the page and an assistant) cannot
  // both get it and create the bookmark twice
  const entries = await changeRemoved(list => ({ list: list.filter(r => !wanted.has(removedKey(r))), result: list.filter(r => wanted.has(removedKey(r))) }))
  const failed: RemovedBookmark[] = []
  let restored = 0
  for (const r of entries) {
    const parent = await chrome.bookmarks.get(r.parentId).then(([n]) => (n && !n.url ? n.id : undefined), () => undefined)
    const parentId = parent ?? fallback
    if (!parentId) {
      failed.push(r)
      continue
    }
    const siblings = await chrome.bookmarks.getChildren(parentId).catch(() => [])
    const index = parent ? Math.min(r.index, siblings.length) : undefined
    await chrome.bookmarks.create({ parentId, index, title: r.title, url: r.url }).then(() => restored++, () => failed.push(r))
  }
  // What could not be put back stays on the list, to try again
  if (failed.length) await changeRemoved(list => ({ list: addRemoved(list, failed), result: undefined }))
  return { restored }
}

/** Moves loose bookmarks into a folder of that name inside the top folder they are in (made when missing) */
export async function moveToFolders(raw: unknown) {
  const moves = Array.isArray((raw as { moves?: unknown } | undefined)?.moves) ? ((raw as { moves: unknown[] }).moves) : []
  const folders = new Map<string, string>()
  let moved = 0
  for (const m of moves) {
    const id = typeof (m as { id?: unknown })?.id === 'string' ? (m as { id: string }).id : undefined
    const name = typeof (m as { folder?: unknown })?.folder === 'string' ? (m as { folder: string }).folder.trim().slice(0, 120) : ''
    if (!id || !name) continue
    const [node] = await chrome.bookmarks.get(id).catch(() => [] as chrome.bookmarks.BookmarkTreeNode[])
    if (!node?.url || !node.parentId || node.unmodifiable) continue
    const key = `${node.parentId}|${name}`
    let folderId = folders.get(key)
    if (!folderId) {
      const existing = (await chrome.bookmarks.getChildren(node.parentId)).find(c => !c.url && c.title === name)
      folderId = existing?.id ?? (await chrome.bookmarks.create({ parentId: node.parentId, title: name })).id
      folders.set(key, folderId)
    }
    await chrome.bookmarks.move(id, { parentId: folderId }).then(() => moved++, () => {})
  }
  return { moved }
}

// ---- Checking links ----

export const LINK_TIMEOUT_MS = 10_000
export const LINK_BATCH = 6

/**
 * Whether a page still answers. No cookies. `readable`: the extension may read the answer (site access to every
 * site), so a 404 can be told; without it the answer is opaque and only an unreachable site shows.
 */
export async function checkLink(url: string, readable: boolean): Promise<LinkVerdict> {
  const request = async (method: 'HEAD' | 'GET') => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), LINK_TIMEOUT_MS)
    try {
      return await fetch(url, { method, mode: readable ? 'cors' : 'no-cors', credentials: 'omit', cache: 'no-store', redirect: 'follow', signal: controller.signal })
    } finally {
      clearTimeout(timer)
    }
  }
  try {
    let response = await request('HEAD')
    if (response.status === 405 || response.status === 501) response = await request('GET')
    return verdictFor(response.status)
  } catch (error) {
    return (error as Error).name === 'AbortError' ? 'timeout' : 'unreachable'
  }
}

/** The bridge allows a call 120 s: links not started by then are reported as not checked */
export const LINK_BUDGET_MS = 90_000

/**
 * `ext.bookmarksReport`: what the organizer page shows, as data. With `checkLinks`, the links too: never asks for a
 * permission (only a click can), it uses site access when it is already there (the "Read page content" capability).
 */
export async function report(options?: unknown, access: { mayRead?: boolean } = {}) {
  const o = (typeof options === 'object' && options !== null ? options : {}) as { checkLinks?: unknown }
  const nodes = await tree()
  const result = bookmarksReport(nodes, compileGroups(await loadGroups()))
  if (o.checkLinks !== true) return result
  const candidates = flattenBookmarks(nodes).bookmarks.filter(b => !b.locked && checkable(b.url))
  // From the bridge, only when the calling assistant may read pages: the site access may be there for something else
  const readable = access.mayRead !== false && (await chrome.permissions.contains({ origins: ['<all_urls>'] }).catch(() => false))
  const deadline = Date.now() + LINK_BUDGET_MS
  const verdicts = await inBatches(candidates, LINK_BATCH, b => (Date.now() > deadline ? Promise.resolve<LinkVerdict>('skipped') : checkLink(b.url, readable)))
  return { ...result, deadLinks: linkReport(candidates, verdicts, readable) }
}
