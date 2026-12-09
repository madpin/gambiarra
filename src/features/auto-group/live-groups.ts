/**
 * Remembers which live browser tab group belongs to which configuration, and
 * what title/color we last applied. That is what lets us tell "the user renamed
 * this group" apart from "the browser reports something unrelated changed".
 *
 * Tab group IDs only live for a browser session, so this sits in session
 * storage and can always be rebuilt by matching title and color.
 */
const KEY = 'autoGroup:live'

export type LiveEntry = { configId: string; title: string; color: string }
type LiveMap = Record<number, LiveEntry>

let cache: Promise<LiveMap> | undefined

function load() {
  cache ??= chrome.storage.session
    .get(KEY)
    .then(stored => (stored[KEY] ?? {}) as LiveMap)
    .catch(() => ({}) as LiveMap)
  return cache
}

export async function getLive(groupId: number) {
  return (await load())[groupId]
}

export async function allLive() {
  return load()
}

export async function remember(groupId: number, entry: LiveEntry) {
  const map = await load()
  map[groupId] = entry
  await chrome.storage.session.set({ [KEY]: map })
}

export async function forget(groupId: number) {
  const map = await load()
  if (!(groupId in map)) return
  delete map[groupId]
  await chrome.storage.session.set({ [KEY]: map })
}

export async function clearLive() {
  cache = Promise.resolve({})
  await chrome.storage.session.remove(KEY)
}
