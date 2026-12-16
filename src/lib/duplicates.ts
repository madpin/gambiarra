/**
 * Finding tabs that show the same page. Pure (no browser APIs), unit tested.
 *
 * Two tabs are duplicates when their addresses are the same after the small differences that never change the
 * page are ignored: tracking parameters, the order of the other parameters, a trailing slash, the case of the
 * host and (when asked) the `#fragment`. Pinned and audible tabs are never offered for closing, and of a set
 * the tab to keep is the one you are looking at, then a pinned one, then the one used most recently.
 *
 * Some sites show one thing under many addresses (a Google Doc is `/edit`, `/view`, `/u/1/…`, `?tab=t.0`,
 * `#heading=…`), so per-site rules can name the page instead: built-in ones the user switches on (`sites`), and
 * the user's own (`rules`), a pattern whose ( ) groups say which page it is.
 *
 * Preventing duplicates (the feature's optional "switch to the open tab") uses the same identity, so the button
 * and the prevention always agree; what it adds here is which navigations it looks at (`preventFilter`,
 * `inPreventScope`) and which tab it switches to (`openCopyOf`).
 */
import { cleanUrl } from './closing'

export type DupTab = {
  id: number
  windowId: number
  url?: string
  pinned?: boolean
  audible?: boolean
  active?: boolean
  lastAccessed?: number
  incognito?: boolean
}

/** The parts of a browser tab this file looks at (tabs without an id are skipped by the callers) */
export const asDup = (t: { id?: number; windowId: number; url?: string; pinned?: boolean; audible?: boolean; active?: boolean; lastAccessed?: number; incognito?: boolean }): DupTab =>
  ({ id: t.id!, windowId: t.windowId, url: t.url, pinned: t.pinned, audible: t.audible, active: t.active, lastAccessed: t.lastAccessed, incognito: t.incognito })

/** Built-in "same page" rules, each switched on or off by the user */
export const siteRuleIds = ['google', 'youtube', 'jira', 'github', 'gitlab'] as const
export type SiteRuleId = (typeof siteRuleIds)[number]

export const siteRuleInfo: Record<SiteRuleId, { label: string; description: string }> = {
  google: { label: 'Google Docs, Sheets, Slides, Forms and Drive', description: 'One document is one page, whatever follows its id: /edit, /view, /preview, /u/1/, ?usp=, ?tab=, #heading=, #gid=.' },
  youtube: { label: 'YouTube', description: 'One video is one page: youtube.com/watch?v=, youtu.be, /shorts/, /live/, /embed/, whatever the time or playlist.' },
  jira: { label: 'Jira', description: 'One issue is one page: /browse/KEY-123 on any Jira, and an Atlassian board showing ?selectedIssue=KEY-123.' },
  github: { label: 'GitHub pull requests and issues', description: 'One pull request or issue is one page: its conversation, files, commits and checks.' },
  gitlab: { label: 'GitLab merge requests and issues', description: 'On any GitLab (it is recognized by its /-/ addresses): a merge request with its diffs, commits and pipelines is one page.' },
}

/** A "same page" rule of the user's: on this site, the parts of the address the pattern's ( ) groups capture name the page */
export type PageRule = {
  id: string
  enabled: boolean
  /** A host suffix: "example.com" covers example.com and its subdomains */
  host: string
  /** A regular expression matched against the whole address; no groups: the whole match names the page */
  pattern: string
}

export type DuplicateOptions = {
  /** Treat `page#a` and `page#b` as the same page (off: they are different pages, as in many web apps) */
  ignoreHash: boolean
  /** Compare tabs of every window (off: only tabs sharing a window) */
  allWindows: boolean
  /** The built-in site rules that are on */
  sites?: readonly SiteRuleId[]
  /** The user's own rules */
  rules?: readonly PageRule[]
}

export const defaultDuplicateOptions = (): { ignoreHash: boolean; allWindows: boolean; sites: SiteRuleId[]; rules: PageRule[] } => ({ ignoreHash: false, allWindows: true, sites: [...siteRuleIds], rules: [] })

// ---------------------------------------------------------------------------------------------------------------
// Built-in rules

const hostIs = (host: string, suffix: string) => host === suffix || host.endsWith(`.${suffix}`)

const GOOGLE_DOC = /^\/(?:a\/[^/]+\/)?(?:document|spreadsheets|presentation|forms|drawings|file)\/(?:u\/\d+\/)?d\/(?:e\/)?([\w-]{10,})/
const GOOGLE_FOLDER = /^\/(?:drive\/)?(?:u\/\d+\/)?(?:drive\/)?folders\/([\w-]{10,})/
const YOUTUBE_PATH = /^\/(?:shorts|live|embed|v)\/([\w-]{6,})/
const JIRA_KEY = /^[A-Z][A-Z0-9_]+-\d+$/
const GITHUB_ITEM = /^\/([^/]+)\/([^/]+)\/(?:pull|issues)\/(\d+)(?:\/|$)/
const GITLAB_ITEM = /^\/(.+?)\/-\/(merge_requests|issues|work_items)\/(\d+)(?:\/|$)/

function builtinKey(id: SiteRuleId, url: URL): string | undefined {
  const host = url.hostname
  const path = url.pathname
  switch (id) {
    case 'google': {
      if (host !== 'docs.google.com' && host !== 'drive.google.com') return undefined
      const doc = GOOGLE_DOC.exec(path)?.[1] ?? GOOGLE_FOLDER.exec(path)?.[1]
      if (doc) return `google:${doc}`
      const opened = /^\/(?:u\/\d+\/)?open$/.test(path) ? url.searchParams.get('id') : null
      return opened ? `google:${opened}` : undefined
    }
    case 'youtube': {
      let video: string | null | undefined
      if (host === 'youtu.be') video = path.split('/')[1]
      else if (hostIs(host, 'youtube.com') || hostIs(host, 'youtube-nocookie.com')) video = path === '/watch' ? url.searchParams.get('v') : YOUTUBE_PATH.exec(path)?.[1]
      return video ? `youtube:${video}` : undefined
    }
    case 'jira': {
      const browsed = /^\/browse\/([^/]+)\/?$/.exec(path)?.[1]?.toUpperCase()
      if (browsed && JIRA_KEY.test(browsed)) return `jira:${host}:${browsed}`
      const selected = hostIs(host, 'atlassian.net') ? url.searchParams.get('selectedIssue')?.toUpperCase() : undefined
      return selected && JIRA_KEY.test(selected) ? `jira:${host}:${selected}` : undefined
    }
    case 'github': {
      if (host !== 'github.com') return undefined
      const m = GITHUB_ITEM.exec(path)
      // Pull requests and issues share one numbering: /issues/5 of a pull request redirects to /pull/5
      return m ? `github:${m[1].toLowerCase()}/${m[2].toLowerCase()}#${m[3]}` : undefined
    }
    case 'gitlab': {
      const m = GITLAB_ITEM.exec(path)
      if (!m) return undefined
      // Issues and work items are the same numbering; merge requests have their own
      const kind = m[2] === 'merge_requests' ? '!' : '#'
      return `gitlab:${host}/${m[1].toLowerCase()}${kind}${m[3]}`
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The user's rules

const compiled = new Map<string, RegExp | null>()
/** The pattern as a regular expression, or null when it is not one (an invalid rule matches nothing) */
export function compilePattern(pattern: string): RegExp | null {
  if (!compiled.has(pattern)) {
    let re: RegExp | null = null
    try {
      re = pattern.trim() ? new RegExp(pattern, 'i') : null
    } catch {
      re = null
    }
    if (compiled.size > 200) compiled.clear()
    compiled.set(pattern, re)
  }
  return compiled.get(pattern)!
}

export function normalizePageRules(raw: unknown): PageRule[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((r): PageRule[] => {
    if (typeof r !== 'object' || r === null) return []
    const o = r as Record<string, unknown>
    const id = typeof o.id === 'string' && o.id ? o.id : undefined
    const host = typeof o.host === 'string' ? o.host.trim().toLowerCase().replace(/^\*?\./, '') : ''
    const pattern = typeof o.pattern === 'string' ? o.pattern : ''
    if (!id) return []
    return [{ id, enabled: o.enabled !== false, host, pattern }]
  }).slice(0, 50)
}

function ruleKey(rule: PageRule, url: URL, address: string): string | undefined {
  if (!rule.enabled || !rule.host || !hostIs(url.hostname, rule.host)) return undefined
  const m = compilePattern(rule.pattern)?.exec(address)
  if (!m) return undefined
  const parts = m.length > 1 ? m.slice(1).map(p => p ?? '') : [m[0]]
  return `rule:${rule.id}:${parts.join('|')}`
}

// ---------------------------------------------------------------------------------------------------------------

/** The identity of a page, or undefined for addresses that are not compared (browser pages, extension pages, files) */
export function duplicateKey(rawUrl: string | undefined, ignoreHash = false, match: Pick<DuplicateOptions, 'sites' | 'rules'> = {}): string | undefined {
  if (!rawUrl) return undefined
  let url: URL
  const address = cleanUrl(rawUrl)
  try {
    url = new URL(address)
  } catch {
    return undefined
  }
  if (!/^https?:$/.test(url.protocol)) return undefined
  url.hostname = url.hostname.replace(/\.$/, '')
  for (const rule of match.rules ?? []) {
    const key = ruleKey(rule, url, address)
    if (key) return key
  }
  for (const id of match.sites ?? []) {
    const key = builtinKey(id, url)
    if (key) return key
  }
  url.searchParams.sort()
  if (ignoreHash) url.hash = ''
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname
  return `${url.protocol}//${url.host}${path}${url.search}${url.hash}`
}

const keyOf = (tab: DupTab, options: DuplicateOptions) => duplicateKey(tab.url, options.ignoreHash, options)

export type DuplicateSet = { keep: DupTab; extras: DupTab[] }

const rank = (t: DupTab) => [t.active ? 1 : 0, t.pinned ? 1 : 0, t.lastAccessed ?? 0]
function better(a: DupTab, b: DupTab) {
  const [ra, rb] = [rank(a), rank(b)]
  for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] > rb[i]
  return a.id < b.id
}

const closable = (t: DupTab) => !t.pinned && !t.audible

/** Every set of tabs showing the same page, with the tab that stays and the ones that could go */
export function findDuplicates(tabs: readonly DupTab[], options: DuplicateOptions = defaultDuplicateOptions()): DuplicateSet[] {
  const sets = new Map<string, DupTab[]>()
  for (const tab of tabs) {
    const key = keyOf(tab, options)
    if (!key) continue
    const scope = `${tab.incognito ? 'i' : 'n'}|${options.allWindows ? '' : tab.windowId}|${key}`
    const list = sets.get(scope)
    if (list) list.push(tab)
    else sets.set(scope, [tab])
  }
  const result: DuplicateSet[] = []
  for (const list of sets.values()) {
    if (list.length < 2) continue
    const keep = list.reduce((a, b) => (better(b, a) ? b : a))
    const extras = list.filter(t => t !== keep && closable(t))
    if (extras.length) result.push({ keep, extras })
  }
  return result
}

const sameScope = (a: DupTab, b: DupTab, options: DuplicateOptions) =>
  !!a.incognito === !!b.incognito && (options.allWindows || a.windowId === b.windowId)

/** The other tabs showing the same page as `tab`: what "close the duplicates of this tab" closes */
export function duplicatesOf(tab: DupTab, tabs: readonly DupTab[], options: DuplicateOptions = defaultDuplicateOptions()): DupTab[] {
  const key = keyOf(tab, options)
  if (!key) return []
  return tabs.filter(t => t.id !== tab.id && closable(t) && sameScope(t, tab, options) && keyOf(t, options) === key)
}

export const countExtras = (sets: readonly DuplicateSet[]) => sets.reduce((n, s) => n + s.extras.length, 0)

// ---------------------------------------------------------------------------------------------------------------
// Preventing duplicates

/** Which pages "switch to the open tab" looks at: the sites with a rule (and the user's list), or every site */
export const preventScopes = ['sites', 'all'] as const
export type PreventScope = (typeof preventScopes)[number]

/** What happens to a tab that already showed something (it has a page to go back to) when it arrives at an open page */
export const sameTabChoices = ['back', 'leave', 'close'] as const
export type SameTabChoice = (typeof sameTabChoices)[number]

export type PreventOptions = DuplicateOptions & {
  prevent: boolean
  scope: PreventScope
  /** More sites to watch in the "sites" scope (host suffixes) */
  hosts: readonly string[]
  /** Sites never watched in the "all" scope (host suffixes) */
  exceptHosts: readonly string[]
  sameTab: SameTabChoice
}

type UrlFilter = chrome.events.UrlFilter

/** The navigation filter of a built-in rule: only these pages wake the extension */
const siteFilters: Record<SiteRuleId, UrlFilter[]> = {
  google: [{ hostEquals: 'docs.google.com' }, { hostEquals: 'drive.google.com' }],
  youtube: [{ hostSuffix: 'youtube.com' }, { hostSuffix: 'youtube-nocookie.com' }, { hostEquals: 'youtu.be' }],
  jira: [{ pathPrefix: '/browse/' }, { hostSuffix: 'atlassian.net', queryContains: 'selectedIssue=' }],
  github: [{ hostEquals: 'github.com', pathContains: '/pull/' }, { hostEquals: 'github.com', pathContains: '/issues/' }],
  gitlab: [{ pathContains: '/-/merge_requests/' }, { pathContains: '/-/issues/' }, { pathContains: '/-/work_items/' }],
}

/** Any web page: what the "all" scope listens to, and what is listened to until the settings are known */
export const ANY_WEB_PAGE: { url: UrlFilter[] } = { url: [{ schemes: ['http', 'https'] }] }

/** The navigations prevention needs to see, or undefined when it needs none */
export function preventFilter(o: PreventOptions): { url: UrlFilter[] } | undefined {
  if (!o.prevent) return undefined
  if (o.scope === 'all') return ANY_WEB_PAGE
  const url: UrlFilter[] = [
    ...(o.sites ?? []).flatMap(id => siteFilters[id]),
    ...(o.rules ?? []).flatMap(r => (r.enabled && r.host ? [{ hostSuffix: r.host }] : [])),
    ...o.hosts.map(h => ({ hostSuffix: h })),
  ].map(f => ({ ...f, schemes: ['http', 'https'] }))
  return url.length ? { url } : undefined
}

/** Whether prevention acts on this address (the filter above is wider than this: suffixes, paths on any host) */
export function inPreventScope(rawUrl: string | undefined, o: PreventOptions): boolean {
  if (!o.prevent || !rawUrl) return false
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return false
  }
  if (!/^https?:$/.test(url.protocol)) return false
  const host = url.hostname.replace(/\.$/, '')
  if (o.scope === 'all') return !o.exceptHosts.some(h => hostIs(host, h))
  if (o.hosts.some(h => hostIs(host, h))) return true
  // A site rule or one of the user's own names this page
  return duplicateKey(rawUrl, o.ignoreHash, o)?.match(/^(?:rule|google|youtube|jira|github|gitlab):/) != null
}

/**
 * The tab already showing the page `tab` just arrived at, to switch to instead: same kind of window (private or
 * not), the same window unless every window is compared, the one used most recently. Undefined when there is none.
 */
export function openCopyOf(tab: DupTab, tabs: readonly DupTab[], options: DuplicateOptions): DupTab | undefined {
  const key = keyOf(tab, options)
  if (!key) return undefined
  const copies = tabs.filter(t => t.id !== tab.id && sameScope(t, tab, options) && keyOf(t, options) === key)
  return copies.length ? copies.reduce((a, b) => (better(b, a) ? b : a)) : undefined
}

/**
 * Navigations prevention leaves alone: reloads (also how Chromium restores a session and duplicates a tab, so
 * "Duplicate tab" still works), back and forward, frames and the browser's start pages.
 */
export function ignoredNavigation(transitionType: string, qualifiers: readonly string[]): boolean {
  return ['reload', 'auto_subframe', 'manual_subframe', 'start_page'].includes(transitionType) || qualifiers.includes('forward_back')
}

/** A tab counts as fresh (nothing to go back to) for this long after it was created */
export const FRESH_TAB_MS = 30_000
