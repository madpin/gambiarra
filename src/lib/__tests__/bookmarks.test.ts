import { describe, expect, it } from 'vitest'
import { normalizeSettings } from '../../core/settings'
import { featureNeeds } from '../config'
import { type BookmarkNode, type LinkVerdict, addRemoved, bookmarksReport, linkReport, checkable, looksOffline, findDuplicateBookmarks, findEmptyFolders, flattenBookmarks, inBatches, isRemovableEmptyFolder, normalizeRemoved, planFolderMoves, REMOVED_LIMIT, removedKey, verdictFor } from '../bookmarks'
import { compileGroups } from '../match'

const tree: BookmarkNode[] = [{
  id: '0', title: '', children: [
    { id: '1', parentId: '0', title: 'Bookmarks bar', children: [
      { id: '10', parentId: '1', title: 'GitHub', url: 'https://github.com/?utm_source=x', dateAdded: 5 },
      { id: '11', parentId: '1', title: 'Work', children: [
        { id: '110', parentId: '11', title: 'GitHub again', url: 'https://github.com', dateAdded: 1 },
        { id: '111', parentId: '11', title: 'Nothing here', children: [{ id: '1110', parentId: '111', title: 'Deeper', children: [] }] },
      ] },
      { id: '12', parentId: '1', title: 'Empty', children: [] },
    ] },
    { id: '2', parentId: '0', title: 'Other bookmarks', children: [
      { id: '20', parentId: '2', title: 'News', url: 'https://news.example.com/a', dateAdded: 2 },
      { id: '21', parentId: '2', title: 'Script', url: 'javascript:alert(1)', dateAdded: 2 },
      { id: '22', parentId: '2', title: 'Script', url: 'javascript:alert(1)', dateAdded: 3 },
    ] },
    { id: '3', parentId: '0', title: 'Managed', unmodifiable: 'managed', children: [
      { id: '30', parentId: '3', title: 'Policy', url: 'https://github.com/', dateAdded: 9 },
      { id: '31', parentId: '3', title: 'Policy folder', children: [] },
    ] },
  ],
}]

describe('flattenBookmarks', () => {
  it('lists bookmarks with their folder path, which are loose, and which are locked', () => {
    const { bookmarks, folders } = flattenBookmarks(tree)
    expect(bookmarks.map(b => b.id)).toEqual(['10', '110', '20', '21', '22', '30'])
    expect(bookmarks.find(b => b.id === '110')).toMatchObject({ path: ['Bookmarks bar', 'Work'], loose: false, locked: false })
    expect(bookmarks.find(b => b.id === '10')).toMatchObject({ path: ['Bookmarks bar'], loose: true })
    expect(bookmarks.find(b => b.id === '30')?.locked).toBe(true)
    expect(folders.map(f => f.id)).toEqual(['11', '111', '1110', '12', '31'])
  })
})

describe('findDuplicateBookmarks', () => {
  it('finds bookmarks to the same page (tracking and trailing slash ignored), keeps the oldest, never offers locked ones', () => {
    const sets = findDuplicateBookmarks(flattenBookmarks(tree).bookmarks)
    const github = sets.find(s => s.keep.id === '110')!
    expect(github.extras.map(e => e.id)).toEqual(['10'])
    // Other addresses must be identical
    expect(sets.find(s => s.keep.id === '21')?.extras.map(e => e.id)).toEqual(['22'])
    expect(sets.flatMap(s => s.extras).some(e => e.id === '30')).toBe(false)
  })
})

describe('findEmptyFolders', () => {
  it('lists the outermost empty folders only, never top folders or locked ones', () => {
    expect(findEmptyFolders(tree).map(f => f.id)).toEqual(['111', '12'])
    expect(findEmptyFolders([{ id: '0', title: '', children: [{ id: '1', parentId: '0', title: 'Bookmarks bar', children: [] }] }])).toEqual([])
  })
  it('re-checks before removing', () => {
    expect(isRemovableEmptyFolder({ id: '12', title: 'Empty', children: [] }, '1', '0')).toBe(true)
    expect(isRemovableEmptyFolder({ id: '12', title: 'x', children: [{ id: 'n', title: 'new', url: 'https://a.com' }] }, '1', '0')).toBe(false)
    expect(isRemovableEmptyFolder({ id: '1', title: 'Bookmarks bar', children: [] }, '0', '0')).toBe(false)
    expect(isRemovableEmptyFolder({ id: 'x', title: 'Policy', unmodifiable: 'managed', children: [] }, '3', '0')).toBe(false)
    expect(isRemovableEmptyFolder({ id: 'b', title: 'a bookmark', url: 'https://a.com' }, '1', '0')).toBe(false)
  })
})

describe('checking links', () => {
  it('checks public web addresses only', () => {
    expect(checkable('https://example.com/a')).toBe(true)
    for (const url of ['http://localhost:3000', 'http://10.0.0.1/', 'http://192.168.1.1', 'https://wiki.corp/x', 'http://printer.local', 'http://intranet/', 'javascript:alert(1)', 'file:///x', 'chrome://settings', 'nonsense'])
      expect(checkable(url), url).toBe(false)
  })
  it('warns instead of listing when most sites did not answer', () => {
    expect(looksOffline(['unreachable', 'timeout', 'unreachable', 'ok', 'unreachable'])).toBe(true)
    expect(looksOffline(['unreachable', 'ok', 'ok', 'ok', 'missing'])).toBe(false)
    expect(looksOffline(['unreachable', 'unreachable'])).toBe(false) // too few to say
  })
  it('calls a page gone only on 404 and 410', () => {
    expect(verdictFor(404)).toBe('missing')
    expect(verdictFor(410)).toBe('missing')
    for (const status of [0, 200, 301, 401, 403, 429, 500, 503]) expect(verdictFor(status)).toBe('ok')
  })
  it('runs at most `limit` at a time, in order, reporting progress', async () => {
    let running = 0
    let peak = 0
    const progress: number[] = []
    const results = await inBatches([1, 2, 3, 4, 5], 2, async n => {
      running++
      peak = Math.max(peak, running)
      await new Promise(r => setTimeout(r, 5))
      running--
      return n * 10
    }, done => progress.push(done))
    expect(results).toEqual([10, 20, 30, 40, 50])
    expect(peak).toBe(2)
    expect(progress).toEqual([1, 2, 3, 4, 5])
  })
})

describe('planFolderMoves', () => {
  it('moves loose bookmarks that match a group into a folder named after it, and nothing already in a folder', () => {
    const groups = compileGroups([
      { id: 'g', title: 'Code ', color: 'blue', matchers: ['github.com'], options: { strict: false, merge: false, newWindow: false, sort: 'none', sortDirection: 'asc' } },
    ] as never)
    const moves = planFolderMoves(flattenBookmarks(tree).bookmarks, groups)
    expect(moves).toEqual([{ id: '10', title: 'GitHub', url: 'https://github.com/?utm_source=x', folder: 'Code', parentId: '1', from: ['Bookmarks bar'] }])
  })
})

describe('the removed list', () => {
  it('keeps valid entries, newest first, capped', () => {
    const entry = { title: 't', url: 'https://a.com', path: ['Bar'], parentId: '1', index: 2, removedAt: 7 }
    expect(normalizeRemoved([entry, { url: '' }, 'x', { url: 'https://b.com', index: 1.5 }])).toEqual([entry, { title: '', url: 'https://b.com', path: [], parentId: '', index: 0, removedAt: 0 }])
    const many = Array.from({ length: REMOVED_LIMIT }, (_, i) => ({ ...entry, removedAt: i }))
    const list = addRemoved(many, [{ ...entry, removedAt: 999 }])
    expect(list).toHaveLength(REMOVED_LIMIT)
    expect(list[0].removedAt).toBe(999)
    expect(removedKey(entry)).toBe('7|1|2|https://a.com')
    // Two copies of one address removed in one press are told apart
    expect(removedKey({ ...entry, index: 3 })).not.toBe(removedKey(entry))
  })
  it('a removal as large as the limit keeps every one of its own bookmarks', () => {
    const old = Array.from({ length: REMOVED_LIMIT }, (_, i) => ({ title: '', url: `https://old/${i}`, path: [], parentId: '1', index: i, removedAt: 1 }))
    const batch = old.map(e => ({ ...e, url: e.url.replace('old', 'new'), removedAt: 2 }))
    const list = normalizeRemoved(addRemoved(old, batch))
    expect(list).toHaveLength(REMOVED_LIMIT)
    expect(list.every(e => e.removedAt === 2)).toBe(true)
  })
})

describe('the setting', () => {
  it('is off by default, and needs the bookmarks permission, so an assistant cannot switch it on', () => {
    expect(normalizeSettings(undefined).bookmarks).toEqual({ enabled: false })
    expect(featureNeeds.bookmarks).toEqual({ permissions: ['bookmarks'] })
  })
})

describe('the report for assistants', () => {
  const groups = compileGroups([
    { id: 'g', title: 'Code', color: 'blue', matchers: ['github.com'], options: { strict: false, merge: false, newWindow: false, sort: 'none', sortDirection: 'asc' } },
  ] as never)
  it('lists duplicates with the one kept, empty folders and sort suggestions, with readable paths', () => {
    const r = bookmarksReport(tree, groups)
    expect(r.bookmarks).toBe(6)
    const github = r.duplicates.find(d => d.keep.id === '110')!
    expect(github.keep).toEqual({ id: '110', title: 'GitHub again', url: 'https://github.com', path: 'Bookmarks bar / Work' })
    // The managed copy is never offered for removal
    expect(github.extras.map(b => b.id)).toEqual(['10'])
    expect(r.emptyFolders).toEqual(expect.arrayContaining([{ id: '12', title: 'Empty', path: 'Bookmarks bar / Empty' }, { id: '111', title: 'Nothing here', path: 'Bookmarks bar / Work / Nothing here' }]))
    expect(r.emptyFolders.map(f => f.id)).not.toContain('31')
    expect(r.sortSuggestions).toEqual([{ id: '10', title: 'GitHub', url: 'https://github.com/?utm_source=x', folder: 'Code', from: 'Bookmarks bar' }])
  })
  it('reports links that are gone or unreachable, and what was not checked', () => {
    const { bookmarks } = flattenBookmarks(tree)
    const candidates = bookmarks.slice(0, 4)
    const verdicts: LinkVerdict[] = ['missing', 'timeout', 'ok', 'skipped']
    const r = linkReport(candidates, verdicts, true)
    expect(r).toMatchObject({ checked: 3, notChecked: 1, canTellMissing: true, offline: false })
    expect(r.missing.map(b => [b.id, b.verdict])).toEqual([[candidates[0].id, 'missing']])
    expect(r.unreachable.map(b => [b.id, b.verdict])).toEqual([[candidates[1].id, 'timeout']])
    expect(r).not.toHaveProperty('warning')
    expect(linkReport(candidates, verdicts, false).note).toContain('Read page content')
  })
  it('warns instead of accusing the bookmarks when most sites fail at once', () => {
    const many = Array.from({ length: 6 }, (_, i) => ({ ...flattenBookmarks(tree).bookmarks[0], id: String(i) }))
    const r = linkReport(many, ['unreachable', 'unreachable', 'timeout', 'unreachable', 'ok', 'ok'], true)
    expect(r.offline).toBe(true)
    expect(r.warning).toContain('offline')
  })
})
