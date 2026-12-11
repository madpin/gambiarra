import { expect } from '@playwright/test'
import { allOff, setSettings, sleep, test } from './fixtures'

// Playwright cannot press an extension's shortcut, so the command center is opened as a tab, as the worker would open
// it in its own window (`?from=` names the window to act on)
test('command center: tools first, then open tabs, bookmarks and history, fuzzy, and Enter switches to the tab', async ({ probe, context, extensionId, port }) => {
  const off = allOff()
  await setSettings(probe, { ...off, commandCenter: { ...off.commandCenter, enabled: true }, sessions: { enabled: true } })
  await sleep(300)

  const docs = await context.newPage()
  await docs.goto(`http://127.0.0.1:${port}/pages/gambiarra-docs`)
  await probe.evaluate(async p => {
    await chrome.bookmarks.create({ title: 'Gambiarra bookmark', url: `http://127.0.0.1:${p}/bookmarked-gambiarra` })
    await chrome.history.addUrl({ url: `http://127.0.0.1:${p}/history-gambiarra` })
  }, port)
  const windowId = await probe.evaluate(async () => (await chrome.tabs.query({})).find(t => t.url?.includes('gambiarra-docs'))!.windowId)

  const cc = await context.newPage()
  await cc.goto(`chrome-extension://${extensionId}/command.html?from=${windowId}`)
  const box = cc.getByRole('combobox')
  await expect(box).toBeFocused()

  // Nothing typed: a few tools, and the open tabs
  await expect(cc.getByRole('group', { name: 'Tools and apps' })).toBeVisible()
  await expect(cc.getByRole('group', { name: 'Open tabs' })).toBeVisible()

  // Sections in order, an address listed once (the open tab, not again as history)
  await box.fill('gambiarra')
  const groups = cc.getByRole('listbox').getByRole('group')
  await expect(groups.first()).toHaveAttribute('aria-label', 'Tools and apps')
  const names = await groups.evaluateAll(gs => gs.map(g => g.getAttribute('aria-label')))
  expect(names.indexOf('Open tabs')).toBeGreaterThan(names.indexOf('Tools and apps'))
  expect(names.indexOf('Bookmarks')).toBeGreaterThan(names.indexOf('Open tabs'))
  expect(names.indexOf('History')).toBeGreaterThan(names.indexOf('Bookmarks'))
  await expect(cc.getByRole('group', { name: 'Bookmarks' })).toContainText('Gambiarra bookmark')
  await expect(cc.getByRole('group', { name: 'History' })).toContainText('history-gambiarra')

  // A typo still finds it, once the word is long enough
  await box.fill('bokmarks')
  await expect(cc.getByRole('option').first()).toContainText('Bookmarks')

  // Letters in order find the tab; Enter shows it
  await box.fill('gmbdocs')
  const tabs = cc.getByRole('group', { name: 'Open tabs' })
  await expect(tabs.getByRole('option').first()).toContainText('gambiarra-docs')
  const tabOption = tabs.getByRole('option').first()
  await tabOption.hover()
  await box.press('Enter')
  await expect.poll(() => probe.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.url ?? '')).toContain('/pages/gambiarra-docs')
})

test('command center: a tool runs, and an address opens as one', async ({ probe, context, extensionId, port }) => {
  const off = allOff()
  await setSettings(probe, { ...off, commandCenter: { ...off.commandCenter, enabled: true } })
  await sleep(300)
  const cc = await context.newPage()
  await cc.goto(`chrome-extension://${extensionId}/command.html`)
  const box = cc.getByRole('combobox')

  // Switching a feature from the box
  await box.fill('turn on collapse')
  await expect(cc.getByRole('option').first()).toContainText('Turn on collapse groups')
  await box.press('Enter')
  await expect.poll(() => probe.evaluate(async () => ((await chrome.storage.sync.get('settings')).settings as any)?.collapse?.enabled)).toBe(true)

  const cc2 = await context.newPage()
  await cc2.goto(`chrome-extension://${extensionId}/command.html`)
  await cc2.getByRole('combobox').fill(`127.0.0.1:${port}/typed`)
  await expect(cc2.getByRole('option').first()).toContainText('Open')
  await cc2.getByRole('combobox').press('Enter')
  await expect.poll(() => probe.evaluate(async () => (await chrome.tabs.query({})).some(t => (t.url || t.pendingUrl || '').endsWith('/typed')))).toBe(true)

  // A bare "name.ext" may be a file name: what was found comes first, the address and the web search after it
  await (await context.newPage()).goto(`http://127.0.0.1:${port}/repo/package.json`)
  const cc3 = await context.newPage()
  await cc3.goto(`chrome-extension://${extensionId}/command.html`)
  await cc3.getByRole('combobox').fill('package.json')
  await expect(cc3.getByRole('option').first()).toContainText('/repo/package.json')
  const go = cc3.getByRole('group', { name: 'Go' })
  await expect(go).toContainText('Open package.json')
  await expect(go).toContainText('Search the web for “package.json”')
})

test('command center over the page: opens in a frame there, searches, and Escape takes it away', async ({ probe, context, extensionId, port }) => {
  const off = allOff()
  await setSettings(probe, { ...off, commandCenter: { ...off.commandCenter, enabled: true } })
  await sleep(300)
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/pages/overlay-host`)
  await page.bringToFront()
  // What the shortcut does (the popup's button sends the same message)
  await probe.evaluate(() => chrome.runtime.sendMessage({ type: 'commandCenter:open' }))
  const frame = () => page.frames().find(f => f.url().includes('/command.html'))
  await expect.poll(() => !!frame()).toBe(true)
  const box = frame()!.getByRole('combobox')
  await expect(box).toBeVisible()
  await box.fill('overlay host')
  await expect(frame()!.getByRole('group', { name: 'Open tabs' })).toContainText('overlay-host')
  await box.press('Escape') // clears the box
  await box.press('Escape') // closes
  await expect.poll(() => !!frame()).toBe(false)

  // Only the worker's one-time key shows it: a page that frames it itself gets nothing
  await page.evaluate(url => {
    const f = document.createElement('iframe')
    f.src = url
    document.body.append(f)
  }, `chrome-extension://${extensionId}/command.html?embed=guess&tab=1`)
  // (With a per-session address the browser does not even load it; either way, no search box in any frame)
  await sleep(1000)
  for (const f of page.frames()) expect(await f.locator('input').count().catch(() => 0)).toBe(0)
})

test('command center settings: switched-off sources are not searched', async ({ probe, context, extensionId, port }) => {
  const off = allOff()
  await setSettings(probe, { ...off, commandCenter: { ...off.commandCenter, enabled: true, tabs: false, tools: false } })
  await sleep(300)
  await (await context.newPage()).goto(`http://127.0.0.1:${port}/pages/settings-source`)
  await probe.evaluate(async p => void (await chrome.bookmarks.create({ title: 'settings-source bookmark', url: `http://127.0.0.1:${p}/settings-bm` })), port)
  const cc = await context.newPage()
  await cc.goto(`chrome-extension://${extensionId}/command.html`)
  await cc.getByRole('combobox').fill('settings source')
  await expect(cc.getByRole('group', { name: 'Bookmarks' })).toContainText('settings-source bookmark')
  await expect(cc.getByRole('group', { name: 'Open tabs' })).toHaveCount(0)
  await expect(cc.getByRole('group', { name: 'Tools and apps' })).toHaveCount(0)
})

test('while the command center is over a page, assistants may not screenshot or drive that tab', async ({ probe, context, port, rpc }) => {
  const off = allOff()
  await probe.evaluate(() => chrome.storage.local.set({ bridge: { setUp: true, capabilities: ['tabs', 'read'] } }))
  await setSettings(probe, { ...off, bridge: { enabled: true }, commandCenter: { ...off.commandCenter, enabled: true } })
  await expect.poll(async () => (await rpc({ path: 'ext.ping' })).ok, { timeout: 15_000 }).toBe(true)
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/pages/article.html`)
  await page.bringToFront()
  // A normal page: the guard lets it through (Chrome then wants <all_urls>, which this test build lacks)
  expect((await rpc({ path: 'tabs.captureVisibleTab' })).error ?? '').not.toContain('Refused')

  await probe.evaluate(() => chrome.runtime.sendMessage({ type: 'commandCenter:open' }))
  const frame = () => page.frames().find(f => f.url().includes('/command.html'))
  await expect.poll(() => !!frame()).toBe(true)
  await page.bringToFront()
  expect((await rpc({ path: 'tabs.captureVisibleTab' })).error).toContain('command center is open')

  await frame()!.getByRole('combobox').press('Escape')
  await expect.poll(() => !!frame()).toBe(false)
  await expect.poll(async () => (await rpc({ path: 'tabs.captureVisibleTab' })).error ?? '').not.toContain('Refused')
})

// What a site search shortcut in the address bar opens: `command.html?q=<words>` as a tab of its own
test('site search: the command center opens already searching, and goes away once a result is opened', async ({ probe, context, extensionId, port }) => {
  await setSettings(probe, allOff())
  const target = await context.newPage()
  await target.goto(`http://127.0.0.1:${port}/pages/gambiarra-docs`)
  const search = await context.newPage()
  await search.goto(`chrome-extension://${extensionId}/command.html?q=${encodeURIComponent('gambiarra docs')}`)
  await expect(search.getByRole('combobox')).toHaveValue('gambiarra docs')
  await expect(search.getByRole('group', { name: 'Open tabs' })).toContainText('gambiarra-docs')
  const closed = search.waitForEvent('close')
  await search.getByRole('group', { name: 'Open tabs' }).getByRole('option').first().click()
  await closed
  await expect.poll(() => probe.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.url)).toContain('gambiarra-docs')
})

// Playwright cannot type in the address bar: the test build exposes the omnibox handlers to call them directly
test('address bar: suggests open tabs, bookmarks and history; Enter switches to the tab or opens the page', async ({ probe, context, worker, port }) => {
  const off = allOff()
  await setSettings(probe, { ...off, addressBar: { ...off.addressBar, enabled: true, web: false } })
  await sleep(300)
  const docs = await context.newPage()
  await docs.goto(`http://127.0.0.1:${port}/pages/gambiarra-docs`)
  await probe.evaluate(p => chrome.bookmarks.create({ title: 'Lisbon trip bookmark', url: `http://127.0.0.1:${p}/lisbon` }), port)
  await probe.bringToFront()

  type Suggestion = { content: string; description: string }
  const suggest = (text: string) => worker.evaluate(t => new Promise<Suggestion[]>(done => (globalThis as any).__addressBar.changed(t, done)), text)
  const enter = (text: string, disposition: string) => worker.evaluate(([t, d]) => (globalThis as any).__addressBar.entered(t, d), [text, disposition] as const)
  const active = () => probe.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.url)

  // A single match is the first line (what Enter on the typed text does), so no other suggestion follows; a typo still finds it
  expect(await suggest('lisbn trip')).toEqual([])
  await enter('lisbn trip', 'newForegroundTab')
  await expect.poll(active).toBe(`http://127.0.0.1:${port}/lisbon`)

  // Several matches: suggestions carry the address and marked, escaped text
  await probe.bringToFront()
  const many = await suggest('127')
  expect(many.length).toBeGreaterThan(0)
  expect(many.every(s => s.content.startsWith('http') && s.description.includes('<url>'))).toBe(true)
  // Enter on a suggested open tab switches to it
  const docsUrl = `http://127.0.0.1:${port}/pages/gambiarra-docs`
  const listed = (await suggest('gambiarra')).map(s => s.content)
  const target = listed.includes(docsUrl) ? docsUrl : 'gambiarra docs'
  await enter(target, 'currentTab')
  await expect.poll(active).toBe(docsUrl)
  expect((await probe.evaluate(() => chrome.tabs.query({}))).filter(t => t.url === docsUrl)).toHaveLength(1)

  // Nothing found and no web search: nothing happens
  const before = (await probe.evaluate(() => chrome.tabs.query({}))).length
  await enter('zzqqxx nothing', 'newForegroundTab')
  expect((await probe.evaluate(() => chrome.tabs.query({}))).length).toBe(before)
})
