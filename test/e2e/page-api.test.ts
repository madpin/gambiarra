/** A page as an API: its structured data (ext.data), and page APIs saved, run, tried and deleted, through the real bridge */
import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { allOff, setSettings, test } from './fixtures'

const openTabs = (page: Page) => page.evaluate(async () => (await chrome.tabs.query({})).map(t => ({ id: t.id!, url: t.url || t.pendingUrl || '' })))
const configure = (probe: Page, capabilities: string[]) => probe.evaluate(c => chrome.storage.local.set({ bridge: c }), { setUp: true, capabilities, recipes: [] })

test('data: tables, JSON-LD, microdata, meta and definition lists of a tab or an address; needs read', async ({ probe, context, port, rpc }) => {
  await configure(probe, ['tabs'])
  await setSettings(probe, { ...allOff(), bridge: { enabled: true } })
  await expect.poll(async () => (await rpc({ path: 'ext.ping' })).ok, { timeout: 15_000 }).toBe(true)
  const url = `http://127.0.0.1:${port}/pages/data-table.html`
  const page = await context.newPage()
  await page.goto(url)
  const tabId = (await openTabs(probe)).find(t => t.url === url)!.id

  expect(await rpc({ path: 'ext.data', args: [tabId] })).toMatchObject({ ok: false, code: 'capability-off' })
  await configure(probe, ['tabs', 'read'])
  const r = await rpc({ path: 'ext.data', args: [tabId] })
  expect(r.ok, r.error).toBe(true)
  expect(r.result.tables[0]).toMatchObject({ caption: 'Sales by region', rows: [{ Region: 'North', Q1: '10', Q2: '12' }, { Region: 'South', Q1: '7', Q2: '9' }] })
  expect(r.result.jsonLd.map((x: { name: string }) => x.name)).toEqual(['Acme Ltd', 'Quarterly sales'])
  expect(r.result.microdata[0]).toMatchObject({ '@type': 'Product', name: 'Widget', offers: { price: '9.99' } })
  expect(r.result.meta).toMatchObject({ description: 'Sales by region, per quarter.', og: { title: 'Quarterly figures (OG)' } })
  expect(r.result.lists[0].items).toEqual({ Founded: '1999', Offices: ['Lisbon', 'Porto'] })
  expect(r.target).toBe(`http://127.0.0.1:${port}/pages/data-table.html`)

  // An address: opened in a background tab, read, closed
  const before = (await openTabs(probe)).length
  const visited = await rpc({ path: 'ext.visit', args: [url, 'data'] })
  expect(visited.ok, visited.error).toBe(true)
  expect(visited.result.tables).toHaveLength(2)
  expect((await openTabs(probe)).length).toBe(before)
})

test('page APIs: saved, listed, run with parameters, tried and deleted; read plus tabs to run one', async ({ probe, context, port, rpc }) => {
  await configure(probe, ['read'])
  await setSettings(probe, { ...allOff(), bridge: { enabled: true } })
  await expect.poll(async () => (await rpc({ path: 'ext.ping' })).ok, { timeout: 15_000 }).toBe(true)
  const definition = {
    name: 'item',
    description: 'One item',
    url: `http://127.0.0.1:${port}/pages/api-item.html?id={id}`,
    wait: '#ready',
    fields: { title: 'h1', status: '.status', links: 'all:.links a@href', token: 'input[name=csrf]@value', gone: '.nope' },
    list: { item: '.comment', fields: { author: '.author', body: '.body' } },
  }

  // Invalid definitions are refused, saying why
  const bad = await rpc({ path: 'ext.pageApiSave', args: [{ ...definition, name: 'list', url: 'file:///etc/{x}' }] })
  expect(bad.ok).toBe(false)
  expect(bad.error).toContain('"list" is a word of the command line')
  expect(bad.error).toContain('http or https')

  expect(await rpc({ path: 'ext.pageApiSave', args: [definition] })).toMatchObject({ ok: true, result: { saved: 'item', replaced: false, params: ['id'] } })
  expect(await rpc({ path: 'ext.pageApis' })).toMatchObject({ ok: true, result: [{ name: 'item', params: ['id'], fields: expect.arrayContaining(['title', 'status', 'links', 'token', 'gone']), listFields: ['author', 'body'] }] })
  // Stored on its own key, not in the bridge config
  expect(await probe.evaluate(async () => ((await chrome.storage.local.get('pageApis')).pageApis as unknown[]).length)).toBe(1)

  // Running one opens a tab: it needs "Tabs and windows" too
  expect(await rpc({ path: 'ext.pageApi', args: ['item', { id: '7' }] })).toMatchObject({ ok: false, code: 'capability-off' })
  await configure(probe, ['read', 'tabs'])
  expect(await rpc({ path: 'ext.pageApi', args: ['item', {}] })).toMatchObject({ ok: false, error: expect.stringContaining('missing parameter id') })
  expect(await rpc({ path: 'ext.pageApi', args: ['nope', {}] })).toMatchObject({ ok: false, error: expect.stringContaining('There are: item') })
  const before = (await openTabs(probe)).length
  const run = await rpc({ path: 'ext.pageApi', args: ['item', { id: '7 & 8' }] })
  expect(run.ok, run.error).toBe(true)
  expect(run.result).toMatchObject({
    api: 'item',
    url: `http://127.0.0.1:${port}/pages/api-item.html?id=7%20%26%208`,
    data: {
      title: 'Item 7 & 8',
      status: 'Open',
      links: [`http://127.0.0.1:${port}/pages/one.html`, 'https://example.org/two'],
      token: null,
      gone: null,
      list: [{ author: 'Ada', body: 'First comment' }, { author: 'Bob', body: 'Second' }],
    },
    // Storage keeps an object's keys in its own order: compare as a set
    missing: expect.arrayContaining(['token', 'gone']),
    refused: ['token'],
  })
  expect(JSON.stringify(run.result)).not.toContain('tok-123')
  expect(run.target).toBe(`http://127.0.0.1:${port}/pages/api-item.html`)
  expect((await openTabs(probe)).length).toBe(before)

  // A sign-in page: nothing read, the tab left open for the user
  await rpc({ path: 'ext.pageApiSave', args: [{ name: 'private', url: `http://127.0.0.1:${port}/pages/protected.html?x={x}`, fields: { t: 'h1' } }] })
  const wall = await rpc({ path: 'ext.pageApi', args: ['private', { x: '1' }] })
  expect(wall.result).toMatchObject({ loginWall: true })
  expect((await openTabs(probe)).some(t => t.id === wall.result.tabId)).toBe(true)

  // Trying a definition on an open tab, before saving it
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/pages/api-item.html?id=9`)
  await page.locator('#ready').waitFor({ state: 'attached' })
  const tabId = (await openTabs(probe)).find(t => t.url.includes('id=9'))!.id
  const tried = await rpc({ path: 'ext.pageApiTry', args: [tabId, { fields: { title: 'h1', bad: 'a[[' } }] })
  expect(tried).toMatchObject({ ok: true, result: { data: { title: 'Item 9', bad: null }, invalid: ['bad'] } })
  expect(await rpc({ path: 'ext.pageApiTry', args: [tabId, { fields: {} }] })).toMatchObject({ ok: false, error: expect.stringContaining('needs fields') })
  // ... or on an address
  const visited = await rpc({ path: 'ext.pageApiTry', args: [`http://127.0.0.1:${port}/pages/api-item.html?id=3`, { wait: '#ready', fields: { title: 'h1' } }] })
  expect(visited).toMatchObject({ ok: true, result: { data: { title: 'Item 3' } } })

  // The settings list them; deleting is logged like every call
  await probe.goto(probe.url().replace(/#.*$/, '') + '#assistants/apis')
  await expect(probe.getByText('One item')).toBeVisible()
  await probe.getByRole('button', { name: 'Delete private' }).click()
  await expect(probe.getByRole('button', { name: 'Delete private' })).toHaveCount(0)
  expect(await rpc({ path: 'ext.pageApiDelete', args: ['ITEM'] })).toMatchObject({ ok: true, result: { deleted: 'item' } })
  expect(await rpc({ path: 'ext.pageApis' })).toMatchObject({ ok: true, result: [] })
  const log = await probe.evaluate(async () => (await chrome.storage.local.get('bridgeLog')).bridgeLog as { path: string; outcome: string }[])
  expect(log.some(e => e.path === 'ext.pageApiDelete' && e.outcome === 'ok')).toBe(true)

  // Finding a page's own API is "Read and drive pages", which is off
  expect(await rpc({ path: 'ext.apiDiscover', args: [tabId] })).toMatchObject({ ok: false, code: 'capability-off' })
  expect(await rpc({ path: 'ext.pageFetch', args: [tabId, '/api/items.json'] })).toMatchObject({ ok: false, code: 'capability-off' })
})

test('the Page APIs tab checks a definition as it is typed, saves it and tries it on an open tab', async ({ probe, context, port }) => {
  await configure(probe, ['read', 'tabs'])
  await probe.evaluate(() => chrome.permissions.request({ origins: ['http://127.0.0.1/*'] }).catch(() => false))
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/pages/api-item.html?id=5`)
  await page.locator('#ready').waitFor({ state: 'attached' })
  await probe.bringToFront()
  await probe.goto(probe.url().replace(/#.*$/, '') + '#assistants/apis')
  await probe.getByRole('button', { name: 'New page API' }).click()
  const editor = probe.getByRole('textbox', { name: 'Page API definition (JSON)' })
  await editor.fill('{"name": "list", "url": "https://x.test/{a}", "fields": {}}')
  await expect(probe.getByText('is a word of the command line')).toBeVisible()
  await expect(probe.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  await editor.fill(JSON.stringify({ name: 'ui-item', url: `http://127.0.0.1:${port}/pages/api-item.html?id={id}`, fields: { title: 'h1' } }))
  await probe.getByRole('combobox', { name: 'Tab to try it on' }).selectOption({ label: 'Item page' })
  await probe.getByRole('button', { name: 'Try on this tab' }).click()
  await expect(probe.getByLabel('Try result')).toContainText('"title": "Item 5"')
  await probe.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(probe.getByText('Saved (1)')).toBeVisible()
  expect(await probe.evaluate(async () => ((await chrome.storage.local.get('pageApis')).pageApis as { name: string }[])[0].name)).toBe('ui-item')
})
