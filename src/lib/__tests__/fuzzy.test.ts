import { describe, expect, it } from 'vitest'
import { asAddress, type Candidate, editDistance, fields, itemScore, normalize, queryWords, rank, urlText, wordScore } from '../fuzzy'

describe('normalize', () => {
  it('lowercases and drops accents', () => {
    expect(normalize('Café Ação')).toBe('cafe acao')
  })
})

describe('urlText', () => {
  it('keeps the host without www and the path, never the scheme or query', () => {
    expect(urlText('https://www.github.com/madpin/gambiarra?tab=1#x')).toEqual({ host: 'github.com', path: '/madpin/gambiarra' })
    expect(urlText('https://example.com/')).toEqual({ host: 'example.com', path: '' })
    expect(urlText(undefined)).toEqual({ host: '', path: '' })
  })
})

describe('editDistance', () => {
  it('counts inserts, deletes, changes and swapped neighbours', () => {
    expect(editDistance('github', 'github')).toBe(0)
    expect(editDistance('gihtub', 'github')).toBe(1)
    expect(editDistance('githb', 'github')).toBe(1)
    expect(editDistance('gitlab', 'github')).toBe(2)
  })
  it('gives up past the limit', () => {
    expect(editDistance('abcdef', 'uvwxyz', 1)).toBe(2)
    expect(editDistance('a', 'abcdef', 2)).toBe(3)
  })
})

describe('wordScore', () => {
  it('ranks the start over a word start over the middle', () => {
    const start = wordScore('tab', 'tab groups')
    const wordStart = wordScore('gro', 'tab groups')
    const middle = wordScore('roup', 'tab groups')
    expect(start).toBe(1)
    expect(wordStart).toBeGreaterThan(middle)
    expect(middle).toBeGreaterThan(0)
  })
  it('matches initials', () => {
    expect(wordScore('tg', 'tab groups')).toBeGreaterThan(0.5)
  })
  it('matches letters in order, but not scattered ones', () => {
    expect(wordScore('gthb', 'github')).toBeGreaterThan(0)
    expect(wordScore('gb', 'a girl with a red balloon and more')).toBe(0)
  })
  it('matches similar words only once the word is long enough', () => {
    expect(wordScore('gihtub', 'github issues')).toBeGreaterThan(0)
    expect(wordScore('bookmakrs', 'bookmarks')).toBeGreaterThan(0)
    expect(wordScore('cta', 'cat')).toBe(0)
    expect(wordScore('xyzw', 'github')).toBe(0)
  })
  it('matches the start of a word typed with a typo', () => {
    expect(wordScore('githbu', 'github.com')).toBeGreaterThan(0)
  })
  it('only matches exactly when not loose', () => {
    expect(wordScore('gthb', 'github', false)).toBe(0)
    expect(wordScore('hub', 'github', false)).toBe(0.7)
  })
})

describe('itemScore', () => {
  const item = fields({ text: 'Pull requests · madpin/gambiarra' }, { text: 'github.com', weight: 0.8 })
  it('needs every word, in any order, in any field', () => {
    expect(itemScore(queryWords('gambiarra pull'), item)).toBeGreaterThan(0)
    expect(itemScore(queryWords('github pull'), item)).toBeGreaterThan(0)
    expect(itemScore(queryWords('pull gitlab'), item)).toBe(0)
  })
  it('prefers the whole phrase as typed', () => {
    expect(itemScore(queryWords('pull requests'), item)).toBeGreaterThan(itemScore(queryWords('requests pull'), item))
  })
})

describe('rank', () => {
  type Item = { id: string }
  const c = (id: string, title: string, over: Partial<Candidate<Item>> = {}): Candidate<Item> => ({ item: { id }, fields: fields({ text: title }), ...over })
  const ids = (r: ReturnType<typeof rank<Item>>) => r.map(s => `${s.section}:${s.items.map(i => i.id).join(',')}`)

  it('lists sections in order: tools, tabs, bookmarks, history', () => {
    const r = rank('git', {
      history: [c('h', 'GitHub')],
      bookmarks: [c('b', 'GitHub stars')],
      tabs: [c('t', 'git docs')],
      tools: [c('x', 'Git tool')],
    })
    expect(ids(r)).toEqual(['tools:x', 'tabs:t', 'bookmarks:b', 'history:h'])
  })
  it('orders by score within a section, then boost', () => {
    const r = rank('docs', { tabs: [c('mid', 'my docs'), c('start', 'docs home'), c('start2', 'docs too', { boost: 5 })] })
    expect(ids(r)).toEqual(['tabs:start2,start,mid'])
  })
  it('lists an address once: an open tab hides its bookmark and history entry', () => {
    const r = rank('mail', {
      tabs: [c('t', 'Mail', { key: 'mail' })],
      bookmarks: [c('b', 'Mail', { key: 'mail' }), c('b2', 'Mail 2', { key: 'mail2' })],
      history: [c('h', 'Mail', { key: 'mail' }), c('h2', 'Mail 2', { key: 'mail2' })],
    })
    expect(ids(r)).toEqual(['tabs:t', 'bookmarks:b2'])
  })
  it('caps each section', () => {
    const many = Array.from({ length: 20 }, (_, i) => c(String(i), `page ${i}`))
    expect(rank('page', { history: many }, { history: 3 })[0].items).toHaveLength(3)
  })
  it('keeps the given order for an empty query', () => {
    expect(ids(rank('', { tools: [c('b', 'B'), c('a', 'A')] }))).toEqual(['tools:b,a'])
  })
  it('finds similar words only when they are long enough', () => {
    expect(ids(rank('bokmarks', { tools: [c('b', 'Bookmarks')] }))).toEqual(['tools:b'])
    expect(rank('bok', { tools: [c('b', 'Bookmarks'), c('x', 'Box')] })[0]?.items.map(i => i.id)).toEqual(['b'])
  })
})

describe('asAddress', () => {
  it('recognizes addresses and adds a scheme', () => {
    expect(asAddress('github.com/madpin')).toEqual({ url: 'https://github.com/madpin', sure: true })
    expect(asAddress('https://a.b/c')).toEqual({ url: 'https://a.b/c', sure: true })
    expect(asAddress('localhost:3000')).toEqual({ url: 'http://localhost:3000', sure: true })
    expect(asAddress('10.0.0.1')).toEqual({ url: 'http://10.0.0.1', sure: true })
  })
  it('is not sure about a bare name with a dot: it may be a file', () => {
    expect(asAddress('package.json')).toEqual({ url: 'https://package.json', sure: false })
    expect(asAddress('github.com')?.sure).toBe(false)
  })
  it('leaves words and sentences alone', () => {
    expect(asAddress('github')).toBeUndefined()
    expect(asAddress('open github.com')).toBeUndefined()
    expect(asAddress('v1.2')).toBeUndefined()
  })
})
