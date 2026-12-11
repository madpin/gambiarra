/**
 * Suggesting groups from the tabs that are open right now. Groups match addresses only, so titles help decide what
 * belongs together and what to call it, but every suggestion is URL patterns.
 *
 * First, tab groups made by hand in the browser that no group here describes yet (keeping their name and color).
 * Then every other idea competes on one score, and the best are taken in turn, each claiming only tabs no better idea
 * claimed. The ideas:
 *
 * - project:   a code repository (github.com/owner/repo), a Jira project (GAM-12, GAM-40), or a word that names a
 *              project across sites: in a repository's name, a dev server's title, a doc's title, a docs site's path
 * - term:      a meaningful word shared by tabs of different sites, in their addresses or titles
 * - host-word: a word inside host names across sites: staging.foo.com and app-staging.bar.io
 * - local:     pages on this computer or your network
 * - section:   a busy part of a site (github.com/madpin/*)
 * - site:      a site with several tabs, across its subdomains (*.google.com)
 *
 * The number of different sites is what lifts a word above the rest. Whole sites and local pages are tried last, for
 * the tabs the specific ideas left: a site's busy section first, then the site for the rest.
 * A tab that belongs only because of its title gets a pattern for that page (it will not catch the next one), so
 * those are capped and said in the reason. Only tabs no group catches are considered; every pattern is valid.
 */
import { colors } from './colors'
import { compileGroups, findMatch, isValidPattern } from './match'
import { registrableDomain, suggestGroupTitle } from './suggest'
import { stripTabCount } from './tab-count'
import { hostWordPattern, hostWords, isAsciiWord, issueKeys, keyPattern, repoOf, siteName, titleWords, urlWords, wordPattern } from './tab-terms'
import type { GroupColor, GroupConfiguration } from './types'

export type OpenTab = { url: string; title?: string; groupId?: number }
export type BrowserGroup = { id: number; title?: string; color?: string }

export type GroupSuggestionKind = 'browser-group' | 'project' | 'term' | 'host-word' | 'local' | 'section' | 'site'

export type GroupSuggestion = {
  id: string
  kind: GroupSuggestionKind
  title: string
  color: GroupColor
  patterns: string[]
  /** The open tabs it would catch */
  urls: string[]
  /** Their titles, for showing what is in it */
  titles: string[]
  /** Why it is suggested, in a few words */
  reason: string
}

const MAX_SUGGESTIONS = 8
/** Ideas kept (by score) before their patterns are compiled: suggestions are recomputed as the user types */
const MAX_CANDIDATES = 30
/** Tabs that belong only by their title, per suggestion: each needs a pattern of its own */
const MAX_TITLE_ONLY = 5
const MIN_SITE_TABS = 2
const MIN_SECTION_TABS = 3
/** A word found in more of the tabs than this says nothing (it filters stopwords of any language) */
const GENERIC_SHARE = 0.4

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
/** What counts as "a different site": the registrable domain, or the host and port of a local page */
const siteKey = (url: URL) => (isLocalHost(url.hostname) ? url.host : registrableDomain(site(url)))
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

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

/**
 * A pattern for one page, for a tab that belongs by its title: the address without /edit or /view and anything after
 * (docs.google.com/document/d/<id>*), or the host and port of a local dev server. The front page of a site has none:
 * that pattern would take the whole site.
 */
export function pagePattern(url: URL): string | undefined {
  const path = url.pathname.replace(/\/(edit|view|preview|comments)\/?$/i, '').replace(/\/+$/, '')
  if (!path) return isLocalHost(url.hostname) ? url.host : undefined
  const pattern = `${url.host}${path}*`
  return isValidPattern(pattern) ? pattern : undefined
}

type Tab = OpenTab & { parsed: URL; site: string; own: string; words: Set<string>; spelled: Map<string, string>; inUrl: Set<string>; host: Set<string> }

type Candidate = {
  kind: Exclude<GroupSuggestionKind, 'browser-group'>
  title: string
  patterns: string[]
  /** Written from the tabs it ends up with (a better idea may have taken some) */
  reason: (caught: Tab[]) => string
  score: number
  min: number
  color?: GroupColor
}

/** How strong a cluster is: its tabs, lifted by how many different sites they come from */
const strength = (tabs: number, sites: number) => tabs * (1 + 0.6 * (sites - 1))

/** Names the evidence: "on GitHub, localhost:5173 and 2 more sites" */
function sitesText(tabs: Tab[]) {
  const names = [...new Set(tabs.map(t => (isLocalHost(t.parsed.hostname) ? t.parsed.host : capitalize(t.own))))]
  if (names.length <= 3) return names.join(', ').replace(/, ([^,]*)$/, ' and $1')
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more sites`
}

/** Suggest groups for the open tabs that no group catches yet, best first */
export function suggestGroups(tabs: readonly OpenTab[], groups: readonly GroupConfiguration[], browserGroups: readonly BrowserGroup[] = []): GroupSuggestion[] {
  const compiled = compileGroups([...groups])
  let remaining: Tab[] = tabs.flatMap(tab => {
    const url = parse(tab.url)
    if (!url || findMatch(compiled, tab.url)) return []
    const own = siteName(url.hostname)
    const spelled = titleWords(tab.title, own)
    const inUrl = urlWords(url, own)
    return [{ ...tab, parsed: url, site: siteKey(url), own, spelled, inUrl, words: new Set([...spelled.keys(), ...inUrl]), host: hostWords(url.hostname) }]
  })

  const suggestions: GroupSuggestion[] = []
  const used = new Set<string>(groups.map(g => g.color))
  const nextColor = (): GroupColor => {
    const free = colors.find(c => c !== 'grey' && !used.has(c)) ?? colors[(suggestions.length % (colors.length - 1)) + 1]
    used.add(free)
    return free
  }
  const taken = new Set(groups.map(g => g.title.trim().toLowerCase()))

  /** Claim every remaining tab the patterns catch; record the suggestion if it catches enough */
  const offer = (kind: GroupSuggestionKind, title: string, patterns: string[], reason: string | ((caught: Tab[]) => string), min: number, color?: GroupColor) => {
    const valid = [...new Set(patterns)].filter(isValidPattern)
    if (!valid.length) return false
    const regexes = compileGroups([{ id: 'probe', title, color: 'blue', options: {} as never, matchers: valid }])
    const caught = remaining.filter(t => findMatch(regexes, t.url))
    if (caught.length < min) return false
    remaining = remaining.filter(t => !caught.includes(t))
    taken.add(title.toLowerCase())
    suggestions.push({
      id: `${kind}:${valid.join(' ')}`, kind, title, color: color ?? nextColor(), patterns: valid,
      urls: caught.map(t => t.url), titles: caught.map(t => t.title ?? t.url), reason: typeof reason === 'string' ? reason : reason(caught),
    })
    return true
  }

  // 1. Groups the user made by hand
  for (const group of browserGroups) {
    const title = stripTabCount(group.title ?? '').trim()
    if (title && taken.has(title.toLowerCase())) continue
    const members = remaining.filter(t => t.groupId === group.id)
    if (!members.length) continue
    const color = (colors as readonly string[]).includes(group.color ?? '') ? (group.color as GroupColor) : undefined
    if (color) used.add(color)
    const name = title || suggestGroupTitle(members[0].url) || 'New group'
    offer('browser-group', name, sitePatterns(members.map(t => t.parsed)), `A tab group you made by hand${title ? ` (“${title}”)` : ''}`, 1, color)
  }

  // 2. Every other idea, scored
  const candidates: Candidate[] = []
  const all = remaining
  const generic = all.length >= 5 ? Math.max(2, Math.floor(all.length * GENERIC_SHARE)) : Infinity

  // Repositories: what their name is, and how they are written
  const repos = new Map<string, { repo: string; owner: string; host: string; tabs: Tab[] }>()
  for (const tab of all) {
    const r = repoOf(tab.parsed)
    if (!r) continue
    const key = `${r.host}/${r.owner}/${r.repo}`.toLowerCase()
    const entry = repos.get(key) ?? { ...r, tabs: [] }
    entry.tabs.push(tab)
    repos.set(key, entry)
  }
  const repoNames = new Map<string, string>()
  for (const r of repos.values()) repoNames.set(r.repo.toLowerCase(), r.repo)

  // Words shared across sites (titles and addresses), the strongest kind of "these belong together"
  const byWord = new Map<string, Tab[]>()
  for (const tab of all) for (const word of tab.words) byWord.set(word, [...(byWord.get(word) ?? []), tab])
  for (const [word, members] of byWord) {
    const sites = new Set(members.map(t => t.site)).size
    if (members.length < 2 || sites < 2 || members.length > generic) continue
    const project = repoNames.has(word)
    const inUrl = members.filter(t => t.inUrl.has(word) || (project && repoOf(t.parsed)?.repo.toLowerCase() === word))
    const regex = isAsciiWord(word) && inUrl.length > 0 ? wordPattern(word) : undefined
    const probe = regex ? compileGroups([{ id: 'p', title: '', color: 'blue', options: {} as never, matchers: [regex] }]) : []
    const titleOnly = members.filter(t => !regex || !findMatch(probe, t.url))
    const pages = titleOnly.flatMap(t => pagePattern(t.parsed) ?? []).slice(0, MAX_TITLE_ONLY)
    const patterns = [...(regex ? [regex] : []), ...pages]
    if (!patterns.length) continue
    const name = repoNames.get(word) ?? members.flatMap(t => t.spelled.get(word) ?? []).find(w => /^\p{Lu}/u.test(w)) ?? capitalize(word)
    const byTitle = (caught: Tab[]) => {
      const n = caught.filter(t => titleOnly.includes(t)).length
      return n ? `; ${plural(n, 'page')} only by ${n === 1 ? 'its' : 'their'} title` : ''
    }
    // A project: a repository's name, or a word in addresses and titles alike (a dev server or a doc named after it)
    const looksLikeProject = project || (inUrl.length > 0 && titleOnly.length > 0)
    candidates.push({
      kind: looksLikeProject ? 'project' : 'term',
      title: capitalize(name),
      patterns,
      reason: caught => (looksLikeProject ? `Looks like a project: “${name}” on ${sitesText(caught)}${byTitle(caught)}` : `“${name}” in ${plural(caught.length, 'tab')} on ${sitesText(caught)}${byTitle(caught)}`),
      score: strength(members.length, sites) * (regex ? 1.2 : 0.8) + (looksLikeProject ? 1.5 : 0),
      min: 2,
    })
  }

  // Repositories with several tabs (on their own site only: shared with others they are a word above)
  for (const r of repos.values()) {
    if (r.tabs.length < 2) continue
    const base = `${r.host}/${r.owner}/${r.repo}`
    candidates.push({ kind: 'project', title: capitalize(r.repo), patterns: [base, `${base}/*`], reason: caught => `${plural(caught.length, 'tab')} of the repository ${r.owner}/${r.repo}`, score: r.tabs.length * 1.15 + 0.5, min: 2 })
  }

  // Jira projects: keys like GAM-12, on a Jira site or with several numbers (UTF-8 and ISO-8601 are not projects)
  const keys = new Map<string, { numbers: Set<string>; tabs: Set<Tab>; jira: boolean }>()
  for (const tab of all) {
    for (const [key, number] of issueKeys(tab.url, tab.title)) {
      const entry = keys.get(key) ?? { numbers: new Set(), tabs: new Set(), jira: false }
      entry.numbers.add(number)
      entry.tabs.add(tab)
      entry.jira ||= /atlassian\.net$|(^|\.)jira\./.test(tab.parsed.hostname)
      keys.set(key, entry)
    }
  }
  for (const [key, { numbers, tabs: members, jira }] of keys) {
    if (!jira && numbers.size < 2) continue
    if (members.size < 2) continue
    const list = [...members]
    const probe = compileGroups([{ id: 'p', title: '', color: 'blue', options: {} as never, matchers: [keyPattern(key)] }])
    const titleOnly = list.filter(t => !findMatch(probe, t.url))
    const pages = titleOnly.flatMap(t => pagePattern(t.parsed) ?? []).slice(0, MAX_TITLE_ONLY)
    const sites = new Set(list.map(t => t.site)).size
    candidates.push({ kind: 'project', title: key, patterns: [keyPattern(key), ...pages], reason: caught => `Jira project ${key}: ${plural(caught.length, 'tab')}${caught.some(t => titleOnly.includes(t)) ? ', some only by their title' : ''}`, score: strength(list.length, sites) * 1.2 + 1.5, min: 2 })
  }

  // Words inside host names across sites: environments (staging, dev), products (docs)
  const byHostWord = new Map<string, Tab[]>()
  for (const tab of all) for (const word of tab.host) byHostWord.set(word, [...(byHostWord.get(word) ?? []), tab])
  for (const [word, members] of byHostWord) {
    const sites = new Set(members.map(t => t.site)).size
    if (members.length < 2 || sites < 2) continue
    candidates.push({ kind: 'host-word', title: capitalize(word), patterns: [hostWordPattern(word)], reason: caught => `“${word}” in the address of ${plural(caught.length, 'tab')} on ${sitesText(caught)}`, score: strength(members.length, sites) * 1.1, min: 2 })
  }

  // Local pages
  const local = all.filter(t => isLocalHost(t.parsed.hostname))
  if (local.length) {
    const patterns = new Set<string>()
    for (const { parsed: { hostname } } of local) {
      if (hostname === 'localhost' || hostname === '[::1]') patterns.add(hostname)
      else if (/^127\./.test(hostname)) patterns.add('127.0.0.1')
      else if (hostname.startsWith('192.168.')) patterns.add('192.168.*')
      else if (hostname.startsWith('10.')) patterns.add('10.*')
      else patterns.add(`${hostname.split('.').slice(0, 2).join('.')}.*`)
    }
    candidates.push({ kind: 'local', title: 'Local network', patterns: [...patterns], reason: () => 'Pages on this computer or your network', score: local.length + 0.5, min: 1, color: 'grey' })
  }

  // Busy sections of a site
  const bySection = new Map<string, Tab[]>()
  const byHost = new Map<string, number>()
  for (const tab of all) {
    byHost.set(tab.parsed.hostname, (byHost.get(tab.parsed.hostname) ?? 0) + 1)
    const [segment] = tab.parsed.pathname.split('/').filter(Boolean)
    if (!segment || segment.length < 3 || GENERIC_SEGMENTS.has(segment.toLowerCase()) || !/^[\w.@~-]+$/.test(segment)) continue
    const key = `${tab.parsed.hostname}${tab.parsed.port ? `:${tab.parsed.port}` : ''}/${segment}`
    bySection.set(key, [...(bySection.get(key) ?? []), tab])
  }
  for (const [key, members] of bySection) {
    // Only when the site has other tabs too: otherwise the whole site is the better group
    if (members.length < MIN_SECTION_TABS || members.length === byHost.get(members[0].parsed.hostname)) continue
    candidates.push({ kind: 'section', title: capitalize(key.split('/')[1].replace(/^@/, '')), patterns: [`${key}/*`], reason: caught => `${plural(caught.length, 'tab')} under ${key}`, score: members.length, min: MIN_SECTION_TABS })
  }

  // Sites with several tabs
  const byDomain = new Map<string, Tab[]>()
  for (const tab of all) {
    if (isLocalHost(tab.parsed.hostname)) continue
    const domain = registrableDomain(site(tab.parsed))
    byDomain.set(domain, [...(byDomain.get(domain) ?? []), tab])
  }
  for (const [domain, members] of byDomain) {
    if (members.length < MIN_SITE_TABS) continue
    candidates.push({ kind: 'site', title: suggestGroupTitle(members[0].url) || domain, patterns: sitePatterns(members.map(t => t.parsed)), reason: caught => {
      const parts = new Set(caught.map(t => site(t.parsed)))
      return parts.size > 1 ? `${plural(caught.length, 'tab')} across ${parts.size} parts of ${domain}` : `${plural(caught.length, 'tab')} on ${[...parts][0]}`
    }, score: members.length * 0.9, min: MIN_SITE_TABS })
  }

  // 3. The best ideas first; each takes the tabs still free. Whole sites and local pages come after every specific idea:
  // they are "the rest" (a site's busy section first, then the site for its other tabs). Ties: kind, then name
  const order: Candidate['kind'][] = ['project', 'term', 'host-word', 'section', 'local', 'site']
  const fallback = (c: Candidate) => (c.kind === 'site' || c.kind === 'local' ? 1 : 0)
  candidates.sort((a, b) => fallback(a) - fallback(b) || b.score - a.score || order.indexOf(a.kind) - order.indexOf(b.kind) || a.title.localeCompare(b.title))
  for (const c of candidates.slice(0, MAX_CANDIDATES)) {
    if (suggestions.length >= MAX_SUGGESTIONS) break
    // Two ideas of the same name (a word and its repository): the better one already took it
    if (taken.has(c.title.toLowerCase()) && c.kind !== 'local') continue
    offer(c.kind, c.title, c.patterns, c.reason, c.min, c.color)
  }

  return suggestions.slice(0, MAX_SUGGESTIONS)
}
