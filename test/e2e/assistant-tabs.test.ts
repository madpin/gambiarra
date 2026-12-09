/** Tabs assistants open: the "Assistant" group, and closing an assistant's own tabs without a yes, through the real bridge */
import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { allOff, setSettings, test } from './fixtures'

type Rpc = (body: object) => Promise<{ ok: boolean; result?: any; error?: string; code?: string }>

const configure = (probe: Page, capabilities: string[], extra: object = {}) =>
  probe.evaluate(c => chrome.storage.local.set({ bridge: c }), { setUp: true, capabilities, recipes: [], ...extra })

const bridgeOn = async (probe: Page, rpc: Rpc, capabilities: string[], extra: object = {}) => {
  await configure(probe, capabilities, extra)
  await setSettings(probe, { ...allOff(), bridge: { enabled: true } })
  await expect.poll(async () => (await rpc({ path: 'ext.ping' })).ok, { timeout: 15_000 }).toBe(true)
}

const groupOf = (probe: Page, tabId: number) =>
  probe.evaluate(async id => {
    const tab = await chrome.tabs.get(id)
    if (tab.groupId === -1) return null
    const g = await chrome.tabGroups.get(tab.groupId)
    return { id: g.id, title: g.title, color: g.color }
  }, tabId)

const assistantGroups = (probe: Page) => probe.evaluate(async () => (await chrome.tabGroups.query({ title: 'Assistant' })).length)
const exists = (probe: Page, tabId: number) => probe.evaluate(async id => !!(await chrome.tabs.get(id).catch(() => undefined)), tabId)

test('tabs an assistant opens go into one "Assistant" group; it may close its own tabs without a yes, never yours', async ({ probe, context, port, rpc }) => {
  await bridgeOn(probe, rpc, ['tabs', 'read'])
  const base = `http://127.0.0.1:${port}`

  // A page read and closed again leaves no group behind
  const read = await rpc({ path: 'ext.visit', args: [`${base}/pages/visited.html`, 'content'] })
  expect(read.ok, read.error).toBe(true)
  expect(await assistantGroups(probe)).toBe(0)

  const first = await rpc({ path: 'tabs.create', args: [{ url: `${base}/assistant/1`, active: false }] })
  expect(first.ok, first.error).toBe(true)
  const group = await groupOf(probe, first.result.id)
  expect(group).toMatchObject({ title: 'Assistant', color: 'grey' })

  // The next one joins the same group, and so does a page an assistant reads and keeps open
  const second = await rpc({ path: 'tabs.create', args: [{ url: `${base}/assistant/2`, active: false }] })
  expect((await groupOf(probe, second.result.id))?.id).toBe(group!.id)
  const kept = await rpc({ path: 'ext.visit', args: [`${base}/pages/visited.html`, 'snapshot', {}, { keep: true }] })
  expect(kept.ok, kept.error).toBe(true)
  expect((await groupOf(probe, kept.result.tabId))?.id).toBe(group!.id)
  expect(await assistantGroups(probe)).toBe(1)

  const mine = await context.newPage()
  await mine.goto(`${base}/user-tab`)
  const userTab = await probe.evaluate(async () => (await chrome.tabs.query({})).find(t => (t.url ?? '').endsWith('/user-tab'))!.id!)
  expect(await groupOf(probe, userTab)).toBeNull()

  // A tab the user opened, alone or mixed in, still needs a yes; so does a tab another assistant opened
  expect(await rpc({ path: 'tabs.remove', args: [userTab] })).toMatchObject({ ok: false, code: 'needs-confirm' })
  expect(await rpc({ path: 'tabs.remove', args: [[first.result.id, userTab]] })).toMatchObject({ ok: false, code: 'needs-confirm' })
  expect(await rpc({ path: 'tabs.remove', args: [[second.result.id]], client: 'someone-else' })).toMatchObject({ ok: false, code: 'needs-confirm' })
  // Moving the user's tab into a window the assistant opens does not make it the assistant's
  const moved = await rpc({ path: 'windows.create', args: [{ url: `${base}/assistant/new-window`, tabId: userTab }] })
  expect(moved.ok, moved.error).toBe(true)
  expect(moved.result.tabs.map((t: { id: number }) => t.id)).toContain(userTab)
  expect(await rpc({ path: 'tabs.remove', args: [userTab] })).toMatchObject({ ok: false, code: 'needs-confirm' })
  expect(await groupOf(probe, userTab)).toBeNull()
  expect(await exists(probe, first.result.id)).toBe(true)
  expect(await exists(probe, userTab)).toBe(true)

  // Its own tabs: no yes needed
  const closed = await rpc({ path: 'tabs.remove', args: [[first.result.id, second.result.id]] })
  expect(closed.ok, closed.error).toBe(true)
  expect(await exists(probe, first.result.id)).toBe(false)
  expect(await exists(probe, second.result.id)).toBe(false)
  expect(await rpc({ path: 'tabs.remove', args: [kept.result.tabId] })).toMatchObject({ ok: true })
  expect(await exists(probe, userTab)).toBe(true)
  // The log says why it needed no yes
  const log = await probe.evaluate(async () => ((await chrome.storage.local.get('bridgeLog')).bridgeLog as { path: string; args: string; outcome: string }[]).filter(e => e.path === 'tabs.remove' && e.outcome === 'ok'))
  expect(log.every(e => e.args.includes('(its own tabs)'))).toBe(true)
})

test('with grouping switched off, assistant tabs stay ungrouped and can still be closed by the assistant', async ({ probe, port, rpc }) => {
  await bridgeOn(probe, rpc, ['tabs'], { groupAssistantTabs: false })
  const created = await rpc({ path: 'tabs.create', args: [{ url: `http://127.0.0.1:${port}/assistant/off`, active: false }] })
  expect(created.ok, created.error).toBe(true)
  expect(await groupOf(probe, created.result.id)).toBeNull()
  const win = await rpc({ path: 'windows.create', args: [{ url: [`http://127.0.0.1:${port}/assistant/w1`, `http://127.0.0.1:${port}/assistant/w2`] }] })
  expect(win.ok, win.error).toBe(true)
  expect(await assistantGroups(probe)).toBe(0)
  expect(await rpc({ path: 'tabs.remove', args: [[created.result.id, ...win.result.tabs.map((t: { id: number }) => t.id)]] })).toMatchObject({ ok: true })
  expect(await exists(probe, created.result.id)).toBe(false)
})
