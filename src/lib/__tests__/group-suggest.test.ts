import { describe, expect, it } from 'vitest'
import { newGroup } from '../groups'
import { compileGroups, findMatch, isValidPattern } from '../match'
import { type OpenTab, suggestGroups } from '../group-suggest'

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
