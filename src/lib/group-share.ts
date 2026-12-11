/**
 * Sharing a tab group with other people, without a server: the group (its name, color and the addresses of its tabs)
 * is compressed into the `#` part of a link to Gambiarra's GitHub page. The part after `#` never leaves the browser,
 * so GitHub never sees it. Someone with Gambiarra (and Share tab groups on) who opens the link gets a page that shows
 * the group and opens it on a click; anyone else lands on the README, where the download is, and the message carries a
 * plain list of the links as well.
 *
 * What comes in is untrusted (anyone can write such a link): only web addresses, a known color, a capped number of
 * tabs and capped lengths survive `decodeShared`, and nothing is opened without the user's click.
 *
 * Pure (no browser APIs but CompressionStream, which Node has too), unit tested.
 */
import { cleanUrl } from './closing'
import { TAB_GROUP_COLORS } from './sessions'

export type ShareColor = (typeof TAB_GROUP_COLORS)[number]
export type SharedTab = { url: string; title: string }
export type SharedGroup = { title: string; color: ShareColor; tabs: SharedTab[] }

/** Where share links point: the project's page, which also offers the download to people without Gambiarra */
export const SHARE_PAGE = 'https://github.com/madpin/gambiarra'
/** The end-to-end tests serve their own page (any port): `http://127.0.0.1:<port>/gambiarra-share` */
export const TEST_SHARE_PAGE = { host: '127.0.0.1', path: '/gambiarra-share' }
/** What follows `#` in a share link, before the encoded group (the `v1.` is the format, so it can change later) */
export const SHARE_PREFIX = 'share=v1.'

/** In storage.session: the code of the share link that was just opened, for the share page to show */
export const RECEIVED_KEY = 'groupShare:received'

export const MAX_SHARED_TABS = 100
const MAX_TITLE = 200
const MAX_URL = 2048
/** A link this long is no longer something anyone pastes; also the cap on what a link may unpack to */
const MAX_ENCODED = 64 * 1024
const MAX_DECODED = 256 * 1024

const isWeb = (url: string) => /^https?:\/\//i.test(url)
const oneLine = (text: string, max: number) => text.replace(/\s+/g, ' ').trim().slice(0, max)

function toBase64Url(bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(text: string) {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(binary, c => c.charCodeAt(0))
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream, limit = Infinity) {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(stream).getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > limit) {
      await reader.cancel()
      throw new Error('too large')
    }
    chunks.push(value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const c of chunks) (out.set(c, at), (at += c.length))
  return out
}

/** The tabs worth sharing: web pages only, tracking parameters removed, the same page once, capped */
export function shareableGroup(input: { title?: string; color?: string; tabs: readonly { url?: string; pendingUrl?: string; title?: string }[] }): SharedGroup {
  const seen = new Set<string>()
  const tabs: SharedTab[] = []
  for (const t of input.tabs) {
    const raw = t.url || t.pendingUrl || ''
    if (!isWeb(raw) || raw.length > MAX_URL) continue
    const url = cleanUrl(raw)
    if (seen.has(url)) continue
    seen.add(url)
    tabs.push({ url, title: oneLine(t.title ?? '', MAX_TITLE) })
    if (tabs.length >= MAX_SHARED_TABS) break
  }
  const color = (TAB_GROUP_COLORS as readonly string[]).includes(input.color ?? '') ? (input.color as ShareColor) : 'grey'
  return { title: oneLine(input.title ?? '', MAX_TITLE), color, tabs }
}

/** The group as the text after `share=v1.`: compact JSON, deflated, base64url */
export async function encodeShared(group: SharedGroup): Promise<string> {
  // Titles equal to the address add nothing; arrays keep the JSON short
  const json = JSON.stringify({ t: group.title, c: group.color, u: group.tabs.map(t => (t.title && t.title !== t.url ? [t.url, t.title] : [t.url])) })
  return toBase64Url(await pipe(new TextEncoder().encode(json), new CompressionStream('deflate-raw')))
}

/** Reads what someone sent, keeping only what is safe to show and open. Undefined when it is not a share at all. */
export async function decodeShared(code: string): Promise<SharedGroup | undefined> {
  if (!code || code.length > MAX_ENCODED || !/^[\w-]+$/.test(code)) return undefined
  let raw: unknown
  try {
    const bytes = await pipe(fromBase64Url(code), new DecompressionStream('deflate-raw'), MAX_DECODED)
    raw = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    return undefined
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined
  const r = raw as Record<string, unknown>
  if (!Array.isArray(r.u)) return undefined
  const tabs = r.u.flatMap(entry => {
    if (!Array.isArray(entry) || typeof entry[0] !== 'string') return []
    const url = entry[0]
    if (!isWeb(url) || url.length > MAX_URL) return []
    try {
      new URL(url)
    } catch {
      return []
    }
    return [{ url, title: typeof entry[1] === 'string' ? oneLine(entry[1], MAX_TITLE) : '' }]
  })
  return shareableGroup({ title: typeof r.t === 'string' ? r.t : '', color: typeof r.c === 'string' ? r.c : 'grey', tabs })
}

export const shareLink = (code: string, page = SHARE_PAGE) => `${page}#${SHARE_PREFIX}${code}`

/** The page a share link points to, as host and path: the webNavigation filter is built from it */
export function sharePageParts(test: boolean) {
  if (test) return TEST_SHARE_PAGE
  const page = new URL(SHARE_PAGE)
  return { host: page.host, path: page.pathname }
}

/** The code inside a share link, wherever it is in the text (a whole pasted email works) */
export function findShareCode(text: string): string | undefined {
  const at = text.indexOf(SHARE_PREFIX)
  if (at < 0) return undefined
  return /^[\w-]+/.exec(text.slice(at + SHARE_PREFIX.length))?.[0]
}

/**
 * What was pasted: a share link (anywhere in the text), or else any list of web links, from someone without Gambiarra
 * (one per line, Markdown, an email: each address once, in order).
 */
export async function readPasted(text: string): Promise<SharedGroup | undefined> {
  const code = findShareCode(text)
  const shared = code ? await decodeShared(code) : undefined
  if (shared?.tabs.length) return shared
  // No share link, or one a mail app wrapped or cut short: the plain list in the same message still works
  const urls = text.match(/https?:\/\/[^\s<>()[\]"'`]+/gi) ?? []
  const tabs = urls.filter(u => !u.includes(`#${SHARE_PREFIX}`)).map(u => ({ url: u.replace(/[.,;:!?]+$/, '') }))
  const group = shareableGroup({ title: '', color: 'grey', tabs })
  return group.tabs.length ? group : undefined
}

const host = (url: string) => {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** The sites of a group, the busiest first: "github.com, docs.google.com and 3 more" */
export function describeSites(group: SharedGroup, shown = 3) {
  const counts = new Map<string, number>()
  for (const t of group.tabs) counts.set(host(t.url), (counts.get(host(t.url)) ?? 0) + 1)
  const hosts = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([h]) => h)
  if (hosts.length <= shown) return hosts.join(', ')
  return `${hosts.slice(0, shown).join(', ')} and ${hosts.length - shown} more`
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const groupName = (group: SharedGroup) => group.title || 'Shared tabs'

/** Recipients typed in one box: separated by commas, semicolons, spaces or lines; "Name <a@b.c>" works too */
export function parseRecipients(text: string): { emails: string[]; invalid: string[] } {
  const emails: string[] = []
  const invalid: string[] = []
  for (const part of text.split(/[,;\n]+/)) {
    const angled = /<([^<>]+)>/.exec(part)
    const words = angled ? [angled[1]] : part.split(/\s+/)
    for (const word of words.map(w => w.trim()).filter(Boolean)) {
      if (/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(word)) {
        if (!emails.some(e => e.toLowerCase() === word.toLowerCase())) emails.push(word)
      } else invalid.push(word)
    }
  }
  return { emails, invalid }
}

/** The message: a plain list of the links (for everyone), then the link that opens them all as a group (for Gambiarra) */
export function shareMessage(group: SharedGroup, link: string, { note = '', titles = true }: { note?: string; titles?: boolean } = {}) {
  const subject = `Tab group: ${groupName(group)} (${plural(group.tabs.length, 'tab')})`
  const list = group.tabs.map((t, i) => (titles && t.title ? `${i + 1}. ${t.title}\n   ${t.url}` : `${i + 1}. ${t.url}`)).join('\n')
  const body = [
    note.trim(),
    `“${groupName(group)}”, ${plural(group.tabs.length, 'tab')}:`,
    list,
    `Open them all as a tab group with Gambiarra (Share tab groups on), or paste this link into its Share page:\n${link}`,
  ].filter(Boolean).join('\n\n')
  return { subject, body }
}

/** Some mail apps cut mailto: links longer than about 2000 characters */
export const MAILTO_LIMIT = 2000

const mailto = (to: string[], subject: string, body: string) =>
  `mailto:${to.map(encodeURIComponent).join(',')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`

/**
 * An email to the recipients, as a mailto: link short enough for every mail app. The full message first; without the
 * page titles if that is too long; and if even that is, a body asking to paste the message (`complete: false`: the caller
 * puts the full message on the clipboard).
 */
export function composeEmail(group: SharedGroup, link: string, to: string[], { note = '', limit = MAILTO_LIMIT }: { note?: string; limit?: number } = {}) {
  const full = shareMessage(group, link, { note })
  for (const titles of [true, false]) {
    const m = titles ? full : shareMessage(group, link, { note, titles })
    const url = mailto(to, m.subject, m.body)
    if (url.length <= limit) return { url, complete: true, message: full }
  }
  return { url: mailto(to, full.subject, '(The message is on your clipboard: paste it here.)'), complete: false, message: full }
}
