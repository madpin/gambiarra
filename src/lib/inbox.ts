/**
 * The inbox: pages, and text selected on them, that the user hands to code assistants (the popup's "Send to
 * assistants", a compass gesture, a shortcut). An assistant reads it with `gambiarra inbox`, and `--take` empties
 * what it read. Pure logic, unit tested; the worker keeps the list in storage.local (features/bridge/inbox.ts).
 *
 * Also the limits of `gambiarra selection` (the text selected in a tab), which shares the way text is capped.
 */

export const INBOX_LIMIT = 200
/** Characters of selected text kept, for the inbox and for `gambiarra selection` */
export const TEXT_LIMIT = 20_000
export const NOTE_LIMIT = 2_000
const TITLE_LIMIT = 300
const URL_LIMIT = 2_048

export const inboxSources = ['popup', 'gesture', 'shortcut'] as const
export type InboxSource = (typeof inboxSources)[number]

export type InboxItem = {
  id: string
  /** When it was sent (ms) */
  at: number
  /** `selection`: it carries text the user had selected on the page */
  kind: 'page' | 'selection'
  title: string
  url: string
  text?: string
  /** The text was longer than TEXT_LIMIT and was cut */
  truncated?: boolean
  note?: string
  from: InboxSource
}

/** Text cut to a length, and whether it was cut */
export function capText(raw: unknown, limit = TEXT_LIMIT): { text: string; truncated: boolean } {
  const text = typeof raw === 'string' ? raw : ''
  return text.length > limit ? { text: text.slice(0, limit), truncated: true } : { text, truncated: false }
}

/** Selected text as it is kept: line ends made plain, blank runs squeezed, trimmed */
export function cleanSelection(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw.replace(/\r\n?/g, '\n').replace(/[ \t ]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** The first non-empty selection, the top frame's first (`frames` as scripting.executeScript returns them) */
export function pickSelection(frames: readonly { frameId?: number; result?: unknown }[]): string {
  const sorted = [...frames].sort((a, b) => (a.frameId === 0 ? -1 : b.frameId === 0 ? 1 : 0))
  for (const f of sorted) {
    const text = cleanSelection(f.result)
    if (text) return text
  }
  return ''
}

/** Only web pages can be handed over: an assistant could not open anything else anyway */
export const sendableUrl = (url: unknown): url is string => typeof url === 'string' && /^https?:\/\//i.test(url) && url.length <= URL_LIMIT

const str = (v: unknown, limit: number) => (typeof v === 'string' ? v.trim().slice(0, limit) : '')

export type InboxInput = { title?: unknown; url?: unknown; text?: unknown; note?: unknown; from?: unknown }

/** A new item from what a page or the popup sent, or undefined when it is not a web page */
export function buildItem(input: InboxInput, id: string, now: number): InboxItem | undefined {
  if (!sendableUrl(input.url)) return undefined
  const { text, truncated } = capText(cleanSelection(input.text))
  const note = str(input.note, NOTE_LIMIT)
  const from = inboxSources.includes(input.from as InboxSource) ? (input.from as InboxSource) : 'popup'
  return {
    id,
    at: now,
    kind: text ? 'selection' : 'page',
    title: str(input.title, TITLE_LIMIT) || input.url,
    url: input.url,
    ...(text ? { text } : {}),
    ...(truncated ? { truncated: true } : {}),
    ...(note ? { note } : {}),
    from,
  }
}

function normalizeItem(raw: unknown): InboxItem | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'string' || !r.id || typeof r.at !== 'number' || !Number.isFinite(r.at)) return undefined
  const item = buildItem(r, r.id, r.at)
  if (item && r.truncated === true && item.text) item.truncated = true
  return item
}

/** The stored list, oldest first, without anything that is not a valid item, and at most INBOX_LIMIT */
export function normalizeInbox(raw: unknown): InboxItem[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const items: InboxItem[] = []
  for (const r of raw) {
    const item = normalizeItem(r)
    if (!item || seen.has(item.id)) continue
    seen.add(item.id)
    items.push(item)
  }
  return items.slice(-INBOX_LIMIT)
}

/** Newest last; the oldest go when there are more than INBOX_LIMIT */
export const addItem = (list: readonly InboxItem[], item: InboxItem): InboxItem[] => [...list, item].slice(-INBOX_LIMIT)

export const clampLimit = (raw: unknown) => {
  const n = Math.floor(Number(raw))
  return Number.isFinite(n) && n > 0 ? Math.min(n, INBOX_LIMIT) : INBOX_LIMIT
}

/** The oldest `limit` items, and with `take` the list without them (an assistant consumes its queue) */
export function readInbox(list: readonly InboxItem[], options: { take?: unknown; limit?: unknown } = {}) {
  const items = list.slice(0, clampLimit(options.limit))
  const rest = options.take === true ? list.slice(items.length) : [...list]
  /** `left`: the items after these, still in the inbox */
  return { items, rest, left: list.length - items.length }
}

/** The list without these ids, and how many went */
export function removeItems(list: readonly InboxItem[], ids: unknown): { list: InboxItem[]; removed: number } {
  const wanted = new Set((Array.isArray(ids) ? ids : [ids]).filter((id): id is string => typeof id === 'string'))
  const kept = list.filter(i => !wanted.has(i.id))
  return { list: kept, removed: list.length - kept.length }
}
