import { describe, expect, it } from 'vitest'
import { addressKey, clip, compactTabs, decodeDataUrl, matches, mergeFind, renderCapabilities, renderFind, renderTabs, shortUrl } from '../../../bridge/listing.mjs'

const raw = [
  { id: 11, windowId: 1, active: true, pinned: true, groupId: -1, title: 'Inbox (3) - Mail', url: 'https://mail.example.com/inbox' },
  { id: 12, windowId: 1, active: false, pinned: false, groupId: 7, title: 'Design doc: tides', url: 'https://docs.example.com/d/tides#intro' },
  { id: 21, windowId: 2, active: true, pinned: false, groupId: -1, title: 'A'.repeat(200), url: `https://www.example.com/${'x'.repeat(200)}` },
]
const groups = [{ id: 7, title: 'Docs', color: 'blue' }]

describe('tabs', () => {
  const tabs = compactTabs(raw, groups)
  it('keeps what an assistant needs, with group titles', () => {
    expect(tabs[1]).toEqual({ id: 12, windowId: 1, active: false, pinned: false, group: 'Docs', title: 'Design doc: tides', url: 'https://docs.example.com/d/tides#intro' })
    expect(tabs[0].group).toBeNull()
    expect(compactTabs([{ id: 1, windowId: 1, groupId: 9, title: 't', url: 'u' }], [{ id: 9, title: '', color: 'red' }])[0].group).toBe('(red group)')
  })
  it('searches title and address, every word, any case', () => {
    expect(tabs.filter(t => matches(t, 'TIDES docs')).map(t => t.id)).toEqual([12])
    expect(tabs.filter(t => matches(t, 'mail.example')).map(t => t.id)).toEqual([11])
    expect(tabs.filter(t => matches(t, '')).length).toBe(3)
    expect(tabs.filter(t => matches(t, 'nowhere')).length).toBe(0)
  })
  it('prints one short line per tab, by window', () => {
    const text = renderTabs(tabs, { focusedWindowId: 2 })
    expect(text).toContain('Window 1: 2 tabs')
    expect(text).toContain('Window 2 (focused): 1 tab')
    expect(text).toMatch(/ 11 \* pinned Inbox \(3\) - Mail — mail\.example\.com\/inbox/)
    expect(text).toMatch(/ 12 +\[Docs\] Design doc: tides — docs\.example\.com/)
    for (const line of text.split('\n')) expect(line.length, line).toBeLessThan(200)
    expect(renderTabs([], { search: 'x' })).toBe('No open tab matches "x".')
  })
  it('cuts long titles and addresses', () => {
    expect(clip('a b  c', 10)).toBe('a b c')
    expect(clip('x'.repeat(20), 10)).toBe(`${'x'.repeat(9)}…`)
    const u = shortUrl(`https://www.example.com/${'a'.repeat(100)}/end`, 40)
    expect(u.length).toBe(40)
    expect(u.startsWith('example.com/')).toBe(true)
    expect(u.endsWith('/end')).toBe(true)
  })
})

describe('find', () => {
  it('groups by source, open tabs first, without repeating an address', () => {
    const merged = mergeFind({
      tabs: { items: [{ id: 12, title: 'Design doc', url: 'https://docs.example.com/d/tides#intro' }] },
      bookmarks: { items: [{ title: 'Tides doc', url: 'https://docs.example.com/d/tides/' }, { title: 'Tide tables', url: 'https://tides.example.org/' }] },
      history: { skipped: true },
    })
    expect(merged.results.tabs).toHaveLength(1)
    expect(merged.results.bookmarks.map((b: { url: string }) => b.url)).toEqual(['https://tides.example.org/'])
    expect(merged.status).toEqual({ tabs: '1 found', bookmarks: '1 found', history: 'skipped (capability off)' })
    const text = renderFind('tides', merged)
    expect(text).toContain('Open tabs: 1 found')
    expect(text).toContain('History (last 90 days): skipped (capability off)')
    expect(text).toContain('(tab 12)')
  })
  it('limits each source and says how many there were; a failing source does not hide the others', () => {
    const many = Array.from({ length: 15 }, (_, i) => ({ title: `p${i}`, url: `https://e.example/${i}`, lastVisitTime: 0, visitCount: 2 }))
    const merged = mergeFind({ tabs: { error: 'boom' }, history: { items: many } }, 5)
    expect(merged.results.history).toHaveLength(5)
    expect(merged.status).toEqual({ tabs: 'failed: boom', history: '15 found, showing 5' })
    expect(renderFind('p', mergeFind({}))).toBe('Nothing found for "p".')
  })
  it('compares addresses without their fragment or trailing slash', () => {
    expect(addressKey('https://A.example.com/x/#top')).toBe(addressKey('https://a.example.com/x'))
    expect(addressKey('not a url')).toBe('not a url')
  })
})

describe('screenshot', () => {
  it('decodes the picture the browser returns', () => {
    const { type, bytes } = decodeDataUrl(`data:image/png;base64,${Buffer.from('PNGDATA').toString('base64')}`)
    expect(type).toBe('image/png')
    expect(bytes.toString()).toBe('PNGDATA')
    expect(() => decodeDataUrl('nope')).toThrow()
  })
})

describe('renderCapabilities', () => {
  it('says what this client may do, and why it may be less than usual', () => {
    const text = renderCapabilities({ client: 'codex', capabilities: [{ id: 'tabs', title: 'Tabs and windows', on: true }, { id: 'read', title: 'Read page content', on: false }], limitedByRule: true, confirmInBrowser: true, recipes: 2 })
    expect(text).toContain('As "codex" you may use: Tabs and windows [tabs].')
    expect(text).toContain('Not for you now: Read page content [read].')
    expect(text).toContain('set a limit')
    expect(text).toContain('confirmed by the user in the browser')
    expect(text).toContain('Recipes: 2')
    const none = renderCapabilities({ client: 'x', capabilities: [{ id: 'tabs', title: 'Tabs and windows', on: false }], limitedByRule: false })
    expect(none).toContain('nothing but status and capabilities')
    expect(none).not.toContain('limit')
  })
})
