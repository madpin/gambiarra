/** Tab rules and the bookmarks organizer, in a real Chromium */
import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { removedKey } from '../../src/lib/bookmarks'
import { newTabRule } from '../../src/lib/tab-rules'
import { allOff, setSettings, sleep, test } from './fixtures'

const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => chrome.runtime.sendMessage({ type: t, payload: p }).then(r => r ?? 'no-answer', () => 'no-answer'), [type, payload] as const) as Promise<{ ok: boolean; result?: any; error?: string } | 'no-answer'>

const tabAt = (page: Page, path: string) =>
  page.evaluate(async p => {
    const tab = (await chrome.tabs.query({})).find(t => (t.url ?? '').endsWith(p))
    return tab && { pinned: tab.pinned, muted: !!tab.mutedInfo?.muted, windowId: tab.windowId }
  }, path)

test('tab rules: a page that opens is pinned and muted once; tabs open before are left alone until asked', async ({ probe, context, port }) => {
  const before = await context.newPage()
  await before.goto(`http://127.0.0.1:${port}/rule/before`)
  const off = allOff()
  const rule = { ...newTabRule('r'), name: 'local', hosts: ['127.0.0.1'], pathRegex: '^/rule/', pin: true, mute: true }
  await setSettings(probe, { ...off, tabRules: { enabled: true, rules: [rule] } })
  await sleep(800)

  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/rule/new`)
  await expect.poll(() => tabAt(probe, '/rule/new')).toMatchObject({ pinned: true, muted: true })
  // Not retroactive, and not for other paths
  const other = await context.newPage()
  await other.goto(`http://127.0.0.1:${port}/elsewhere`)
  await sleep(800)
  expect(await tabAt(probe, '/rule/before')).toMatchObject({ pinned: false, muted: false })
  expect(await tabAt(probe, '/elsewhere')).toMatchObject({ pinned: false })

  // Once per tab: unpinned by you, it stays unpinned when the page navigates within the site
  await probe.evaluate(async () => {
    const tab = (await chrome.tabs.query({})).find(t => (t.url ?? '').endsWith('/rule/new'))!
    await chrome.tabs.update(tab.id!, { pinned: false })
  })
  await page.goto(`http://127.0.0.1:${port}/rule/next`)
  await sleep(800)
  expect(await tabAt(probe, '/rule/next')).toMatchObject({ pinned: false })

  // "Apply to open tabs now" reaches the tabs that were open before
  expect(await send(probe, 'tabRules:applyNow')).toMatchObject({ ok: true })
  expect(await tabAt(probe, '/rule/before')).toMatchObject({ pinned: true, muted: true })

  // Switched off: nothing happens to new pages, and it does not answer
  await setSettings(probe, off)
  await sleep(500)
  const later = await context.newPage()
  await later.goto(`http://127.0.0.1:${port}/rule/later`)
  await sleep(800)
  expect(await tabAt(probe, '/rule/later')).toMatchObject({ pinned: false })
  expect(await send(probe, 'tabRules:applyNow')).toBe('no-answer')
})

test('tab rules: a site with its own window gathers its tabs there', async ({ probe, context, port }) => {
  const off = allOff()
  const rule = { ...newTabRule('w'), hosts: ['127.0.0.1'], pathRegex: '^/own/', pin: false, ownWindow: true }
  await setSettings(probe, { ...off, tabRules: { enabled: true, rules: [rule] } })
  await sleep(800)
  const home = (await tabAt(probe, '/options.html'))?.windowId ?? (await probe.evaluate(async () => (await chrome.windows.getCurrent()).id!))
  await (await context.newPage()).goto(`http://127.0.0.1:${port}/own/a`)
  await expect.poll(async () => (await tabAt(probe, '/own/a'))?.windowId).not.toBe(home)
  const first = (await tabAt(probe, '/own/a'))!.windowId
  await (await context.newPage()).goto(`http://127.0.0.1:${port}/own/b`)
  await expect.poll(async () => (await tabAt(probe, '/own/b'))?.windowId).toBe(first)
})

test('bookmarks organizer: removes duplicates and empty folders, and puts removed bookmarks back', async ({ probe }) => {
  const off = allOff()
  await setSettings(probe, off)
  await sleep(500)
  expect(await send(probe, 'bookmarks:remove', { ids: [] })).toBe('no-answer')

  await setSettings(probe, { ...off, bookmarks: { enabled: true } })
  await sleep(500)
  const ids = await probe.evaluate(async () => {
    const [bar] = (await chrome.bookmarks.getTree())[0].children!
    const folder = await chrome.bookmarks.create({ parentId: bar.id, title: 'Keep' })
    const keep = await chrome.bookmarks.create({ parentId: folder.id, title: 'Example', url: 'https://example.com/' })
    const copy = await chrome.bookmarks.create({ parentId: bar.id, title: 'Example again', url: 'https://example.com/?utm_source=x' })
    const empty = await chrome.bookmarks.create({ parentId: bar.id, title: 'Empty' })
    const notEmpty = await chrome.bookmarks.create({ parentId: bar.id, title: 'Not empty' })
    await chrome.bookmarks.create({ parentId: notEmpty.id, title: 'x', url: 'https://x.example.com/' })
    return { bar: bar.id, keep: keep.id, copy: copy.id, empty: empty.id, notEmpty: notEmpty.id, folder: folder.id }
  })

  expect(await send(probe, 'bookmarks:remove', { ids: [ids.copy, ids.folder] })).toMatchObject({ ok: true, result: { removed: 1 } })
  // A folder that is not empty (re-checked by the worker) is never removed as empty
  expect(await send(probe, 'bookmarks:removeFolders', { ids: [ids.empty, ids.notEmpty, ids.bar] })).toMatchObject({ ok: true, result: { removed: 1 } })
  const titles = () => probe.evaluate(async () => (await chrome.bookmarks.search({})).map(b => b.title).sort())
  expect(await titles()).toEqual(['Example', 'Keep', 'Not empty', 'x'])

  const removed = (await probe.evaluate(async () => (await chrome.storage.local.get('bookmarks:removed'))['bookmarks:removed'])) as { url: string; removedAt: number; parentId: string; index: number }[]
  expect(removed).toMatchObject([{ title: 'Example again', url: 'https://example.com/?utm_source=x', path: ['Bookmarks bar'] }])
  expect(await send(probe, 'bookmarks:restore', { ids: [removedKey(removed[0])] })).toMatchObject({ ok: true, result: { restored: 1 } })
  expect(await titles()).toContain('Example again')

  // Sorting into a folder named after a group, inside the top folder the bookmark is in
  expect(await send(probe, 'bookmarks:sort', { moves: [{ id: ids.keep, folder: 'Examples' }] })).toMatchObject({ ok: true, result: { moved: 1 } })
  const parent = await probe.evaluate(async id => {
    const [node] = await chrome.bookmarks.get(id)
    return (await chrome.bookmarks.get(node.parentId!))[0].title
  }, ids.keep)
  expect(parent).toBe('Examples')
})

test('the bookmarks page shows what it found', async ({ probe }) => {
  await setSettings(probe, { ...allOff(), bookmarks: { enabled: true } })
  await probe.evaluate(async () => {
    const [bar] = (await chrome.bookmarks.getTree())[0].children!
    await chrome.bookmarks.create({ parentId: bar.id, title: 'A', url: 'https://a.example.com/' })
    await chrome.bookmarks.create({ parentId: bar.id, title: 'A2', url: 'https://a.example.com' })
    await chrome.bookmarks.create({ parentId: bar.id, title: 'Hollow' })
  })
  await probe.goto(probe.url().replace(/#.*$/, '') + '#bookmarks')
  await probe.reload()
  await expect(probe.getByText('1 bookmark points to a page bookmarked already')).toBeVisible()
  await expect(probe.getByText('1 folder holds no bookmark at all')).toBeVisible()
  await probe.getByRole('button', { name: 'Remove 1 copy' }).click()
  await expect(probe.getByText(/Removed 1 bookmark/)).toBeVisible()
})
