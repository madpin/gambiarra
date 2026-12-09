import { describe, expect, it } from 'vitest'
import { MAX_SESSIONS, addSession, buildSession, defaultSessionName, describeSession, isRestorable, normalizeSessions, removeSession, renameSession, restoreOrder, type Session } from '../sessions'

const make = (id: string, savedAt: number, over: Partial<Session> = {}): Session => ({ id, name: id, savedAt, source: 'manual', groups: [], tabs: [{ url: 'https://a.com/', title: 'A', pinned: false }], ...over })

describe('buildSession', () => {
  const groups = [{ id: 7, title: 'Work', color: 'blue', collapsed: true }, { id: 8, title: '', color: 'nonsense' }]
  it('keeps tab order and the groups the tabs were in', () => {
    const s = buildSession({
      id: 's', name: ' Morning ', now: 5, source: 'manual', groups,
      tabs: [
        { url: 'https://b.com/', title: 'B', index: 1, groupId: 7, windowId: 1 },
        { url: 'https://a.com/', title: 'A', index: 0, groupId: -1, windowId: 1 },
        { url: 'https://c.com/', title: 'C', index: 2, groupId: 8, windowId: 1 },
        { url: 'https://d.com/', title: 'D', index: 3, groupId: 7, windowId: 1 },
      ],
    })
    expect(s.name).toBe('Morning')
    expect(s.tabs.map(t => t.url)).toEqual(['https://a.com/', 'https://b.com/', 'https://c.com/', 'https://d.com/'])
    expect(s.groups).toEqual([{ title: 'Work', color: 'blue', collapsed: true }, { title: '', color: 'grey', collapsed: false }])
    expect(s.tabs.map(t => t.group)).toEqual([undefined, 0, 1, 0])
  })
  it('leaves out what cannot be opened again', () => {
    const s = buildSession({ id: 's', name: '', now: 1, source: 'stale', groups: [], tabs: [{ url: 'chrome://settings' }, { url: 'chrome-extension://x/a.html' }, { url: 'file:///a' }, { pendingUrl: 'https://p.com/' }, {}] })
    expect(s.tabs.map(t => t.url)).toEqual(['https://p.com/'])
    expect(s.name).toBe('Session')
  })
  it('does not put pinned tabs into a group', () => {
    const s = buildSession({ id: 's', name: 'x', now: 1, source: 'manual', groups, tabs: [{ url: 'https://a.com/', pinned: true, groupId: 7 }] })
    expect(s.tabs[0].group).toBeUndefined()
    expect(s.groups).toEqual([])
  })
})

describe('normalizeSessions', () => {
  it('drops what is not a session and what cannot be opened, newest first', () => {
    const list = normalizeSessions([make('old', 1), 'junk', { id: '' }, { id: 'x' }, make('new', 9), make('bad', 5, { tabs: [{ url: 'javascript:alert(1)', title: '', pinned: false }] })])
    expect(list.map(s => s.id)).toEqual(['new', 'bad', 'old'])
    expect(list.find(s => s.id === 'bad')!.tabs).toEqual([])
  })
  it('repairs groups and indexes that point nowhere', () => {
    const [s] = normalizeSessions([{ id: 'a', name: 5, savedAt: 'x', source: 'hack', groups: [{ title: 1, color: 'pink', collapsed: 'yes' }], tabs: [{ url: 'https://a.com/', group: 4 }, { url: 'https://b.com/', group: 0, pinned: true }, { url: 'https://c.com/', group: 0 }] }])
    expect(s).toMatchObject({ name: 'Session', savedAt: 0, source: 'manual', groups: [{ title: '', color: 'pink', collapsed: false }] })
    expect(s.tabs.map(t => t.group)).toEqual([undefined, undefined, 0])
  })
  it('is empty for anything else', () => {
    expect(normalizeSessions(undefined)).toEqual([])
    expect(normalizeSessions({})).toEqual([])
  })
})

describe('the list', () => {
  it('adds at the front, replaces the same id and never exceeds the limit', () => {
    let list: Session[] = []
    for (let i = 0; i < MAX_SESSIONS + 5; i++) list = addSession(list, make(`s${i}`, i))
    expect(list).toHaveLength(MAX_SESSIONS)
    expect(list[0].id).toBe(`s${MAX_SESSIONS + 4}`)
    expect(addSession(list, make('s50', 1)).filter(s => s.id === 's50')).toHaveLength(1)
  })
  it('removes and renames', () => {
    const list = [make('a', 2), make('b', 1)]
    expect(removeSession(list, 'a').map(s => s.id)).toEqual(['b'])
    expect(renameSession(list, 'b', '  Reading ').find(s => s.id === 'b')!.name).toBe('Reading')
    expect(renameSession(list, 'b', '   ')).toEqual(list)
  })
})

describe('describing and restoring', () => {
  it('says what is inside', () => {
    expect(describeSession(make('a', 1))).toBe('1 tab')
    expect(describeSession({ tabs: make('a', 1).tabs, groups: [{ title: 't', color: 'red', collapsed: false }] })).toBe('1 tab in 1 group')
  })
  it('opens pinned tabs first and otherwise keeps the order', () => {
    const s = make('a', 1, { tabs: [{ url: 'https://1/', title: '', pinned: false }, { url: 'https://2/', title: '', pinned: true }, { url: 'https://3/', title: '', pinned: false }] })
    expect(restoreOrder(s).map(t => t.url)).toEqual(['https://2/', 'https://1/', 'https://3/'])
  })
  it('names an unnamed session after what it holds and when it was saved', () => {
    expect(defaultSessionName('Window', Date.UTC(2026, 11, 4, 20, 31), 'en-GB')).toMatch(/^Window, /)
  })
  it('knows what can be opened again', () => {
    expect(isRestorable('https://a.com')).toBe(true)
    expect(isRestorable('chrome://x')).toBe(false)
    expect(isRestorable(undefined)).toBe(false)
  })
})
