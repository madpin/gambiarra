import { expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { allOff, setSettings, sleep, test } from './fixtures'

const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => chrome.runtime.sendMessage({ type: t, payload: p }).then(r => r ?? 'no-answer', () => 'no-answer'), [type, payload] as const) as Promise<{ ok: boolean; result?: any; error?: string } | 'no-answer'>

const openTabs = (page: Page) => page.evaluate(async () => (await chrome.tabs.query({})).map(t => ({ id: t.id!, url: t.url || t.pendingUrl || '', groupId: t.groupId, pinned: t.pinned, muted: t.mutedInfo?.muted })))
const stored = (page: Page, key: string) => page.evaluate(async k => (await chrome.storage.local.get(k))[k], key)

test('duplicate tabs: only while switched on; the extras close, the tab in use stays', async ({ probe, context, port }) => {
  const off = allOff()
  await setSettings(probe, off)
  await sleep(500)
  expect(await send(probe, 'duplicates:close', {})).toBe('no-answer')

  await setSettings(probe, { ...off, duplicates: { ...off.duplicates, enabled: true } })
  await sleep(500)
  const urls = ['/dup?utm_source=a', '/dup', '/dup/', '/other']
  const pages: Page[] = []
  for (const u of urls) {
    const p = await context.newPage()
    await p.goto(`http://127.0.0.1:${port}${u}`)
    pages.push(p)
  }
  await pages[1].bringToFront()

  const reply = await send(probe, 'duplicates:close', {})
  expect(reply).toMatchObject({ ok: true, result: { closed: 2 } })
  const left = (await openTabs(probe)).map(t => t.url)
  expect(left.filter(u => u.includes('/dup'))).toEqual([`http://127.0.0.1:${port}/dup`])
  expect(left).toContain(`http://127.0.0.1:${port}/other`)
})

test('duplicate tabs: opening a page that is already open switches to it, under any of its addresses', async ({ probe, context, port }) => {
  const off = allOff()
  const base = `http://127.0.0.1:${port}`
  const rule = { id: 'r', enabled: true, host: '127.0.0.1', pattern: '/doc/(\\w+)' }
  const on = (patch: object) => ({ ...off, duplicates: { ...off.duplicates, enabled: true, rules: [rule], prevent: true, ...patch } })
  const docTabs = async () => (await openTabs(probe)).filter(t => t.url.includes('/doc/'))
  const activeUrl = () => probe.evaluate(async () => {
    const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] })
    return (await chrome.tabs.query({ active: true, windowId: win.id }))[0]?.url
  })

  // Off: copies open as usual
  await setSettings(probe, on({ prevent: false }))
  await sleep(500)
  const first = await context.newPage()
  await first.goto(`${base}/doc/a/edit`)
  await (await context.newPage()).goto(`${base}/doc/a/view`)
  await sleep(600)
  expect(await docTabs()).toHaveLength(2)
  await probe.evaluate(async () => chrome.tabs.remove((await chrome.tabs.query({})).filter(t => (t.url ?? '').includes('/doc/a/view')).map(t => t.id!)))

  // On: a new tab with another address of the same page goes away, and the open one is shown
  await setSettings(probe, on({}))
  await sleep(500)
  await (await context.newPage()).goto(`${base}/doc/a/view?x=1`)
  await expect.poll(async () => (await docTabs()).map(t => t.url)).toEqual([`${base}/doc/a/edit`])
  await expect.poll(activeUrl).toBe(`${base}/doc/a/edit`)

  // A tab that showed something goes back to it ("send it back", the default)
  const other = await context.newPage()
  await other.goto(`${base}/other`)
  await other.goto(`${base}/doc/a/comments`)
  await expect.poll(async () => (await docTabs()).length).toBe(1)
  await expect.poll(() => other.url()).toBe(`${base}/other`)

  // Another page opens as usual; "Duplicate tab" still makes a copy
  await (await context.newPage()).goto(`${base}/doc/b`)
  await sleep(600)
  expect(await docTabs()).toHaveLength(2)
  const kept = (await docTabs()).find(t => t.url.endsWith('/doc/a/edit'))!
  await probe.evaluate(id => chrome.tabs.duplicate(id), kept.id)
  await sleep(1200)
  expect((await docTabs()).filter(t => t.url.includes('/doc/a/'))).toHaveLength(2)

  // Two new tabs arriving at the same page at once: one stays (they must not switch to each other and both close)
  const [c1, c2] = await Promise.all([context.newPage(), context.newPage()])
  await Promise.all([c1.goto(`${base}/doc/c/x`), c2.goto(`${base}/doc/c/y`)])
  await sleep(1500)
  await expect.poll(async () => (await docTabs()).filter(t => t.url.includes('/doc/c/')).length).toBe(1)

  // "Leave it alone": a used tab keeps its copy
  await setSettings(probe, on({ sameTab: 'leave' }))
  await sleep(500)
  await other.goto(`${base}/doc/b/again`)
  await sleep(800)
  expect(other.url()).toBe(`${base}/doc/b/again`)
})

test('sessions: save a window with its groups, close it, open it again as it was', async ({ probe, context, port }) => {
  const off = allOff()
  await setSettings(probe, { ...off, sessions: { enabled: true } })
  await sleep(500)
  for (const u of ['/s1', '/s2', '/s3']) await (await context.newPage()).goto(`http://127.0.0.1:${port}${u}`)
  const tabs = await openTabs(probe)
  const mine = tabs.filter(t => /\/s[12]$/.test(t.url)).map(t => t.id)
  const windowId = await probe.evaluate(async ids => {
    const group = await chrome.tabs.group({ tabIds: ids as [number, ...number[]] })
    await chrome.tabGroups.update(group, { title: 'Work', color: 'blue' })
    return (await chrome.windows.getCurrent()).id!
  }, mine)

  const saved = await send(probe, 'sessions:save', { windowId, name: 'Morning' })
  expect(saved).toMatchObject({ ok: true, result: { name: 'Morning', tabs: 3 } })
  const [session] = (await stored(probe, 'sessions')) as { id: string; groups: { title: string; color: string }[]; tabs: { url: string; group?: number }[]; source: string }[]
  expect(session).toMatchObject({ source: 'manual', groups: [{ title: 'Work', color: 'blue' }] })
  expect(session.tabs.map(t => t.group)).toEqual([0, 0, undefined])
  // The extension's own page cannot be opened again, so it was not saved
  expect(session.tabs.every(t => t.url.startsWith('http://127.0.0.1'))).toBe(true)

  await probe.evaluate(async () => chrome.tabs.remove((await chrome.tabs.query({})).filter(t => /\/s\d$/.test(t.url ?? '')).map(t => t.id!)))
  expect((await openTabs(probe)).some(t => /\/s\d$/.test(t.url))).toBe(false)

  expect(await send(probe, 'sessions:restore', { id: session.id, where: 'here', windowId })).toMatchObject({ ok: true, result: { opened: 3 } })
  const names = async () => (await openTabs(probe)).filter(t => /\/s\d$/.test(t.url)).map(t => t.url.split('/').pop()).sort()
  await expect.poll(names).toEqual(['s1', 's2', 's3'])
  const grouped = (await openTabs(probe)).filter(t => t.groupId !== -1 && /\/s\d$/.test(t.url))
  expect(grouped).toHaveLength(2)
  expect(await probe.evaluate(async id => (await chrome.tabGroups.get(id)).title, grouped[0].groupId)).toBe('Work')

  expect(await send(probe, 'sessions:rename', { id: session.id, name: 'Evening' })).toMatchObject({ ok: true })
  expect(((await stored(probe, 'sessions')) as { name: string }[])[0].name).toBe('Evening')
  expect(await send(probe, 'sessions:remove', { id: session.id })).toMatchObject({ ok: true })
  expect(await stored(probe, 'sessions')).toEqual([])
})

test('unused tabs: the daily alarm exists only while "automatically" is on; fresh tabs are left alone', async ({ probe, context, port }) => {
  const alarm = () => probe.evaluate(async () => !!(await chrome.alarms.get('gambiarra:stale-sweep')))
  const off = allOff()
  const stale = (patch: object) => ({ ...off, sessions: { enabled: true }, staleTabs: { ...off.staleTabs, enabled: true, ...patch } })
  await setSettings(probe, stale({}))
  await sleep(600)
  expect(await alarm()).toBe(false)
  await setSettings(probe, stale({ autoClose: true }))
  await expect.poll(alarm).toBe(true)
  await setSettings(probe, stale({ autoClose: false }))
  await expect.poll(alarm).toBe(false)
  await setSettings(probe, stale({ autoClose: true }))
  await expect.poll(alarm).toBe(true)
  await setSettings(probe, off)
  await expect.poll(alarm).toBe(false)

  await setSettings(probe, stale({ days: 1 }))
  await sleep(500)
  await (await context.newPage()).goto(`http://127.0.0.1:${port}/fresh`)
  expect(await send(probe, 'staleTabs:sweep')).toMatchObject({ ok: true, result: { closed: 0 } })
  expect((await openTabs(probe)).some(t => t.url.endsWith('/fresh'))).toBe(true)
})

test('gestures: the new actions act on the tab, and save sessions', async ({ probe, context, port }) => {
  const off = allOff()
  await setSettings(probe, { ...off, gestures: { ...off.gestures, enabled: true } })
  await sleep(500)
  const other = await context.newPage()
  await other.goto(`http://127.0.0.1:${port}/g1`)
  // The settings page is a tab too: it plays the part of the page the gesture was made on
  const act = (action: string) => send(probe, 'gestures:run', { action }).then(() => sleep(400))
  const me = async () => (await openTabs(probe)).find(t => t.url.startsWith('chrome-extension://'))!

  await act('pinTab')
  expect((await me()).pinned).toBe(true)
  await act('pinTab')
  expect((await me()).pinned).toBe(false)
  await act('muteTab')
  expect((await me()).muted).toBe(true)

  // Next group: from no group into the only group, and out of it again after the last
  await probe.evaluate(async () => {
    const [t] = (await chrome.tabs.query({})).filter(x => x.url?.includes('/g1'))
    await chrome.tabGroups.update(await chrome.tabs.group({ tabIds: t.id! }), { title: 'G' })
  })
  await act('nextGroup')
  expect((await me()).groupId).not.toBe(-1)
  await act('nextGroup')
  expect((await me()).groupId).toBe(-1)
  await act('nextGroup')
  await act('ungroupTab')
  expect((await me()).groupId).toBe(-1)

  await act('saveSession')
  const [session] = (await stored(probe, 'sessions')) as { source: string; tabs: { url: string }[] }[]
  expect(session.source).toBe('gesture')
  expect(session.tabs.map(t => t.url)).toEqual([`http://127.0.0.1:${port}/g1`])
})

test('assistants: the page outline never carries what is typed, and recipes are the user\'s to write', async ({ probe, context, port, rpc, state }) => {
  const configure = (capabilities: string[], recipes: unknown[] = []) => probe.evaluate(c => chrome.storage.local.set({ bridge: c }), { setUp: true, capabilities, recipes })
  const recipes = [
    { id: 'r1', name: 'Close local', ask: true, steps: [{ kind: 'saveWindow' }, { kind: 'closeSite', host: '127.0.0.1' }] },
    { id: 'r2', name: 'Just save', ask: true, steps: [{ kind: 'saveWindow' }] },
  ]
  await configure(['tabs'], recipes)
  await setSettings(probe, { ...allOff(), bridge: { enabled: true } })
  await expect.poll(async () => (await rpc({ path: 'ext.ping' })).ok, { timeout: 15_000 }).toBe(true)

  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/pages/form.html?session=SECRET`)
  await page.bringToFront()

  // Snapshot: needs "read"
  expect(await rpc({ path: 'ext.snapshot' })).toMatchObject({ ok: false, code: 'capability-off' })
  await configure(['tabs', 'read', 'recipes'], recipes)
  const snap = await rpc({ path: 'ext.snapshot' })
  expect(snap.ok, snap.error).toBe(true)
  expect(snap.result).toMatchObject({ title: 'Sign in to Acme', lang: 'en', headings: [{ level: 1, text: 'Welcome back' }] })
  expect(snap.result.forms[0].fields.map((f: { type: string }) => f.type)).toEqual(['email', 'password'])
  expect(snap.result.forms[0].action).toBe(`http://127.0.0.1:${port}/session`)
  for (const secret of ['typed@secret.test', 'hunter2', 'HIDDEN-SECRET', 'QUERY-SECRET', 'Never shown']) expect(JSON.stringify(snap.result)).not.toContain(secret)

  // Recipes: listed, found by name, and the ones that close tabs need a yes
  const list = await rpc({ path: 'ext.recipes' })
  expect(list.result).toEqual([
    expect.objectContaining({ name: 'Close local', closesTabs: true, needsConfirm: true }),
    expect.objectContaining({ name: 'Just save', closesTabs: false, needsConfirm: false }),
  ])
  expect(await rpc({ path: 'ext.recipeRun', args: ['Nope'] })).toMatchObject({ ok: false, code: 'unknown-recipe' })
  expect(await rpc({ path: 'ext.recipeRun', args: ['Close local'] })).toMatchObject({ ok: false, code: 'needs-confirm' })
  expect((await openTabs(probe)).some(t => t.url.includes('/pages/form.html'))).toBe(true)

  // An assistant cannot write recipes: not through settings, not through storage
  expect(await rpc({ path: 'storage.local.set', args: [{ bridge: { setUp: true, capabilities: ['recipes'], recipes: [] } }] })).toMatchObject({ ok: false, code: 'unknown-api' })
  expect(await rpc({ path: 'ext.configSet', args: [{ bridge: { enabled: false } }] })).toMatchObject({ ok: false, code: 'capability-off' })

  const ran = await rpc({ path: 'ext.recipeRun', args: ['close local'], confirm: true })
  expect(ran.ok, ran.error).toBe(true)
  expect(ran.result.steps.map((s: { kind: string; ok: boolean }) => [s.kind, s.ok])).toEqual([['saveWindow', true], ['closeSite', true]])
  expect((await openTabs(probe)).some(t => t.url.startsWith('http://127.0.0.1'))).toBe(false)
  const sessions = (await stored(probe, 'sessions')) as { source: string; tabs: { url: string }[] }[]
  expect(sessions.length).toBe(2)
  expect(sessions.every(s => s.source === 'assistant')).toBe(true)
  expect(sessions.some(s => s.tabs.some(t => t.url.includes('/pages/form.html')))).toBe(true)

  // Taking the capability away stops it at once, and each step is in the log
  await configure(['tabs'], recipes)
  expect(await rpc({ path: 'ext.recipeRun', args: ['Just save'] })).toMatchObject({ ok: false, code: 'capability-off' })
  const audit = readFileSync(join(state, 'bridge.log'), 'utf8').trim().split('\n').map(l => JSON.parse(l))
  expect(audit.filter(e => e.path === 'ext.recipeRun').map(e => e.outcome)).toEqual(['refused', 'refused', 'ok', 'refused'])
  const inBrowser = (await stored(probe, 'bridgeLog')) as { path: string; outcome: string }[]
  expect(inBrowser.filter(e => e.path.startsWith('recipe.')).map(e => [e.path, e.outcome])).toEqual([['recipe.saveWindow', 'ok'], ['recipe.closeSite', 'ok']])
})
