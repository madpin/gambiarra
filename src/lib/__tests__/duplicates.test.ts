import { describe, expect, it } from 'vitest'
import { countExtras, defaultDuplicateOptions, duplicateKey, duplicatesOf, findDuplicates, type DupTab } from '../duplicates'

const tab = (id: number, url: string, extra: Partial<DupTab> = {}): DupTab => ({ id, windowId: 1, url, ...extra })

describe('duplicateKey', () => {
  it('ignores tracking, parameter order, a trailing slash and the case of the host', () => {
    const key = duplicateKey('https://example.com/a/b?x=1&y=2')
    expect(duplicateKey('https://EXAMPLE.com/a/b/?y=2&x=1&utm_source=n')).toBe(key)
    expect(duplicateKey('https://example.com/a/b?x=1&y=2&fbclid=zzz')).toBe(key)
  })
  it('keeps what makes pages different', () => {
    expect(duplicateKey('https://example.com/a')).not.toBe(duplicateKey('https://example.com/b'))
    expect(duplicateKey('https://example.com/a?x=1')).not.toBe(duplicateKey('https://example.com/a?x=2'))
    expect(duplicateKey('https://example.com/a')).not.toBe(duplicateKey('http://example.com/a'))
    expect(duplicateKey('https://example.com/')).not.toBe(duplicateKey('https://example.com/a'))
  })
  it('compares the fragment unless told not to', () => {
    expect(duplicateKey('https://e.com/p#a')).not.toBe(duplicateKey('https://e.com/p#b'))
    expect(duplicateKey('https://e.com/p#a', true)).toBe(duplicateKey('https://e.com/p#b', true))
  })
  it('does not compare browser pages, extension pages, files or nothing', () => {
    for (const url of ['chrome://settings', 'chrome-extension://x/y.html', 'file:///a', 'about:blank', 'nope', '', undefined]) expect(duplicateKey(url)).toBeUndefined()
  })
})

describe('findDuplicates', () => {
  it('keeps the tab you are looking at, then a pinned one, then the most recently used', () => {
    const [byActive] = findDuplicates([tab(1, 'https://a.com/', { lastAccessed: 9 }), tab(2, 'https://a.com', { active: true, lastAccessed: 1 })])
    expect(byActive.keep.id).toBe(2)
    const [byPinned] = findDuplicates([tab(1, 'https://a.com/', { lastAccessed: 9 }), tab(2, 'https://a.com', { pinned: true, lastAccessed: 1 })])
    expect(byPinned.keep.id).toBe(2)
    const [byRecent] = findDuplicates([tab(1, 'https://a.com/', { lastAccessed: 1 }), tab(2, 'https://a.com', { lastAccessed: 5 }), tab(3, 'https://a.com', { lastAccessed: 3 })])
    expect(byRecent.keep.id).toBe(2)
    expect(byRecent.extras.map(t => t.id).sort()).toEqual([1, 3])
  })
  it('falls back to the lowest id when nothing else separates the tabs', () => {
    const [set] = findDuplicates([tab(5, 'https://a.com/'), tab(4, 'https://a.com/')])
    expect(set.keep.id).toBe(4)
  })
  it('never offers pinned or audible tabs for closing', () => {
    const sets = findDuplicates([tab(1, 'https://a.com/', { active: true }), tab(2, 'https://a.com/', { pinned: true }), tab(3, 'https://a.com/', { audible: true }), tab(4, 'https://a.com/')])
    expect(sets[0].extras.map(t => t.id)).toEqual([4])
  })
  it('finds nothing when every tab is different, and ignores pages it does not compare', () => {
    expect(findDuplicates([tab(1, 'https://a.com/'), tab(2, 'https://b.com/'), tab(3, 'chrome://x'), tab(4, 'chrome://x')])).toEqual([])
  })
  it('can look at each window on its own', () => {
    const tabs = [tab(1, 'https://a.com/'), tab(2, 'https://a.com/', { windowId: 2 })]
    expect(countExtras(findDuplicates(tabs))).toBe(1)
    expect(findDuplicates(tabs, { ...defaultDuplicateOptions(), allWindows: false })).toEqual([])
  })
  it('does not treat fragments as the same unless asked', () => {
    const tabs = [tab(1, 'https://a.com/p#a'), tab(2, 'https://a.com/p#b')]
    expect(findDuplicates(tabs)).toEqual([])
    expect(countExtras(findDuplicates(tabs, { ...defaultDuplicateOptions(), ignoreHash: true }))).toBe(1)
  })
})

describe('duplicatesOf', () => {
  it('lists the other tabs of the same page, never the tab itself or protected ones', () => {
    const me = tab(1, 'https://a.com/x?utm_medium=m')
    const others = duplicatesOf(me, [me, tab(2, 'https://a.com/x'), tab(3, 'https://a.com/x', { pinned: true }), tab(4, 'https://a.com/y')])
    expect(others.map(t => t.id)).toEqual([2])
  })
  it('is empty for a page that is not compared', () => {
    expect(duplicatesOf(tab(1, 'chrome://x'), [tab(1, 'chrome://x'), tab(2, 'chrome://x')])).toEqual([])
  })
})
