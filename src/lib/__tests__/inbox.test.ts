import { describe, expect, it } from 'vitest'
import { checkCall, needsConfirm } from '../bridge'
import { INBOX_LIMIT, TEXT_LIMIT, addItem, buildItem, capText, cleanSelection, normalizeInbox, pickSelection, readInbox, removeItems, sendableUrl } from '../inbox'

const item = (id: string, extra: Record<string, unknown> = {}) => buildItem({ title: `T ${id}`, url: `https://example.com/${id}`, from: 'popup', ...extra }, id, 1000)!

describe('inbox items', () => {
  it('a page, or a selection when there is text, with a note; only web pages', () => {
    expect(buildItem({ title: ' A page ', url: 'https://a.example/x', from: 'gesture' }, 'i1', 5)).toEqual({ id: 'i1', at: 5, kind: 'page', title: 'A page', url: 'https://a.example/x', from: 'gesture' })
    expect(buildItem({ url: 'https://a.example/', text: '  some\r\ntext  ', note: ' look ', from: 'shortcut' }, 'i2', 5)).toMatchObject({ kind: 'selection', title: 'https://a.example/', text: 'some\ntext', note: 'look', from: 'shortcut' })
    expect(buildItem({ url: 'https://a.example/', text: '   ' }, 'i3', 5)).toMatchObject({ kind: 'page', from: 'popup' })
    expect(buildItem({ url: 'https://a.example/', from: 'somewhere' }, 'i3', 5)?.from).toBe('popup')
    for (const url of ['chrome://settings', 'chrome-extension://abc/options.html', 'file:///etc/hosts', 'javascript:alert(1)', 42, undefined]) expect(buildItem({ url }, 'x', 1), String(url)).toBeUndefined()
    expect(sendableUrl('http://127.0.0.1:8080/a')).toBe(true)
  })
  it('cuts long text and says so', () => {
    const long = 'x'.repeat(TEXT_LIMIT + 10)
    expect(capText(long)).toEqual({ text: 'x'.repeat(TEXT_LIMIT), truncated: true })
    expect(capText('short')).toEqual({ text: 'short', truncated: false })
    expect(capText(undefined)).toEqual({ text: '', truncated: false })
    const built = item('long', { text: long })
    expect(built.text).toHaveLength(TEXT_LIMIT)
    expect(built.truncated).toBe(true)
  })
  it('cleans a selection: plain line ends, no runs of blank lines', () => {
    expect(cleanSelection('a  \r\n\r\n\r\n\r\nb\t\n')).toBe('a\n\nb')
    expect(cleanSelection(7)).toBe('')
  })
  it('takes the top frame first, then the first frame with a selection', () => {
    expect(pickSelection([{ frameId: 3, result: 'frame' }, { frameId: 0, result: 'top' }])).toBe('top')
    expect(pickSelection([{ frameId: 0, result: '' }, { frameId: 5, result: '  ' }, { frameId: 7, result: 'inner' }])).toBe('inner')
    expect(pickSelection([{ frameId: 0, result: undefined }])).toBe('')
  })
})

describe('the inbox list', () => {
  it('keeps the newest INBOX_LIMIT, newest last', () => {
    let list = normalizeInbox(undefined)
    for (let i = 0; i < INBOX_LIMIT + 5; i++) list = addItem(list, item(String(i)))
    expect(list).toHaveLength(INBOX_LIMIT)
    expect(list[0].id).toBe('5')
    expect(list.at(-1)!.id).toBe(String(INBOX_LIMIT + 4))
  })
  it('drops what is not an item, and repeated ids', () => {
    const good = item('a', { text: 'hi', note: 'n' })
    expect(normalizeInbox([good, { ...good }, null, 'x', { id: 'b', at: 'now', url: 'https://x/' }, { id: 'c', at: 1, url: 'chrome://x' }, item('d')])).toEqual([good, item('d')])
    expect(normalizeInbox({})).toEqual([])
    expect(normalizeInbox([{ ...item('t', { text: 'abc' }), truncated: true }])[0].truncated).toBe(true)
  })
  it('lists the oldest first, and with take removes exactly what it returned', () => {
    const list = ['a', 'b', 'c'].map(id => item(id))
    expect(readInbox(list, { limit: 2 })).toMatchObject({ items: [list[0], list[1]], rest: list, left: 1 })
    expect(readInbox(list, { take: true, limit: 2 })).toMatchObject({ items: [list[0], list[1]], rest: [list[2]], left: 1 })
    expect(readInbox(list, { take: true })).toMatchObject({ items: list, rest: [], left: 0 })
    // Only a real true takes
    expect(readInbox(list, { take: 'yes', limit: 0 }).rest).toHaveLength(3)
  })
  it('removes by id', () => {
    const list = ['a', 'b', 'c'].map(id => item(id))
    expect(removeItems(list, ['a', 'c', 'zz', 3])).toEqual({ list: [list[1]], removed: 2 })
    expect(removeItems(list, 'b').removed).toBe(1)
  })
})

describe('the inbox and selection in the policy', () => {
  it('reading the inbox needs its own capability, and is never a confirm', () => {
    expect(checkCall('ext.inbox', ['tabs', 'read'], false)).toMatchObject({ ok: false, reason: 'capability-off', capability: 'inbox' })
    expect(checkCall('ext.inbox', ['inbox'], false)).toEqual({ ok: true, capability: 'inbox' })
    expect(checkCall('ext.inboxDone', ['inbox'], false)).toEqual({ ok: true, capability: 'inbox' })
    expect(needsConfirm('ext.inbox')).toBe(false)
  })
  it('the selection is page content: it needs "read"', () => {
    expect(checkCall('ext.selection', ['tabs', 'inbox'], false)).toMatchObject({ ok: false, capability: 'read' })
    expect(checkCall('ext.selection', ['read'], false)).toEqual({ ok: true, capability: 'read' })
  })
})
