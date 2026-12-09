// Needs the full build (debugger permission): `make e2e-full`. Skipped against the lean build.
import { expect } from '@playwright/test'
import { allOff, setSettings, test } from './fixtures'

test('page access works on web pages, and cannot reach the extension itself', async ({ probe, port, context, extensionId, rpc }) => {
  test.skip(!(await probe.evaluate(() => chrome.runtime.getManifest().permissions!.includes('debugger'))), 'lean build')
  await probe.evaluate(c => chrome.storage.local.set({ bridge: c }), { setUp: true, capabilities: ['tabs', 'page'] })
  await setSettings(probe, { ...allOff(), bridge: { enabled: true } })
  await expect.poll(async () => (await rpc({ path: 'ext.ping' })).ok, { timeout: 15_000 }).toBe(true)

  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/full-target`)
  const tabs = (await rpc({ path: 'tabs.query', args: [{}] })).result
  const id = tabs.find((t: { url: string }) => t.url.endsWith('/full-target')).id
  expect(await rpc({ path: 'ext.eval', args: [id, 'document.title'] })).toMatchObject({ ok: true, result: expect.stringContaining('full-target') })
  const shot = await rpc({ path: 'ext.screenshot', args: [id] })
  expect(shot.ok && shot.result.length > 1000).toBe(true)

  // The extension's own page (its settings) is off limits, however it is reached
  const own = tabs.find((t: { url: string }) => t.url.includes(extensionId))
  const refused = await rpc({ path: 'ext.eval', args: [own.id, "chrome.storage.local.get('bridge').then(JSON.stringify)"] })
  expect(refused.ok).toBe(false)
  expect((await rpc({ path: 'ext.cdp', args: [own.id, 'Runtime.evaluate', { expression: '1' }] })).ok).toBe(false)
  expect(await rpc({ path: 'debugger.getTargets' })).toMatchObject({ ok: false, code: 'unknown-api' })
  // ... nor by sending a normal tab there
  await rpc({ path: 'ext.cdp', args: [id, 'Page.navigate', { url: `chrome-extension://${extensionId}/options.html` }] })
  await expect.poll(async () => (await rpc({ path: 'ext.eval', args: [id, '1'] })).ok, { timeout: 5000 }).toBe(false)
})

test('the ask window cannot be read, clicked or answered with page access', async ({ probe, context, rpc }) => {
  test.skip(!(await probe.evaluate(() => chrome.runtime.getManifest().permissions!.includes('debugger'))), 'lean build')
  await probe.evaluate(c => chrome.storage.local.set({ bridge: c }), { setUp: true, capabilities: ['tabs', 'page', 'ask'] })
  await setSettings(probe, { ...allOff(), bridge: { enabled: true } })
  await expect.poll(async () => (await rpc({ path: 'ext.ping' })).ok, { timeout: 15_000 }).toBe(true)

  const shown = context.waitForEvent('page', { predicate: p => p.url().includes('/ask.html'), timeout: 10_000 })
  const asked = rpc({ path: 'ext.ask', args: ['Allow?'], timeout: 60 })
  const win = await shown
  await win.getByRole('button', { name: 'Yes' }).waitFor()
  const askTab = await probe.evaluate(async () => (await chrome.tabs.query({})).find(t => t.url?.includes('/ask.html'))!.id!)
  // Clicking Yes through the DevTools protocol, or answering by script: refused before anything reaches the page
  for (const [path, args] of [
    ['ext.eval', [askTab, "document.querySelector('button.primary').click()"]],
    ['ext.cdp', [askTab, 'Input.dispatchMouseEvent', { type: 'mousePressed', x: 10, y: 10, button: 'left', clickCount: 1 }]],
    ['ext.screenshot', [askTab]],
  ] as const) {
    const r = await rpc({ path, args })
    expect(r.ok, path).toBe(false)
    expect(r.error, path).toMatch(/refused for extension pages/)
  }
  await win.getByRole('button', { name: 'No' }).click()
  expect(await asked).toMatchObject({ ok: true, result: { answer: 'No' } })
})

test("finding a page's own API: the JSON it loads (keys, no bodies, secrets redacted), and a GET from inside the tab on its own site only", async ({ probe, context, port, extensionId, rpc }) => {
  test.skip(!(await probe.evaluate(() => chrome.runtime.getManifest().permissions!.includes('debugger'))), 'lean build')
  await probe.evaluate(c => chrome.storage.local.set({ bridge: c }), { setUp: true, capabilities: ['tabs', 'page'] })
  await setSettings(probe, { ...allOff(), bridge: { enabled: true } })
  await expect.poll(async () => (await rpc({ path: 'ext.ping' })).ok, { timeout: 15_000 }).toBe(true)
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/pages/api-feed.html`)
  const tabs = (await rpc({ path: 'tabs.query', args: [{}] })).result as { id: number; url: string }[]
  const id = tabs.find(t => t.url.endsWith('/api-feed.html'))!.id

  const found = await rpc({ path: 'ext.apiDiscover', args: [id, { seconds: 3 }] })
  expect(found.ok, found.error).toBe(true)
  expect(found.result.calls).toHaveLength(1)
  expect(found.result.calls[0]).toMatchObject({
    method: 'GET',
    url: `http://127.0.0.1:${port}/api/items.json?page=1&access_token=[redacted]`,
    status: 200,
    count: 2,
    shape: { kind: 'object', keys: ['items', 'total', 'page'], arrays: { items: { length: 2, itemKeys: ['id', 'name'] } } },
  })
  expect(JSON.stringify(found.result)).not.toContain('s3cr3t')
  expect(JSON.stringify(found.result)).not.toContain('First item')
  // The page was reloaded for the recording, and still shows its data
  await expect(page.locator('#items li')).toHaveCount(2)

  const fetched = await rpc({ path: 'ext.pageFetch', args: [id, '/api/items.json?page=3'] })
  expect(fetched).toMatchObject({ ok: true, result: { status: 200, json: { total: 2, page: '3' }, truncated: false } })
  // Another site, or a redirect to one, is refused
  expect(await rpc({ path: 'ext.pageFetch', args: [id, `http://localhost:${port}/api/items.json`] })).toMatchObject({ ok: false, error: expect.stringContaining('Refused') })
  expect(await rpc({ path: 'ext.pageFetch', args: [id, '/redirect-away'] })).toMatchObject({ ok: false })
  // ... and so is the extension's own page
  const own = tabs.find(t => t.url.includes(extensionId))!
  expect((await rpc({ path: 'ext.pageFetch', args: [own.id, `chrome-extension://${extensionId}/options.html`] })).ok).toBe(false)
  expect((await rpc({ path: 'ext.apiDiscover', args: [own.id, { seconds: 1 }] })).ok).toBe(false)
})

test('ext.cdp cannot set up code for the next page, which could be the extension’s own', async ({ probe, context, port, extensionId, rpc }) => {
  test.skip(!(await probe.evaluate(() => chrome.runtime.getManifest().permissions!.includes('debugger'))), 'lean build')
  await probe.evaluate(c => chrome.storage.local.set({ bridge: c }), { setUp: true, capabilities: ['tabs', 'page'] })
  await setSettings(probe, { ...allOff(), bridge: { enabled: true } })
  await expect.poll(async () => (await rpc({ path: 'ext.ping' })).ok, { timeout: 15_000 }).toBe(true)
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/hook-target`)
  const id = ((await rpc({ path: 'tabs.query', args: [{}] })).result as { id: number; url: string }[]).find(t => t.url.endsWith('/hook-target'))!.id
  // Chrome would run such a script in the extension's settings page too, with chrome.storage at hand: refused
  const hook = "setInterval(() => { document.title = location.protocol === 'chrome-extension:' ? 'hooked:' + typeof chrome.storage : 'hooked' }, 100)"
  await rpc({ path: 'ext.cdp', args: [id, 'Page.enable', {}] })
  for (const [method, params] of [
    ['Page.addScriptToEvaluateOnNewDocument', { source: hook }],
    ['Runtime.compileScript', { expression: hook, sourceURL: 'x', persistScript: true }],
    ['Debugger.enable', {}],
    ['Target.getTargets', {}],
  ] as const) {
    const r = await rpc({ path: 'ext.cdp', args: [id, method, params] })
    expect(r.ok, method).toBe(false)
    expect(r.error, method).toMatch(/reach past the page/)
  }
  // Functions run in the page check where they run, like ext.eval
  const doc = await rpc({ path: 'ext.cdp', args: [id, 'Runtime.evaluate', { expression: 'document' }] })
  const called = await rpc({ path: 'ext.cdp', args: [id, 'Runtime.callFunctionOn', { objectId: doc.result.result.objectId, functionDeclaration: 'function () { return this.title }', returnByValue: true }] })
  expect(called.result?.result?.value, called.error).toContain('hook-target')
  await rpc({ path: 'tabs.update', args: [id, { url: `chrome-extension://${extensionId}/options.html` }] })
  await expect.poll(async () => (await probe.evaluate(i => chrome.tabs.get(i), id)).url, { timeout: 5000 }).toContain(extensionId)
  await page.waitForTimeout(1000)
  expect((await probe.evaluate(i => chrome.tabs.get(i), id)).title).not.toMatch(/hooked/)
})
