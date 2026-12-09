/**
 * The inbox of hand-offs to assistants, in storage.local (per computer, like the rest of the bridge). Plain
 * functions: the bridge feature (popup, shortcut, `ext.inbox`) and the compass gestures add to it, the Assistants
 * page shows and empties it. Changes made in the worker go one at a time, so an item sent while an assistant takes
 * the list is neither lost nor given out twice.
 */
import { type InboxInput, type InboxItem, addItem, buildItem, normalizeInbox, readInbox, removeItems, sendableUrl } from '../../lib/inbox'
import { readSelection } from './selection'

export const INBOX_KEY = 'bridge:inbox'

export async function loadInbox(): Promise<InboxItem[]> {
  return normalizeInbox((await chrome.storage.local.get(INBOX_KEY))[INBOX_KEY])
}

let queue: Promise<unknown> = Promise.resolve()
function change<T>(fn: (list: InboxItem[]) => { list: InboxItem[]; result: T }): Promise<T> {
  const run = queue.then(async () => {
    const { list, result } = fn(await loadInbox())
    await chrome.storage.local.set({ [INBOX_KEY]: list })
    return result
  })
  queue = run.catch(() => {})
  return run
}

export async function addToInbox(input: InboxInput) {
  const item = buildItem(input, crypto.randomUUID(), Date.now())
  if (!item) throw new Error('Only web pages (http or https) can be sent to assistants')
  await change(list => ({ list: addItem(list, item), result: undefined }))
  return item
}

/**
 * Sends a tab: its title and address as the browser knows them (not as a message claims), with `text` when the
 * caller already has the selection (a gesture, the popup), or else the selection read from the tab when that is allowed.
 */
export async function sendTab(tab: chrome.tabs.Tab, options: { from: InboxInput['from']; note?: unknown; text?: unknown }) {
  const url = tab.url || tab.pendingUrl
  if (!sendableUrl(url)) throw new Error('Only web pages (http or https) can be sent to assistants')
  const text = typeof options.text === 'string' ? options.text : tab.id === undefined ? '' : await readSelection(tab.id).catch(() => '')
  return addToInbox({ title: tab.title, url, text, note: options.note, from: options.from })
}

/** `ext.inbox`: the oldest items first; with `take`, they are removed in the same step */
export const listInbox = (options: { take?: unknown; limit?: unknown } = {}) =>
  change(list => {
    const { items, rest, left } = readInbox(list, options)
    return { list: rest, result: { items, left, taken: options.take === true } }
  })

export const removeFromInbox = (ids: unknown) => change(list => {
  const { list: kept, removed } = removeItems(list, ids)
  return { list: kept, result: { removed, left: kept.length } }
})

export const clearInbox = () => change(() => ({ list: [], result: undefined }))
