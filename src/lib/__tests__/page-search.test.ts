import { describe, expect, it } from 'vitest'
import { manifest } from '../../../scripts/manifest.mjs'
import { describeEnter, describeResult, enterAction, flattenBookmarks, markMatches, searchPages, xml } from '../page-search'

const now = Date.UTC(2026, 11, 11)
const day = 864e5
const sources = {
  tabs: [
    { id: 1, windowId: 9, url: 'https://github.com/madpin/gambiarra/issues', title: 'Issues · madpin/gambiarra', lastAccessed: now - 1000 },
    { id: 2, windowId: 9, url: 'https://news.example.com/', title: 'News', lastAccessed: now },
  ],
  bookmarks: flattenBookmarks([{ title: '', children: [{ title: 'Work', children: [{ title: 'Gambiarra issues', url: 'https://github.com/madpin/gambiarra/issues' }, { title: 'Grafana', url: 'https://grafana.example.com/d/payments' }] }] }]),
  history: [
    { url: 'https://grafana.example.com/d/payments', title: 'Payments dashboard', visitCount: 50, lastVisitTime: now - day },
    { url: 'https://grafana.example.com/d/old', title: 'Old dashboard', visitCount: 50, lastVisitTime: now - 300 * day },
    { url: 'https://grafana.example.com/d/new', title: 'New dashboard', visitCount: 3, lastVisitTime: now - day },
  ],
}

describe('searchPages', () => {
  it('finds fuzzily, an open tab before its bookmark, each page once', () => {
    const results = searchPages('gthb iss', sources, { now })
    expect(results).toEqual([{ kind: 'tab', url: 'https://github.com/madpin/gambiarra/issues', title: 'Issues · madpin/gambiarra', tabId: 1, windowId: 9 }])
  })
  it('finds bookmarks by folder, and ranks history by visits and how recent they are', () => {
    expect(searchPages('work grafana', sources, { now })[0]).toMatchObject({ kind: 'bookmark', folder: 'Work' })
    expect(searchPages('dashboard', sources, { now }).map(r => r.url)).toEqual(['https://grafana.example.com/d/payments', 'https://grafana.example.com/d/new', 'https://grafana.example.com/d/old'])
  })
  it('keeps to the limit, and finds nothing for nothing', () => {
    expect(searchPages('dashboard', sources, { now, limit: 2 })).toHaveLength(2)
    expect(searchPages('  ', sources, { now })).toEqual([])
    expect(searchPages('zzzz', {}, { now })).toEqual([])
  })
})

describe('what the address bar shows', () => {
  it('escapes the text and marks the words typed', () => {
    expect(xml(`<a href="x">Tom & Jerry's</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&apos;s&lt;/a&gt;')
    expect(markMatches('Payments <dashboard>', 'pay dash')).toBe('<match>Pay</match>ments &lt;<match>dash</match>board&gt;')
    expect(markMatches('abc', 'x')).toBe('abc')
  })
  it('says what each line is', () => {
    const [tab] = searchPages('gthb iss', sources, { now })
    expect(describeResult(tab, 'issues')).toBe('<dim>Switch to tab</dim> <match>Issues</match> · madpin/gambiarra <url>github.com/madpin/gambiarra/<match>issues</match></url>')
  })
  it('Enter: an address beyond doubt, else the best page, else a site name, else the web', () => {
    const results = searchPages('news', sources, { now })
    expect(enterAction('https://x.com/a', results, true)).toEqual({ kind: 'address', url: 'https://x.com/a' })
    expect(enterAction('news', results, true)).toMatchObject({ kind: 'page', page: { tabId: 2 } })
    expect(enterAction('example.org', [], true)).toEqual({ kind: 'address', url: 'https://example.org' })
    expect(enterAction('weather lisbon', [], true)).toEqual({ kind: 'web', text: 'weather lisbon' })
    expect(enterAction('weather lisbon', [], false)).toEqual({ kind: 'none' })
    expect(describeEnter({ kind: 'web', text: 'a<b' }, 'a<b')).toBe('<dim>Search the web for</dim> a&lt;b')
    expect(describeEnter({ kind: 'none' }, 'zz')).toBe('Nothing found for zz')
  })
})

describe('the keyword', () => {
  it('is in the manifest: g, or the one the installed copy is built with', () => {
    expect(manifest('chromium').omnibox).toEqual({ keyword: 'g' })
    expect(manifest('chromium', { keyword: 'gg' }).omnibox).toEqual({ keyword: 'gg' })
    expect(manifest('gecko', { keyword: 'gg' }).omnibox).toEqual({ keyword: 'gg' })
  })
})
