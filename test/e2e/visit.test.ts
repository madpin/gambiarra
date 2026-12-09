/** Reading an address in the user's browser (ext.visit), and a recipe's dry run, through the real bridge */
import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { allOff, setSettings, test } from './fixtures'

const openTabs = (page: Page) => page.evaluate(async () => (await chrome.tabs.query({})).map(t => ({ id: t.id!, url: t.url || t.pendingUrl || '' })))

test('visit: opens an address in a background tab, reads it and closes it; a sign-in page stays open; needs read and tabs', async ({ probe, port, rpc }) => {
  const configure = (capabilities: string[], recipes: unknown[] = []) => probe.evaluate(c => chrome.storage.local.set({ bridge: c }), { setUp: true, capabilities, recipes })
  await configure(['read'])
  await setSettings(probe, { ...allOff(), bridge: { enabled: true } })
  await expect.poll(async () => (await rpc({ path: 'ext.ping' })).ok, { timeout: 15_000 }).toBe(true)
  const article = `http://127.0.0.1:${port}/pages/visited.html`

  expect(await rpc({ path: 'ext.visit', args: [article, 'content'] })).toMatchObject({ ok: false, code: 'capability-off' })
  await configure(['read', 'tabs'])
  expect(await rpc({ path: 'ext.visit', args: ['chrome://settings', 'content'] })).toMatchObject({ ok: false })
  expect(await rpc({ path: 'ext.visit', args: ['file:///etc/hosts', 'content'] })).toMatchObject({ ok: false })

  const before = (await openTabs(probe)).length
  const read = await rpc({ path: 'ext.visit', args: [article, 'content', { format: 'text' }] })
  expect(read.ok, read.error).toBe(true)
  expect(read.result).toMatchObject({ title: 'The visited article' })
  expect(read.result.content).toContain('opened by an assistant')
  expect(read.result.tabId).toBeUndefined()
  expect((await openTabs(probe)).length).toBe(before)

  const snap = await rpc({ path: 'ext.visit', args: [article, 'snapshot', {}, { keep: true }] })
  expect(snap.ok, snap.error).toBe(true)
  expect(snap.result.headings[0]).toMatchObject({ text: 'The visited article' })
  expect((await openTabs(probe)).some(t => t.id === snap.result.tabId)).toBe(true)

  const wall = await rpc({ path: 'ext.visit', args: [`http://127.0.0.1:${port}/pages/protected.html`, 'content'] })
  expect(wall.ok, wall.error).toBe(true)
  expect(wall.result).toMatchObject({ loginWall: true, landed: `http://127.0.0.1:${port}/login` })
  expect((await openTabs(probe)).find(t => t.id === wall.result.tabId)?.url).toContain('/login?next=')
})

test('a recipe dry run says what it would close and changes nothing, without a yes', async ({ probe, context, port, rpc }) => {
  const recipes = [{ id: 'r1', name: 'Close local', ask: true, steps: [{ kind: 'saveWindow' }, { kind: 'closeSite', host: '127.0.0.1' }] }]
  await probe.evaluate(c => chrome.storage.local.set({ bridge: c }), { setUp: true, capabilities: ['tabs', 'recipes'], recipes })
  await setSettings(probe, { ...allOff(), bridge: { enabled: true } })
  await expect.poll(async () => (await rpc({ path: 'ext.ping' })).ok, { timeout: 15_000 }).toBe(true)
  for (const p of ['/a', '/b']) await (await context.newPage()).goto(`http://127.0.0.1:${port}${p}`)

  const plan = await rpc({ path: 'ext.recipePlan', args: ['close local'] })
  expect(plan.ok, plan.error).toBe(true)
  expect(plan.result).toMatchObject({ recipe: 'Close local', closesTabs: true, needsConfirm: true })
  expect(plan.result.steps.map((s: { kind: string; plan: Record<string, unknown> }) => [s.kind, s.plan.wouldClose ?? s.plan.wouldSave])).toEqual([['saveWindow', expect.any(Number)], ['closeSite', 2]])
  expect((await openTabs(probe)).filter(t => t.url.startsWith('http://127.0.0.1')).length).toBe(2)
  expect(await probe.evaluate(async () => (await chrome.storage.local.get('sessions')).sessions)).toBeUndefined()
  expect(await rpc({ path: 'ext.recipePlan', args: ['nope'] })).toMatchObject({ ok: false, code: 'unknown-recipe' })
})
