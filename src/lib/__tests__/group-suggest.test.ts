import { describe, expect, it } from 'vitest'
import { newGroup } from '../groups'
import { compileGroups, findMatch, isValidPattern } from '../match'
import { type OpenTab, pagePattern, suggestGroups } from '../group-suggest'
import { patternHint } from '../pattern-guide'
import { hostWordPattern, hostWords, isIdLike, issueKeys, repoOf, stripSiteSuffix, titleWords } from '../tab-terms'
import { morning } from './fixtures-tabs'

const tabs = (...urls: string[]): OpenTab[] => urls.map(url => ({ url }))
const catches = (patterns: string[], url: string) => !!findMatch(compileGroups([newGroup('x', patterns)]), url)

describe('suggestGroups', () => {
  it('suggests a group for a site with several tabs, across its subdomains', () => {
    const [s] = suggestGroups(tabs('https://docs.google.com/a', 'https://mail.google.com/', 'https://example.com/'), [])
    expect(s).toMatchObject({ kind: 'site', title: 'Google', patterns: ['*.google.com'] })
    expect(s.urls).toHaveLength(2)
  })
  it('uses the plain site when all tabs are on one host, and skips single tabs', () => {
    expect(suggestGroups(tabs('https://example.com/a', 'https://example.com/b', 'https://lonely.org/'), []).map(x => x.patterns)).toEqual([['example.com']])
    // A bare example.com would miss www.example.com
    expect(suggestGroups(tabs('https://www.example.com/a', 'https://example.com/b'), []).map(x => x.patterns)).toEqual([['*.example.com']])
    expect(suggestGroups(tabs('https://www.example.com/a', 'https://www.example.com/b'), []).map(x => x.patterns)).toEqual([['www.example.com']])
  })
  it('ignores tabs a group already catches, and non-web pages', () => {
    const s = suggestGroups(tabs('https://github.com/a', 'https://github.com/b', 'chrome://settings', 'chrome://extensions'), [newGroup('Work', ['github.com'])])
    expect(s).toEqual([])
  })
  it('finds a busy section of a site, then the rest of the site', () => {
    const s = suggestGroups(tabs('https://github.com/madpin/a', 'https://github.com/madpin/b', 'https://github.com/madpin/c', 'https://github.com/loilo/x', 'https://github.com/notifications'), [])
    expect(s.map(x => [x.kind, x.title, x.patterns[0], x.urls.length])).toEqual([
      ['section', 'Madpin', 'github.com/madpin/*', 3],
      ['site', 'Github', 'github.com', 2],
    ])
  })
  it('does not make sections out of generic paths', () => {
    const s = suggestGroups(tabs('https://youtube.com/watch?v=1', 'https://youtube.com/watch?v=2', 'https://youtube.com/watch?v=3', 'https://youtube.com/'), [])
    expect(s.map(x => x.kind)).toEqual(['site'])
  })
  it('puts local addresses into one group', () => {
    const [s] = suggestGroups(tabs('http://localhost:3000/', 'http://192.168.1.4/', 'http://172.20.0.1:8080/x'), [])
    expect(s).toMatchObject({ kind: 'local', title: 'Local network', color: 'grey' })
    expect(s.patterns).toEqual(['localhost', '192.168.*', '172.20.*'])
  })
  it('turns tab groups made by hand into suggestions first, with their name and color', () => {
    const open: OpenTab[] = [
      { url: 'https://a.com/', groupId: 7 }, { url: 'https://b.org/x', groupId: 7 },
      { url: 'https://big.com/1' }, { url: 'https://big.com/2' }, { url: 'https://big.com/3' },
    ]
    const s = suggestGroups(open, [], [{ id: 7, title: 'Reading (2)', color: 'purple' }])
    expect(s[0]).toMatchObject({ kind: 'browser-group', title: 'Reading', color: 'purple', patterns: ['a.com', 'b.org'] })
    expect(s[1].kind).toBe('site')
  })
  it('skips tab groups that a configured group already stands for', () => {
    const s = suggestGroups([{ url: 'https://a.com/', groupId: 1 }], [newGroup('Reading', ['nothing.example'])], [{ id: 1, title: 'Reading', color: 'blue' }])
    expect(s).toEqual([])
  })
  it('never claims a tab twice, and every pattern catches every tab it claims', () => {
    const open = tabs(
      'https://github.com/madpin/a', 'https://github.com/madpin/b', 'https://github.com/madpin/c', 'https://gist.github.com/1',
      'https://docs.google.com/x', 'https://mail.google.com/', 'http://localhost:5173/', 'http://10.0.0.2/',
      'https://news.bbc.co.uk/1', 'https://www.bbc.co.uk/2',
    )
    const s = suggestGroups(open, [])
    const claimed = s.flatMap(x => x.urls)
    expect(new Set(claimed).size).toBe(claimed.length)
    for (const x of s) {
      expect(x.patterns.every(isValidPattern)).toBe(true)
      for (const url of x.urls) expect(catches(x.patterns, url), `${x.patterns} → ${url}`).toBe(true)
    }
    expect(s.find(x => x.title === 'Bbc')?.patterns).toEqual(['*.bbc.co.uk'])
  })
  it('gives each suggestion a color the groups do not use yet, and caps the list', () => {
    const open = tabs(...Array.from({ length: 12 }, (_, i) => [`https://site${i}.com/a`, `https://site${i}.com/b`]).flat())
    const s = suggestGroups(open, [newGroup('Work', ['work.example'], 'blue')])
    expect(s).toHaveLength(8)
    expect(s.slice(0, 7).map(x => x.color)).not.toContain('blue')
  })
})

describe('suggestGroups on a realistic morning', () => {
  const s = suggestGroups(morning, [])
  const named = (title: string) => s.find(x => x.title === title)

  it('finds the project across GitHub, the dev server and the doc named after it', () => {
    const p = named('Gambiarra')!
    expect(p.kind).toBe('project')
    expect(p.urls).toEqual(expect.arrayContaining(['https://github.com/madpin/gambiarra/issues/12', 'http://localhost:5173/', 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit']))
    expect(p.patterns).toContain('localhost:5173')
    expect(p.reason).toMatch(/project.*only by their title/)
    // The project's issues and its other repositories' pages are not the same thing
    expect(p.urls).not.toContain('https://github.com/vitejs/vite/issues/9000')
  })
  it('finds a theme shared by several tools, and a Jira project with its issues', () => {
    expect(named('Payments')?.urls.length).toBeGreaterThanOrEqual(3)
    expect(named('PAY')).toMatchObject({ kind: 'project', patterns: ['/\\bPAY-\\d+\\b/'] })
  })
  it('groups environments by a word in their host names, without catching look-alikes', () => {
    expect(named('Staging')?.kind).toBe('host-word')
    for (const x of s) {
      expect(x.urls).not.toContain(undefined)
      if (x.kind === 'host-word') expect(x.urls.some(u => /developer\.chrome|devdocs/.test(u))).toBe(false)
    }
  })
  it('suggests nothing from noise: page, Google, UTF-8, ISO-8601, ids', () => {
    const titles = s.map(x => x.title.toLowerCase())
    for (const bad of ['page', 'google', 'utf', 'iso', 'news', 'inbox', 'docs.google']) expect(titles).not.toContain(bad)
    expect(titles.some(t => /\d{4,}|[0-9a-f]{8}/.test(t))).toBe(false)
  })
  it('keeps the rules: valid patterns that catch what they claim, each tab once, none the pattern guide would warn about', () => {
    const claimed = s.flatMap(x => x.urls)
    expect(new Set(claimed).size).toBe(claimed.length)
    for (const x of s) {
      expect(x.patterns.every(isValidPattern)).toBe(true)
      for (const p of x.patterns) expect(patternHint(p), p).toBeUndefined()
      for (const url of x.urls) expect(catches(x.patterns, url), `${x.title}: ${url}`).toBe(true)
      expect(x.titles).toHaveLength(x.urls.length)
    }
    expect(s.length).toBeLessThanOrEqual(8)
  })
  it('puts groups made by hand first, and leaves alone what groups already catch', () => {
    const withGroup = suggestGroups(morning.map(t => (t.url.includes('youtube') ? { ...t, groupId: 3 } : t)), [newGroup('Gambiarra', ['/gambiarra/i'])], [{ id: 3, title: 'Music', color: 'pink' }])
    expect(withGroup[0]).toMatchObject({ kind: 'browser-group', title: 'Music' })
    expect(withGroup.some(x => x.urls.some(u => /gambiarra/i.test(u)))).toBe(false)
  })
})

describe('words in tabs', () => {
  it('drops the app name from titles, and keeps the words that mean something', () => {
    expect(stripSiteSuffix('Issues · madpin/gambiarra · GitHub')).toBe('Issues - madpin/gambiarra')
    expect(stripSiteSuffix('madpin/gambiarra: tools')).toBe('madpin/gambiarra: tools')
    expect([...titleWords('Gambiarra roadmap 2027 - Google Docs', 'google').keys()]).toEqual(['gambiarra', 'roadmap'])
    expect([...titleWords('Relatório de vendas — Planilhas', 'google').keys()]).toEqual(['relatório', 'vendas'])
  })
  it('knows ids from words', () => {
    for (const id of ['1AbCdEfGhIjKlMnOpQrStUvWxYz', 'a3f9c21', '550e8400-e29b', '12345', 'abc123def456']) expect(isIdLike(id.split('-')[0]), id).toBe(true)
    for (const word of ['gambiarra', 'payments', 'roadmap', 'web3']) expect(isIdLike(word), word).toBe(false)
  })
  it('reads repositories, Jira keys and host words', () => {
    expect(repoOf(new URL('https://github.com/madpin/gambiarra/issues/1'))).toEqual({ host: 'github.com', owner: 'madpin', repo: 'gambiarra' })
    expect(repoOf(new URL('https://github.com/orgs/acme/people'))).toBeUndefined()
    expect(repoOf(new URL('https://github.com/notifications'))).toBeUndefined()
    expect(issueKeys('https://x.atlassian.net/browse/PAY-1', '[PAY-2] UTF-8 and ISO-8601 and SHA-256')).toEqual([['PAY', '1'], ['PAY', '2']])
    expect([...hostWords('api-staging.globex.com')]).toEqual(['staging'])
    expect([...hostWords('www.example.co.uk')]).toEqual([])
  })
  it('matches a host word as a whole part of the host only', () => {
    const dev = compileGroups([newGroup('x', [hostWordPattern('dev')])])
    for (const url of ['https://dev.foo.com/', 'https://dev-api.bar.io/x', 'https://app.dev.example.com']) expect(!!findMatch(dev, url), url).toBe(true)
    for (const url of ['https://developer.chrome.com/', 'https://devdocs.io/', 'https://foo.com/dev/x', 'https://example.dev/']) expect(!!findMatch(dev, url), url).toBe(false)
  })
  it('makes a page pattern without /edit, and none for a front page', () => {
    expect(pagePattern(new URL('https://docs.google.com/document/d/abc/edit#h'))).toBe('docs.google.com/document/d/abc*')
    expect(catches(['docs.google.com/document/d/abc*'], 'https://docs.google.com/document/d/abc/view')).toBe(true)
    expect(pagePattern(new URL('http://localhost:5173/'))).toBe('localhost:5173')
    expect(pagePattern(new URL('https://example.com/'))).toBeUndefined()
  })
})
