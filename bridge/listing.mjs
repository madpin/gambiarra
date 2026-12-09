/**
 * Pure helpers for the `gambiarra` commands that the command line builds out of plain calls (`tabs`, `find`,
 * `screenshot`): filtering, merging and printing. No I/O, so they are unit tested (src/lib/__tests__/listing.test.ts).
 */

/** At most `n` characters, with … when cut */
export const clip = (text, n) => {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim()
  return s.length > n ? `${s.slice(0, Math.max(1, n - 1))}…` : s
}

/** An address as short as it can be and still be recognised: no https://, no www., cut in the middle when long */
export function shortUrl(url, n = 80) {
  const s = String(url ?? '').replace(/^https?:\/\/(www\.)?/, '')
  if (s.length <= n) return s
  const head = Math.ceil((n - 1) * 0.65)
  return `${s.slice(0, head)}…${s.slice(s.length - (n - 1 - head))}`
}

/** Every word of the search is in the title or the address (any case) */
export function matches(item, search) {
  const words = String(search ?? '').toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const hay = `${item.title ?? ''} ${item.url ?? item.pendingUrl ?? ''}`.toLowerCase()
  return words.every(w => hay.includes(w))
}

/** The same page, for deduplication: no fragment, host in lower case, no trailing slash */
export function addressKey(url) {
  try {
    const u = new URL(url)
    u.hash = ''
    return u.href.replace(/\/$/, '')
  } catch {
    return String(url ?? '')
  }
}

/**
 * Tabs as compact records, with their group's title
 * @param {any[]} tabs
 * @param {any[]} [groups]
 * @returns {{ id: number, windowId: number, active: boolean, pinned: boolean, group: string | null, title: string, url: string }[]}
 */
export function compactTabs(tabs, groups = []) {
  const titles = new Map(groups.map(g => [g.id, g.title || `(${g.color} group)`]))
  return tabs.map(t => ({
    id: t.id,
    windowId: t.windowId,
    active: !!t.active,
    pinned: !!t.pinned,
    group: t.groupId !== undefined && t.groupId !== -1 ? (titles.get(t.groupId) ?? `group ${t.groupId}`) : null,
    title: t.title ?? '',
    url: t.url || t.pendingUrl || '',
  }))
}

/** One line per tab, grouped by window: `  123 * pinned [Docs] Title — example.com/page` */
export function renderTabs(tabs, { focusedWindowId, search } = {}) {
  if (!tabs.length) return search ? `No open tab matches "${search}".` : 'No tabs.'
  const windows = new Map()
  for (const t of tabs) windows.set(t.windowId, [...(windows.get(t.windowId) ?? []), t])
  const out = []
  for (const [windowId, list] of windows) {
    if (out.length) out.push('')
    out.push(`Window ${windowId}${windowId === focusedWindowId ? ' (focused)' : ''}: ${list.length} tab${list.length === 1 ? '' : 's'}`)
    for (const t of list) {
      const marks = [t.active ? '*' : ' ', t.pinned && 'pinned', t.group && `[${clip(t.group, 24)}]`].filter(Boolean).join(' ')
      out.push(`${String(t.id).padStart(7)} ${marks} ${clip(t.title || '(no title)', 70)} — ${shortUrl(t.url)}`)
    }
  }
  out.push('', '* = the tab shown in its window')
  return out.join('\n')
}

/**
 * One search over several sources. `sources` is `{ tabs, bookmarks, history }`, each `{ items }`, `{ skipped }` or
 * `{ error }`. Results keep each source's order; an address found in an earlier source (open tabs first) is not
 * repeated in a later one; each source gives at most `limit`.
 * @param {Record<string, { items?: any[], skipped?: boolean, error?: string } | undefined>} sources
 * @param {number} [limit]
 * @returns {{ status: Record<string, string>, results: Record<string, any[]> }}
 */
export function mergeFind(sources, limit = 10) {
  const seen = new Set()
  const results = {}
  const status = {}
  for (const name of ['tabs', 'bookmarks', 'history']) {
    const s = sources[name]
    if (!s) continue
    if (s.skipped) {
      status[name] = 'skipped (capability off)'
      continue
    }
    if (s.error) {
      status[name] = `failed: ${clip(s.error, 160)}`
      continue
    }
    const list = []
    let found = 0
    for (const item of s.items ?? []) {
      if (!item.url) continue
      const key = addressKey(item.url)
      if (seen.has(key)) continue
      seen.add(key)
      found++
      if (list.length < limit) list.push(item)
    }
    results[name] = list
    status[name] = found > list.length ? `${found} found, showing ${list.length}` : `${found} found`
  }
  return { status, results }
}

const day = t => (t ? new Date(t).toISOString().slice(0, 10) : '')

export function renderFind(query, { status, results }) {
  const out = []
  const label = { tabs: 'Open tabs', bookmarks: 'Bookmarks', history: 'History (last 90 days)' }
  for (const name of ['tabs', 'bookmarks', 'history']) {
    if (!status[name]) continue
    if (out.length) out.push('')
    out.push(`${label[name]}: ${status[name]}`)
    for (const r of results[name] ?? []) {
      const extra = name === 'tabs' ? `tab ${r.id}${r.active ? ' *' : ''}` : name === 'history' ? [day(r.lastVisitTime), r.visitCount > 1 && `${r.visitCount} visits`].filter(Boolean).join(', ') : ''
      out.push(`  ${clip(r.title || '(no title)', 70)} — ${shortUrl(r.url)}${extra ? `  (${extra})` : ''}`)
    }
  }
  return out.length ? out.join('\n') : `Nothing found for "${query}".`
}

/** The bytes of a `data:image/png;base64,…` address */
export function decodeDataUrl(dataUrl) {
  const m = /^data:([\w/+.-]+);base64,(.*)$/s.exec(String(dataUrl ?? ''))
  if (!m) throw new Error('not a base64 data address')
  return { type: m[1], bytes: Buffer.from(m[2], 'base64') }
}

/** `gambiarra capabilities`: what this client may do, as lines a person or an assistant can read */
export function renderCapabilities(r) {
  const on = r.capabilities.filter(c => c.on)
  const off = r.capabilities.filter(c => !c.on)
  const lines = [`As "${r.client}" you may use: ${on.length ? on.map(c => `${c.title} [${c.id}]`).join(', ') : 'nothing but status and capabilities'}.`]
  if (off.length) lines.push(`Not for you now: ${off.map(c => `${c.title} [${c.id}]`).join(', ')}.`)
  if (r.limitedByRule) lines.push('The user set a limit for this client (or for every client without a rule of its own): ask them before relying on more.')
  if (r.confirmInBrowser) lines.push('Destructive calls are confirmed by the user in the browser (--confirm alone opens that question too).')
  if (r.recipes !== undefined) lines.push(`Recipes: ${r.recipes} (gambiarra recipes).`)
  return lines.join('\n')
}
