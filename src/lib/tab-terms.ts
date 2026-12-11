/**
 * Words in tabs, for suggesting groups: the meaningful words of a tab's title and address, without the noise (site
 * names, ids, words every app uses), words inside host names (staging, docs), code repositories and Jira keys.
 * Pure, so it is unit tested (through lib/group-suggest).
 */
import { registrableDomain } from './suggest'

/** Words that say nothing about what a tab is for: English glue, and what every app and site puts in titles and paths */
const STOP = new Set(`
  the and for with from your you this that are was were how what why when who not but all any new one two has have can will our out
  about into over more most some than then them they their there here its it's get got just like make made using use used via per
  page pages home index html htm php aspx asp jsp untitled inbox dashboard login logout signin signup sign auth oauth callback
  search results result query edit view views preview draft issues issue pull pulls request requests merge commit commits blob tree raw
  main master branch branches src lib wiki browse watch video videos shorts channel settings account accounts profile user users
  docs doc document documents spreadsheets spreadsheet presentation presentations file files folder folders drive mail compose
  message messages chat chats meeting meetings calendar event events tab tabs window open welcome overview help support blog post posts
  news article articles comments comment reply thread threads status project projects board boards backlog sprint team teams
  http https www com org net app apps api web site sites online free best guide tutorial introduction intro
  google github gitlab bitbucket jira confluence atlassian youtube slack notion figma linear stack overflow stackoverflow reddit twitter
  facebook linkedin amazon wikipedia medium sheets slides forms gmail outlook office microsoft zoom miro trello asana chrome
  dropbox discord whatsapp instagram tiktok netflix spotify apple icloud yahoo bing duckduckgo
  january february march april june july august september october november december
  monday tuesday wednesday thursday friday saturday sunday today yesterday tomorrow
`.trim().split(/\s+/))

/** Words inside host names that are infrastructure, not a meaning of their own */
const HOST_STOP = new Set(['www', 'www2', 'm', 'mobile', 'cdn', 'static', 'assets', 'img', 'images', 'media', 'api', 'app', 'apps', 'web', 'my', 'id', 'sso', 'auth', 'login', 'accounts', 'account', 'mail', 'email', 'go', 'link', 'links', 'en', 'us', 'eu', 'uk', 'de', 'fr', 'es', 'pt', 'br'])
/** Short host words that still mean something (environments) */
const HOST_SHORT = new Set(['qa', 'dev', 'uat', 'stg', 'prd'])
const TLDS = new Set(['com', 'org', 'net', 'io', 'dev', 'app', 'co', 'uk', 'de', 'br', 'fr', 'ai', 'gov', 'edu', 'info', 'me', 'tv', 'xyz'])

/** Ids, hashes, UUIDs and numbers are not words */
export function isIdLike(word: string): boolean {
  if (/^\d+$/.test(word)) return true
  if (word.length >= 25) return true
  if (/^[0-9a-f]{7,}$/i.test(word) && /\d/.test(word)) return true
  return word.length >= 10 && /\d/.test(word) && /[a-z]/i.test(word)
}

/** The name of a tab's own site (docs.github.com → github), which never counts as a word of that tab */
export const siteName = (hostname: string) => registrableDomain(hostname.replace(/^www\./, '')).split('.')[0].toLowerCase()

const good = (word: string, own: string, min = 4) => word.length >= min && !STOP.has(word) && !TLDS.has(word) && word !== own && !isIdLike(word)

/**
 * The title without the app's name: "Issues · madpin/gambiarra · GitHub" → "Issues · madpin/gambiarra",
 * "Plan - Google Docs" → "Plan". Only " - ", " | ", " · ", " — " and " – " separate (a colon is part of the title).
 */
export function stripSiteSuffix(title: string): string {
  const parts = title.split(/\s+[-|·—–]\s+/)
  return parts.length > 1 ? parts.slice(0, -1).join(' - ') : title
}

/** Meaningful words of a title, lowercase, with the spelling they had (for naming a group) */
export function titleWords(title: string | undefined, own: string): Map<string, string> {
  const words = new Map<string, string>()
  for (const original of stripSiteSuffix(title ?? '').split(/[^\p{L}\p{N}]+/u)) {
    const word = original.toLowerCase()
    if (good(word, own) && !words.has(word)) words.set(word, original)
  }
  return words
}

/** Meaningful words of an address's path and query (the host is for hostWords) */
export function urlWords(url: URL, own: string): Set<string> {
  const words = new Set<string>()
  let text = `${url.pathname} ${[...url.searchParams.values()].join(' ')}`
  try {
    text = decodeURIComponent(text)
  } catch {}
  for (const original of text.split(/[^\p{L}\p{N}]+/u)) {
    const word = original.toLowerCase()
    if (good(word, own)) words.add(word)
  }
  return words
}

/** The parts of a host name before its site (app-staging.foo.io → app, staging): environments, products, teams */
export function hostWords(hostname: string): Set<string> {
  const domain = registrableDomain(hostname.replace(/^www\./, ''))
  const sub = hostname.slice(0, Math.max(0, hostname.length - domain.length)).replace(/\.$/, '')
  const words = new Set<string>()
  for (const word of sub.toLowerCase().split(/[.-]+/)) {
    if (!word || HOST_STOP.has(word) || /^\d+$/.test(word) || isIdLike(word)) continue
    if (word.length >= 3 || HOST_SHORT.has(word)) words.add(word)
  }
  return words
}

/** Code hosts, where /owner/repo names a project */
const CODE_HOSTS = new Set(['github.com', 'gitlab.com', 'bitbucket.org', 'codeberg.org', 'sr.ht', 'git.sr.ht'])
/** First path segments on code hosts that are pages of the site, not an owner */
const NOT_OWNERS = new Set(['orgs', 'settings', 'notifications', 'pulls', 'issues', 'marketplace', 'explore', 'topics', 'sponsors', 'new', 'login', 'logout', 'features', 'codespaces', 'apps', 'search', 'dashboard', 'trending', 'collections', 'about', 'pricing', 'enterprise', 'security', 'site', 'users', 'groups', 'help', 'organizations', 'stars', 'watching', 'account'])

export type Repo = { host: string; owner: string; repo: string }

/** github.com/madpin/gambiarra/issues → { host: github.com, owner: madpin, repo: gambiarra } */
export function repoOf(url: URL): Repo | undefined {
  const host = url.hostname.replace(/^www\./, '')
  if (!CODE_HOSTS.has(host)) return undefined
  const [owner, repo] = url.pathname.split('/').filter(Boolean)
  if (!owner || !repo || NOT_OWNERS.has(owner.toLowerCase()) || repo.startsWith('-') || !/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo)) return undefined
  return { host, owner, repo: repo.replace(/\.git$/, '') }
}

/** Uppercase prefixes that look like Jira keys but are standards and names (UTF-8, ISO-8601, SHA-256, COVID-19) */
const NOT_KEYS = new Set(['UTF', 'ISO', 'SHA', 'MD', 'COVID', 'RFC', 'CVE', 'HTTP', 'TLS', 'SSL', 'IPV', 'ES', 'ECMA', 'IEEE', 'ANSI', 'GPT', 'WIN', 'MP', 'H', 'X', 'BASE', 'AES', 'RSA', 'USB', 'PCI', 'PS', 'F', 'A', 'B', 'C', 'Q', 'V'])
const KEY = /(?<![A-Za-z0-9])([A-Z][A-Z0-9]{1,9})-(\d{1,6})(?![A-Za-z0-9])/g

/** Jira-like issue keys in an address and a title: [project, number] */
export function issueKeys(url: string, title = ''): [string, string][] {
  const found: [string, string][] = []
  for (const text of [url, title]) for (const m of text.matchAll(KEY)) if (!NOT_KEYS.has(m[1])) found.push([m[1], m[2]])
  return found
}

/** A word can be looked for in addresses with a regular expression only when it is plain ASCII (others are percent-encoded there) */
export const isAsciiWord = (word: string) => /^[a-z0-9]+$/.test(word)

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')

/** A word anywhere in the address, as a whole word: /\bgambiarra\b/i */
export const wordPattern = (word: string) => `/\\b${escape(word)}\\b/i`

/**
 * A word as a whole part of a host name: staging.foo.com, app-staging.foo.io, never developer.chrome.com for "dev".
 * (A wildcard like *dev* would catch that, and only looks at the host by accident.)
 */
export const hostWordPattern = (word: string) => `/^https?:\\/\\/(?:[^\\/?#]*[.-])?${escape(word)}[.-][^\\/?#]*(?:[\\/?#]|$)/i`

/** Jira keys of one project: /\bGAM-\d+\b/ (case matters: keys are uppercase) */
export const keyPattern = (key: string) => `/\\b${escape(key)}-\\d+\\b/`
