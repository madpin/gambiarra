/**
 * Helping the user write patterns: suggestions for a URL, group names, ready-made
 * presets, and finding the original Auto-Group Tabs extension.
 * Ported from Auto-Group Tabs (English only).
 */
import { isValidPattern } from './match'

export type PatternSuggestion = { id: string; patterns: string[]; label: string }

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/
// Second-level labels that commonly act as public suffixes (example.co.uk)
const SECOND_LEVEL_SUFFIXES = new Set(['co', 'com', 'net', 'org', 'gov', 'edu', 'ac', 'ne', 'or'])

/** docs.github.com → github.com (a heuristic, good enough for suggestions) */
export function registrableDomain(hostname: string): string {
  const labels = hostname.split('.')
  if (labels.length <= 2) return hostname
  const tld = labels.at(-1)!
  const second = labels.at(-2)!
  const keep = tld.length === 2 && SECOND_LEVEL_SUFFIXES.has(second) ? 3 : 2
  return labels.slice(-keep).join('.')
}

/** Suggest patterns for a URL, narrow to wide. The first one is the recommended default. */
export function suggestPatterns(rawUrl: string): PatternSuggestion[] {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return []
  }

  const suggestions: PatternSuggestion[] = []
  const add = (id: string, patterns: string[], label: string) => {
    if (!patterns.every(isValidPattern)) return
    if (suggestions.some(s => s.patterns[0] === patterns[0])) return
    suggestions.push({ id, patterns, label })
  }

  if (!/^https?:$/.test(url.protocol)) {
    // Browser pages, extensions, files
    const host = url.host || url.pathname.replace(/^\/\//, '').split('/')[0]
    if (host) add('host', [`${url.protocol}//${host}`, `${url.protocol}//${host}/*`], `Everything on ${url.protocol}//${host}`)
    add('protocol', [`${url.protocol}//*`], `All ${url.protocol}// pages`)
    add('page', [rawUrl], 'Only this page')
    return suggestions
  }

  const { hostname, host, port } = url
  const portSuffix = port ? `:${port}` : ''
  const ip = hostname.match(IPV4)
  if (ip) {
    const [, a, b, c] = ip
    add('device', [host], 'This device')
    add('subnet-24', [`${a}.${b}.${c}.*`], 'This local network')
    add('subnet-16', [`${a}.${b}.*`], 'A wider network')
    add('subnet-8', [`${a}.*`], `Everything in ${a}.*`)
  } else {
    const site = hostname.replace(/^www\./, '')
    const domain = registrableDomain(site)
    add('site', [`${site}${portSuffix}`], `This site (${site})`)
    if (domain !== site || hostname.startsWith('www.')) add('domain', [`*.${domain}`], `Everything on ${domain} and its subdomains`)
    else if (domain.includes('.')) add('subdomains', [`*.${domain}`], 'This site and its subdomains')
  }

  const [firstSegment] = url.pathname.split('/').filter(Boolean)
  if (firstSegment) {
    const base = ip ? host : `${hostname.replace(/^www\./, '')}${portSuffix}`
    add('section', [`${base}/${firstSegment}/*`], `Only /${firstSegment}/…`)
  }
  const exact = `${url.origin}${url.pathname}${url.search}`
  if (exact !== `${url.origin}/`) add('page', [exact], 'Only this page')
  return suggestions
}

/** A sensible title for a new group created for a URL: https://docs.github.com → "Github" */
export function suggestGroupTitle(rawUrl: string): string {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return ''
  }
  if (!/^https?:$/.test(url.protocol)) return ''
  if (IPV4.test(url.hostname) || url.hostname === 'localhost') return 'Local network'
  const name = registrableDomain(url.hostname).split('.')[0]
  return name.slice(0, 1).toUpperCase() + name.slice(1)
}

export type PatternPreset = { id: string; title: string; description: string; groupTitle: string; patterns: string[] }

export const patternPresets: readonly PatternPreset[] = [
  {
    id: 'local-network',
    title: 'Local network',
    description: 'Private addresses: 192.168.x.x, 10.x.x.x and 172.16–31.x.x',
    groupTitle: 'Local network',
    // 172.16.0.0 – 172.31.255.255 can't be written with wildcards
    patterns: ['192.168.*', '10.*', String.raw`/^https?:\/\/172\.(1[6-9]|2\d|3[01])\.\d+\.\d+(:\d+)?(\/.*)?$/`],
  },
  { id: 'localhost', title: 'This computer', description: 'localhost and 127.0.0.1', groupTitle: 'Localhost', patterns: ['localhost', '127.0.0.1', '[::1]'] },
  { id: 'local-domains', title: 'Home and office names', description: '.local, .lan, .internal and .home.arpa', groupTitle: 'Internal', patterns: ['*.local', '*.lan', '*.internal', '*.home.arpa'] },
  { id: 'browser', title: 'Browser pages', description: 'chrome:// and edge:// pages: settings, extensions, downloads', groupTitle: 'Browser', patterns: ['chrome://*', 'edge://*'] },
]

// --- The original extension ---------------------------------------------------

type ExtensionLike = { id: string; name: string; type?: string; enabled?: boolean; homepageUrl?: string }

/** Auto-Group Tabs by loilo, or the madpin fork (what these tools were ported from), but not Gambiarra itself */
export function isOriginalExtension(info: ExtensionLike, selfId: string) {
  if (info.id === selfId || (info.type && info.type !== 'extension')) return false
  return /auto-?group tabs/i.test(info.name) || /github\.com\/(loilo|madpin)\/auto-group-tabs|loilo\.de/i.test(info.homepageUrl ?? '')
}

/** Prefer a copy that is enabled: it is the one grouping tabs right now */
export function pickOriginal<T extends ExtensionLike>(all: readonly T[], selfId: string): T | undefined {
  const found = all.filter(e => isOriginalExtension(e, selfId))
  return found.find(e => e.enabled) ?? found[0]
}

/** The two versions export from different places, so say the right one (the button is called the same in both) */
export type OriginalFlavor = 'fork' | 'loilo' | 'unknown'
export const originalFlavor = (info: { homepageUrl?: string }): OriginalFlavor =>
  /madpin\/auto-group-tabs/i.test(info.homepageUrl ?? '') ? 'fork' : /loilo/i.test(info.homepageUrl ?? '') ? 'loilo' : 'unknown'

/** Where to find the export, in the words of that extension's own screens */
export const exportSteps: Record<OriginalFlavor, string> = {
  fork: 'On its manager page, open the ⋮ (More actions) menu at the top right and choose “Save grouping rules to file”. It saves a .json file.',
  loilo: 'In its settings, open Transfer Configuration, then click “Save grouping rules to file”. It saves a .json file.',
  unknown: 'In the other extension, look for “Save grouping rules to file”: in its settings under Transfer Configuration, or in the ⋮ (More actions) menu of its manager page. It saves a .json file.',
}
