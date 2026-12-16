import { describe, expect, it } from 'vitest'
import { ANY_WEB_PAGE, countExtras, defaultDuplicateOptions, duplicateKey, duplicatesOf, findDuplicates, ignoredNavigation, inPreventScope, normalizePageRules, openCopyOf, preventFilter, type DupTab, type PageRule, type PreventOptions } from '../duplicates'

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

describe('site rules', () => {
  const on = defaultDuplicateOptions()
  const same = (a: string, b: string) => expect(duplicateKey(a, false, on)).toBe(duplicateKey(b, false, on))
  const differ = (a: string, b: string) => expect(duplicateKey(a, false, on)).not.toBe(duplicateKey(b, false, on))

  it('one Google Doc is one page, whatever follows its id', () => {
    const id = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-xy'
    const doc = `https://docs.google.com/document/d/${id}/edit`
    for (const other of [
      `https://docs.google.com/document/d/${id}/edit?tab=t.0`,
      `https://docs.google.com/document/d/${id}/edit?usp=sharing`,
      `https://docs.google.com/document/d/${id}/view#heading=h.abc123`,
      `https://docs.google.com/document/u/1/d/${id}/edit`,
      `https://docs.google.com/document/d/${id}`,
      `https://docs.google.com/a/example.com/document/d/${id}/preview`,
      `https://docs.google.com/open?id=${id}`,
      `https://drive.google.com/open?id=${id}`,
    ]) same(doc, other)
    same(`https://docs.google.com/spreadsheets/d/${id}/edit#gid=0`, `https://docs.google.com/spreadsheets/d/${id}/edit?gid=123#gid=123`)
    same(`https://drive.google.com/file/d/${id}/view?usp=drive_link`, `https://drive.google.com/file/u/0/d/${id}/preview`)
    same(`https://drive.google.com/drive/folders/${id}`, `https://drive.google.com/drive/u/2/folders/${id}?resourcekey=x`)
    differ(doc, `https://docs.google.com/document/d/${id.replace('1', '2')}/edit`)
  })
  it('leaves Google pages that are not one document alone', () => {
    differ('https://docs.google.com/document/u/0/', 'https://docs.google.com/document/u/1/')
    expect(duplicateKey('https://docs.google.com/document/u/0/', false, on)).toMatch(/^https:/)
  })
  it('one YouTube video is one page', () => {
    same('https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ?t=42')
    same('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1&index=3', 'https://m.youtube.com/watch?v=dQw4w9WgXcQ')
    same('https://www.youtube.com/shorts/dQw4w9WgXcQ', 'https://www.youtube.com/embed/dQw4w9WgXcQ')
    differ('https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=aaaaaaaaaaa')
    differ('https://www.youtube.com/', 'https://www.youtube.com/feed/subscriptions')
  })
  it('one Jira issue is one page, per Jira', () => {
    same('https://acme.atlassian.net/browse/ABC-123', 'https://acme.atlassian.net/browse/abc-123/')
    same('https://acme.atlassian.net/browse/ABC-123', 'https://acme.atlassian.net/jira/software/c/projects/ABC/boards/7?selectedIssue=ABC-123')
    same('https://jira.example.org/browse/OPS-9', 'https://jira.example.org/browse/OPS-9?focusedCommentId=1')
    differ('https://acme.atlassian.net/browse/ABC-123', 'https://other.atlassian.net/browse/ABC-123')
    differ('https://acme.atlassian.net/browse/ABC-123', 'https://acme.atlassian.net/browse/ABC-124')
    expect(duplicateKey('https://example.com/browse/shoes', false, on)).toMatch(/^https:/)
  })
  it('one GitHub pull request or issue is one page', () => {
    same('https://github.com/Owner/Repo/pull/42', 'https://github.com/owner/repo/pull/42/files?diff=split')
    same('https://github.com/o/r/pull/42/commits', 'https://github.com/o/r/issues/42#issuecomment-1')
    differ('https://github.com/o/r/pull/42', 'https://github.com/o/r/pull/43')
    differ('https://github.com/o/r/pull/42', 'https://github.com/o/other/pull/42')
    expect(duplicateKey('https://github.com/o/r/pulls', false, on)).toMatch(/^https:/)
  })
  it('one GitLab merge request or issue is one page, on any GitLab', () => {
    same('https://gitlab.example.com/group/sub/proj/-/merge_requests/7', 'https://gitlab.example.com/group/sub/proj/-/merge_requests/7/diffs?commit_id=a')
    same('https://code.example.net/g/p/-/issues/3', 'https://code.example.net/g/p/-/work_items/3')
    differ('https://code.example.net/g/p/-/issues/3', 'https://code.example.net/g/p/-/merge_requests/3')
    differ('https://code.example.net/g/p/-/merge_requests/3', 'https://code.example.net/g/q/-/merge_requests/3')
  })
  it('only applies the rules that are on', () => {
    const off = { sites: [], rules: [] }
    expect(duplicateKey('https://youtu.be/dQw4w9WgXcQ?t=1', false, off)).not.toBe(duplicateKey('https://youtu.be/dQw4w9WgXcQ?t=2', false, off))
    expect(duplicateKey('https://youtu.be/dQw4w9WgXcQ?t=1')).toBe('https://youtu.be/dQw4w9WgXcQ?t=1')
  })
})

describe('your own rules', () => {
  const rule = (over: Partial<PageRule> = {}): PageRule => ({ id: 'r', enabled: true, host: 'tracker.example.com', pattern: '/tickets/(\\d+)', ...over })
  const key = (url: string, r = rule()) => duplicateKey(url, false, { rules: [r] })
  it('names the page by what the groups capture', () => {
    expect(key('https://tracker.example.com/tickets/42')).toBe(key('https://tracker.example.com/tickets/42/edit?tab=log'))
    expect(key('https://tracker.example.com/tickets/42')).not.toBe(key('https://tracker.example.com/tickets/43'))
  })
  it('applies only on its site, when on, and when valid', () => {
    expect(key('https://other.com/tickets/42')).toMatch(/^https:/)
    expect(key('https://a.tracker.example.com/tickets/42')).toMatch(/^rule:/)
    expect(key('https://tracker.example.com/tickets/42', rule({ enabled: false }))).toMatch(/^https:/)
    expect(key('https://tracker.example.com/tickets/42', rule({ pattern: '(' }))).toMatch(/^https:/)
    expect(key('https://tracker.example.com/tickets/42', rule({ pattern: '' }))).toMatch(/^https:/)
  })
  it('wins over the built-in rules', () => {
    expect(duplicateKey('https://github.com/o/r/pull/1', false, { sites: ['github'], rules: [rule({ host: 'github.com', pattern: 'github\\.com/([^/]+)' })] })).toBe('rule:r:o')
  })
  it('keeps only well-formed rules', () => {
    expect(normalizePageRules([{ id: 'a', host: '*.Example.com', pattern: 'x' }, { host: 'b.com' }, null, 'x'])).toEqual([{ id: 'a', enabled: true, host: 'example.com', pattern: 'x' }])
    expect(normalizePageRules('nope')).toEqual([])
  })
})

describe('preventing duplicates', () => {
  const prevent = (over: Partial<PreventOptions> = {}): PreventOptions => ({ ...defaultDuplicateOptions(), prevent: true, scope: 'sites', hosts: [], exceptHosts: [], sameTab: 'back', ...over })
  const doc = 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOp/edit'

  it('listens to nothing when off', () => {
    expect(preventFilter(prevent({ prevent: false }))).toBeUndefined()
    expect(preventFilter(prevent({ sites: [], rules: [], hosts: [] }))).toBeUndefined()
  })
  it('listens to the sites with a rule and the listed ones, or to every web page', () => {
    const urls = preventFilter(prevent({ sites: ['google'], hosts: ['notion.so'], rules: [{ id: 'r', enabled: true, host: 'x.com', pattern: 'a' }, { id: 's', enabled: false, host: 'y.com', pattern: 'a' }] }))!.url
    expect(urls).toContainEqual({ hostEquals: 'docs.google.com', schemes: ['http', 'https'] })
    expect(urls).toContainEqual({ hostSuffix: 'notion.so', schemes: ['http', 'https'] })
    expect(urls).toContainEqual({ hostSuffix: 'x.com', schemes: ['http', 'https'] })
    expect(urls).not.toContainEqual(expect.objectContaining({ hostSuffix: 'y.com' }))
    expect(preventFilter(prevent({ scope: 'all' }))).toEqual(ANY_WEB_PAGE)
  })
  it('acts only on pages in its scope', () => {
    expect(inPreventScope(doc, prevent())).toBe(true)
    expect(inPreventScope('https://example.com/a', prevent())).toBe(false)
    expect(inPreventScope('https://www.notion.so/a', prevent({ hosts: ['notion.so'] }))).toBe(true)
    expect(inPreventScope('https://docs.google.com/document/u/0/', prevent())).toBe(false)
    expect(inPreventScope(doc, prevent({ sites: [] }))).toBe(false)
    expect(inPreventScope('https://example.com/a', prevent({ scope: 'all' }))).toBe(true)
    expect(inPreventScope('https://mail.google.com/a', prevent({ scope: 'all', exceptHosts: ['google.com'] }))).toBe(false)
    expect(inPreventScope('chrome://settings', prevent({ scope: 'all' }))).toBe(false)
    expect(inPreventScope(doc, prevent({ prevent: false }))).toBe(false)
  })
  it('switches to the copy used most recently, in the same kind of window', () => {
    const me = tab(9, `${doc}?tab=t.0`, { active: true })
    const tabs = [me, tab(1, doc, { lastAccessed: 5 }), tab(2, `${doc}#heading=h.x`, { lastAccessed: 8 }), tab(3, doc, { incognito: true, lastAccessed: 99 }), tab(4, 'https://example.com/')]
    expect(openCopyOf(me, tabs, prevent())?.id).toBe(2)
    expect(openCopyOf(me, [me, tab(5, doc, { windowId: 2 })], prevent({ allWindows: false }))).toBeUndefined()
    expect(openCopyOf(me, [me], prevent())).toBeUndefined()
    expect(openCopyOf(tab(8, 'chrome://newtab'), [tab(7, 'chrome://newtab')], prevent())).toBeUndefined()
  })
  it('leaves reloads, back and forward, frames and start pages alone', () => {
    expect(ignoredNavigation('link', [])).toBe(false)
    expect(ignoredNavigation('typed', ['from_address_bar'])).toBe(false)
    expect(ignoredNavigation('reload', [])).toBe(true)
    expect(ignoredNavigation('link', ['forward_back'])).toBe(true)
    expect(ignoredNavigation('auto_subframe', [])).toBe(true)
    expect(ignoredNavigation('start_page', [])).toBe(true)
  })
  it('tells private windows apart when closing copies', () => {
    expect(findDuplicates([tab(1, 'https://a.com/'), tab(2, 'https://a.com/', { incognito: true })])).toEqual([])
  })
})
