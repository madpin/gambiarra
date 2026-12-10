/**
 * Teaching how group patterns work: a short guide with examples (each one checked
 * by a unit test against the real matcher), and hints for the patterns people
 * commonly get wrong, like `*eve*` (which only looks at the site name).
 */
import { isRegexPattern } from './helpers'
import { isValidPattern } from './match'

export type GuideEntry = {
  pattern: string
  /** What it does, in a sentence */
  explanation: string
  /** Addresses it catches, and addresses it does not (checked by tests) */
  matches: string[]
  misses: string[]
}

export const patternGuide: readonly GuideEntry[] = [
  {
    pattern: 'github.com',
    explanation: 'A site name: every page of that site, on http or https. Subdomains are not included.',
    matches: ['https://github.com/', 'https://github.com/madpin/gambiarra'],
    misses: ['https://docs.github.com/', 'https://notgithub.com/'],
  },
  {
    pattern: '*.google.com',
    explanation: 'The site and all its subdomains.',
    matches: ['https://google.com/', 'https://docs.google.com/document/d/1', 'https://mail.google.com/'],
    misses: ['https://google.co.uk/'],
  },
  {
    pattern: '*eve*',
    explanation: 'With no slash, a * only looks at the site name. It catches sites with “eve” in their name, never in the page path or search.',
    matches: ['https://eve.com/', 'https://www.eve-online.com/', 'https://developer.chrome.com/'],
    misses: ['https://example.com/steve', 'https://google.com/search?q=eve'],
  },
  {
    pattern: '*/*eve*',
    explanation: 'A slash moves the * into the page part: “eve” anywhere after the site name, including the search. Upper and lower case count.',
    matches: ['https://example.com/steve', 'https://google.com/search?q=eve'],
    misses: ['https://eve.com/', 'https://example.com/EVE'],
  },
  {
    pattern: 'github.com/madpin/*',
    explanation: 'One section of a site.',
    matches: ['https://github.com/madpin/gambiarra'],
    misses: ['https://github.com/loilo/auto-group-tabs'],
  },
  {
    pattern: '192.168.*',
    explanation: 'Addresses on your local network, any port.',
    matches: ['http://192.168.1.20:8080/ui'],
    misses: ['http://10.0.0.1/'],
  },
  {
    pattern: '/eve/i',
    explanation: 'A regular expression between slashes, tested against the whole address. The i makes it ignore case. The most flexible kind.',
    matches: ['https://eve.com/', 'https://example.com/steve', 'https://example.com/EVE', 'https://google.com/search?q=eve'],
    misses: ['https://example.com/'],
  },
  {
    pattern: 'chrome://*',
    explanation: 'Browser pages. Wildcards without a scheme only catch http and https pages.',
    matches: ['chrome://settings/', 'chrome://extensions/'],
    misses: ['https://chrome.com/'],
  },
]

export type PatternHint = {
  message: string
  /** Patterns that probably do what the user meant, valid and ready to add */
  alternatives: string[]
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
const IP_LIKE = /^[\d.*]+(:\d+)?$/

/**
 * A hint for a pattern that is valid but probably does not do what its author
 * thinks, or undefined when it looks fine
 */
export function patternHint(raw: string): PatternHint | undefined {
  const pattern = raw.trim()
  if (!pattern || isRegexPattern(pattern) || pattern.includes('/') || !isValidPattern(pattern)) return undefined
  if (pattern === '*' || IP_LIKE.test(pattern)) return undefined

  const host = pattern.replace(/:\d+$/, '')
  const word = host.replace(/\*/g, '').replace(/^\.+|\.+$/g, '')
  // Real host wildcards (dev-*.example.com, *.google.com) have a dot in what is left
  if (!word || word.includes('.')) return undefined

  const alternatives = (wordAlternatives: string[]) => wordAlternatives.filter(isValidPattern)

  if (host.includes('*')) {
    return {
      message: `With no slash, * only looks at the site name: “${pattern}” catches sites like ${word}.com, but not “${word}” in a page's path or search. To catch “${word}” anywhere in the address, add the second one too, or use the regular expression.`,
      alternatives: alternatives([`*/*${word}*`, `/${escapeRegex(word)}/i`]),
    }
  }
  if (word !== 'localhost') {
    return {
      message: `This only catches a site named exactly “${word}”, like an intranet name. For ${word}.com write ${word}.com, and for any site with “${word}” in its name, *${word}*.`,
      alternatives: alternatives([`*.${word}.com`, `*${word}*`, `/${escapeRegex(word)}/i`]),
    }
  }
  return undefined
}
