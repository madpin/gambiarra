/**
 * Suggesting groups from the tabs that are open right now, by a few heuristics,
 * strongest signal first:
 *
 * 1. Tab groups made by hand in the browser that no group here describes yet
 *    (the user already grouped them: keep their name and color).
 * 2. Local addresses (localhost, private networks): one "Local network" group.
 * 3. A section of a site that holds many tabs (github.com/madpin/*).
 * 4. Sites with several tabs, across subdomains when there are some (*.google.com).
 *
 * Only tabs that no group catches are considered, each tab is claimed by one
 * suggestion at most, and every suggested pattern is valid.
 */
import { colors } from './colors'
import { compileGroups, findMatch, isValidPattern } from './match'
import { registrableDomain, suggestGroupTitle } from './suggest'
import { stripTabCount } from './tab-count'
import type { GroupColor, GroupConfiguration } from './types'

export type OpenTab = { url: string; groupId?: number }
export type BrowserGroup = { id: number; title?: string; color?: string }

export type GroupSuggestionKind = 'browser-group' | 'local' | 'section' | 'site'

export type GroupSuggestion = {
  id: string
  kind: GroupSuggestionKind
  title: string
  color: GroupColor
  patterns: string[]
  /** The open tabs it would catch */
  urls: string[]
  /** Why it is suggested, in a few words */
  reason: string
}

const MAX_SUGGESTIONS = 8
/** Tabs a site, or a section of it, needs before it is worth a group */
const MIN_SITE_TABS = 2
const MIN_SECTION_TABS = 3
/** First path segments that name a kind of page rather than a project or a person */
const GENERIC_SEGMENTS = new Set([
  'a', 'api', 'app', 'apps', 'article', 'articles', 'blog', 'browse', 'c', 'channel', 'd', 'dashboard', 'doc', 'docs', 'document',
  'en', 'explore', 'feed', 'g', 'home', 'i', 'in', 'issues', 'item', 'login', 'm', 'mail', 'news', 'p', 'page', 'pages', 'post',
  'posts', 'pr', 'product', 'products', 'pulls', 'q', 'r', 's', 'search', 'settings', 'shorts', 'spreadsheets', 'status', 't',
  'tag', 'tags', 'u', 'user', 'users', 'v', 'video', 'videos', 'w', 'watch', 'wiki', 'www',
])
const PRIVATE_IPV4 = /^(10\.\d+|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d+\.\d+$/

const isLocalHost = (hostname: string) => hostname === 'localhost' || hostname === '[::1]' || /^127\./.test(hostname) || PRIVATE_IPV4.test(hostname)
const capitalize = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1)
const site = (url: URL) => url.hostname.replace(/^www\./, '')

function parse(raw: string): URL | undefined {
  try {
    const url = new URL(raw)
    return /^https?:$/.test(url.protocol) ? url : undefined
  } catch {
    return undefined
  }
}

/** The fewest site patterns covering these addresses: *.domain when a domain spans several hosts */
export function sitePatterns(urls: URL[]): string[] {
  const hostsByDomain = new Map<string, Set<string>>()
  for (const url of urls) {
    if (isLocalHost(url.hostname)) continue
    // Keep www: a bare example.com does not catch www.example.com
    const domain = registrableDomain(site(url))
    hostsByDomain.set(domain, (hostsByDomain.get(domain) ?? new Set()).add(url.hostname))
  }
  return [...hostsByDomain].map(([domain, hosts]) => (hosts.size > 1 ? `*.${domain}` : [...hosts][0])).filter(isValidPattern)
}

/** Suggest groups for the open tabs that no group catches yet, best first */
export function suggestGroups(tabs: readonly OpenTab[], groups: readonly GroupConfiguration[], browserGroups: readonly BrowserGroup[] = []): GroupSuggestion[] {
  const compiled = compileGroups([...groups])
  let remaining = tabs.flatMap(tab => {
    const url = parse(tab.url)
    return url && !findMatch(compiled, tab.url) ? [{ ...tab, parsed: url }] : []
  })
  type Tab = (typeof remaining)[number]

  const suggestions: GroupSuggestion[] = []
  const used = new Set<string>(groups.map(g => g.color))
  const nextColor = (): GroupColor => {
    const free = colors.find(c => c !== 'grey' && !used.has(c)) ?? colors[(suggestions.length % (colors.length - 1)) + 1]
    used.add(free)
    return free
  }

  /** Claim every remaining tab the patterns catch; record the suggestion if it catches enough */
  const offer = (kind: GroupSuggestionKind, title: string, patterns: string[], reason: string, min: number, color?: GroupColor) => {
    const valid = [...new Set(patterns)].filter(isValidPattern)
    if (!valid.length) return
    const regexes = compileGroups([{ id: 'probe', title, color: 'blue', options: {} as never, matchers: valid }])
    const caught = remaining.filter(t => findMatch(regexes, t.url))
    if (caught.length < min) return
    remaining = remaining.filter(t => !caught.includes(t))
    suggestions.push({ id: `${kind}:${valid.join(' ')}`, kind, title, color: color ?? nextColor(), patterns: valid, urls: caught.map(t => t.url), reason })
  }

  // 1. Groups the user made by hand
  const configuredTitles = new Set(groups.map(g => g.title.trim().toLowerCase()))
  for (const group of browserGroups) {
    const title = stripTabCount(group.title ?? '').trim()
    if (title && configuredTitles.has(title.toLowerCase())) continue
    const members = remaining.filter(t => t.groupId === group.id)
    if (!members.length) continue
    const color = (colors as readonly string[]).includes(group.color ?? '') ? (group.color as GroupColor) : undefined
    if (color) used.add(color)
    const name = title || suggestGroupTitle(members[0].url) || 'New group'
    offer('browser-group', name, sitePatterns(members.map(t => t.parsed)), `A tab group you made by hand${title ? ` (“${title}”)` : ''}`, 1, color)
  }

  // 2. Local addresses
  const local = remaining.filter(t => isLocalHost(t.parsed.hostname))
  if (local.length) {
    const patterns = new Set<string>()
    for (const { parsed: { hostname } } of local) {
      if (hostname === 'localhost' || hostname === '[::1]') patterns.add(hostname)
      else if (/^127\./.test(hostname)) patterns.add('127.0.0.1')
      else if (hostname.startsWith('192.168.')) patterns.add('192.168.*')
      else if (hostname.startsWith('10.')) patterns.add('10.*')
      else patterns.add(`${hostname.split('.').slice(0, 2).join('.')}.*`)
    }
    offer('local', 'Local network', [...patterns], 'Pages on this computer or your network', 1, 'grey')
  }

  // 3. Busy sections of a site
  const bySection = new Map<string, Tab[]>()
  for (const tab of remaining) {
    const [segment] = tab.parsed.pathname.split('/').filter(Boolean)
    if (!segment || segment.length < 3 || GENERIC_SEGMENTS.has(segment.toLowerCase()) || !/^[\w.@~-]+$/.test(segment)) continue
    const key = `${tab.parsed.hostname}${tab.parsed.port ? `:${tab.parsed.port}` : ''}/${segment}`
    bySection.set(key, [...(bySection.get(key) ?? []), tab])
  }
  const bySiteCount = new Map<string, number>()
  for (const { parsed: { hostname } } of remaining) bySiteCount.set(hostname, (bySiteCount.get(hostname) ?? 0) + 1)
  for (const [key, members] of [...bySection].sort((a, b) => b[1].length - a[1].length)) {
    // Only when the site has other tabs too: otherwise the whole site is the better group
    if (members.length < MIN_SECTION_TABS || members.length === bySiteCount.get(members[0].parsed.hostname)) continue
    const segment = key.split('/')[1].replace(/^@/, '')
    offer('section', capitalize(segment), [`${key}/*`], `${members.length} tabs under ${key}`, MIN_SECTION_TABS)
  }

  // 4. Sites with several tabs
  const byDomain = new Map<string, Tab[]>()
  for (const tab of remaining) {
    const domain = registrableDomain(site(tab.parsed))
    byDomain.set(domain, [...(byDomain.get(domain) ?? []), tab])
  }
  for (const [domain, members] of [...byDomain].sort((a, b) => b[1].length - a[1].length)) {
    if (members.length < MIN_SITE_TABS) continue
    const patterns = sitePatterns(members.map(t => t.parsed))
    const hosts = new Set(members.map(t => site(t.parsed)))
    offer('site', suggestGroupTitle(members[0].url) || domain, patterns, hosts.size > 1 ? `${members.length} tabs across ${hosts.size} parts of ${domain}` : `${members.length} tabs on ${[...hosts][0]}`, MIN_SITE_TABS)
  }

  const order: GroupSuggestionKind[] = ['browser-group', 'local', 'section', 'site']
  return suggestions
    .sort((a, b) => (a.kind === 'browser-group') === (b.kind === 'browser-group') ? b.urls.length - a.urls.length || order.indexOf(a.kind) - order.indexOf(b.kind) : a.kind === 'browser-group' ? -1 : 1)
    .slice(0, MAX_SUGGESTIONS)
}
