/** The user's selection (`gambiarra selection`) and the inbox of hand-offs to assistants: popup message, gesture, CLI */
import { expect } from '@playwright/test'
import type { Frame, Page } from '@playwright/test'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { allOff, setSettings, test } from './fixtures'

const CLI = resolve(import.meta.dirname, '../../bridge/cli.mjs')

function cli(state: string, args: string[]) {
  return new Promise<{ code: number; stdout: string; stderr: string }>(done => {
    const child = spawn(process.execPath, [CLI, ...args], { cwd: tmpdir(), env: { ...process.env, GAMBIARRA_STATE: state, GAMBIARRA_CLIENT: 'e2e' } })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', d => (stdout += d))
    child.stderr.on('data', d => (stderr += d))
    child.on('close', code => done({ code: code ?? -1, stdout, stderr }))
  })
}

const setCaps = (probe: Page, capabilities: string[]) => probe.evaluate(c => chrome.storage.local.set({ bridge: c }), { setUp: true, capabilities, recipes: [] })
const tabIdOf = (probe: Page, part: string) => probe.evaluate(async p => (await chrome.tabs.query({})).find(t => (t.url || t.pendingUrl || '').includes(p))?.id, part)
const inbox = (probe: Page) => probe.evaluate(async () => ((await chrome.storage.local.get('bridge:inbox'))['bridge:inbox'] ?? []) as { id: string; kind: string; title: string; url: string; text?: string; note?: string; from: string }[])

/** Selects the whole of an element's text, as a user dragging over it would */
const select = (target: Page | Frame, selector: string) =>
  target.evaluate(sel => {
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    const range = document.createRange()
    range.selectNodeContents(document.querySelector(sel)!)
    getSelection()!.removeAllRanges()
    getSelection()!.addRange(range)
  }, selector)
const unselect = (target: Page | Frame) => target.evaluate(() => getSelection()!.removeAllRanges())

test('selection: the text selected in a tab, from the page or a frame; never a field; needs "read"; not on extension pages', async ({ probe, context, port, rpc, state }) => {
  await setCaps(probe, ['tabs'])
  await setSettings(probe, { ...allOff(), bridge: { enabled: true } })
  await expect.poll(async () => (await rpc({ path: 'ext.ping' })).ok, { timeout: 15_000 }).toBe(true)
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/pages/handoff.html`)
  const frame = page.frames().find(f => f.url().includes('handoff-frame'))!
  await frame.waitForSelector('#inner')
  const tabId = await tabIdOf(probe, '/pages/handoff.html')
  await select(page, '#quote')

  expect(await rpc({ path: 'ext.selection', args: [tabId] })).toMatchObject({ ok: false, code: 'capability-off' })
  await setCaps(probe, ['read'])
  const top = await rpc({ path: 'ext.selection', args: [tabId] })
  expect(top.ok, top.error).toBe(true)
  expect(top.result).toMatchObject({ tabId, title: 'Hand-off page', selection: 'The tide waits for no one, said the harbour master.' })
  expect(top.result.truncated).toBeUndefined()

  // Text selected inside a field is what was typed there: never returned
  await unselect(page)
  await page.evaluate(() => (document.getElementById('field') as HTMLInputElement).select())
  expect((await rpc({ path: 'ext.selection', args: [tabId] })).result.selection).toBe('')

  // Nothing in the page, something in a frame of it
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await select(frame, '#inner')
  expect((await rpc({ path: 'ext.selection', args: [tabId] })).result.selection).toBe('Words inside the frame.')

  // Through the command line, and "nothing is selected" (exit 0)
  const said = await cli(state, ['selection', String(tabId)])
  expect(said.code, said.stderr).toBe(0)
  expect(said.stdout).toContain('Words inside the frame.')
  await unselect(frame)
  const none = await cli(state, ['selection', String(tabId), '--json'])
  expect(none.code, none.stderr).toBe(0)
  expect(JSON.parse(none.stdout)).toMatchObject({ selection: '', title: 'Hand-off page' })
  expect((await cli(state, ['selection', String(tabId)])).stdout).toContain('Nothing is selected')

  // The extension's own pages are off limits
  const own = await tabIdOf(probe, 'options.html')
  expect(await rpc({ path: 'ext.selection', args: [own] })).toMatchObject({ ok: false })
})

test('inbox: the popup sends a page with a note and the selection; assistants list, take and remove; only while the bridge is on', async ({ probe, context, port, rpc, state }) => {
  await setCaps(probe, ['tabs'])
  await setSettings(probe, { ...allOff(), bridge: { enabled: true } })
  await expect.poll(async () => (await rpc({ path: 'ext.ping' })).ok, { timeout: 15_000 }).toBe(true)
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/pages/handoff.html`)
  const tabId = await tabIdOf(probe, '/pages/handoff.html')
  const send = (payload: object) => probe.evaluate(p => chrome.runtime.sendMessage({ type: 'bridge:inboxAdd', payload: p }).catch(() => undefined), payload)

  // What the popup sends: the text it read, and a note
  expect(await send({ tabId, note: 'Summarize this', text: 'chosen words' })).toMatchObject({ ok: true, result: { kind: 'selection' } })
  // Without text, the worker reads the selection itself
  await select(page, '#quote')
  expect(await send({ tabId })).toMatchObject({ ok: true, result: { kind: 'selection' } })
  await unselect(page)
  expect(await send({ tabId, text: '' })).toMatchObject({ ok: true, result: { kind: 'page' } })
  // Not a web page
  expect(await send({ tabId: await tabIdOf(probe, 'options.html'), text: '' })).toMatchObject({ ok: false })

  const stored = await inbox(probe)
  expect(stored.map(i => [i.kind, i.text ?? null, i.note ?? null, i.from])).toEqual([
    ['selection', 'chosen words', 'Summarize this', 'popup'],
    ['selection', 'The tide waits for no one, said the harbour master.', null, 'popup'],
    ['page', null, null, 'popup'],
  ])
  // Title and address come from the browser's tab
  expect(stored[0]).toMatchObject({ title: 'Hand-off page', url: `http://127.0.0.1:${port}/pages/handoff.html` })

  // Assistants need the "inbox" capability
  expect(await rpc({ path: 'ext.inbox', args: [{}] })).toMatchObject({ ok: false, code: 'capability-off' })
  expect((await cli(state, ['inbox'])).code).toBe(6)
  await setCaps(probe, ['inbox'])
  const listed = await rpc({ path: 'ext.inbox', args: [{ limit: 2 }] })
  expect(listed.ok, listed.error).toBe(true)
  expect(listed.result).toMatchObject({ left: 1, taken: false })
  expect(listed.result.items.map((i: { id: string }) => i.id)).toEqual([stored[0].id, stored[1].id])
  expect(await inbox(probe)).toHaveLength(3)

  const text = await cli(state, ['inbox'])
  expect(text.code, text.stderr).toBe(0)
  expect(text.stdout).toContain('Note: Summarize this')
  expect(text.stdout).toContain('> chosen words')

  const taken = await cli(state, ['inbox', '--take', '--limit', '1', '--json'])
  expect(taken.code, taken.stderr).toBe(0)
  expect(JSON.parse(taken.stdout)).toMatchObject({ taken: true, left: 2, items: [{ id: stored[0].id }] })
  expect((await inbox(probe)).map(i => i.id)).toEqual([stored[1].id, stored[2].id])

  const done = await rpc({ path: 'ext.inboxDone', args: [[stored[2].id]] })
  expect(done).toMatchObject({ ok: true, result: { removed: 1, left: 1 } })
  expect((await cli(state, ['inbox', 'done', stored[1].id])).code).toBe(0)
  expect(await inbox(probe)).toEqual([])
  expect((await cli(state, ['inbox'])).stdout).toContain('The inbox is empty')

  // The bridge off: nothing answers, nothing is added
  await setSettings(probe, allOff())
  await expect.poll(async () => (await send({ tabId, text: 'x' })) === undefined).toBe(true)
  expect(await inbox(probe)).toEqual([])
})

test('inbox: a compass gesture sends the page with what was selected before the double-click; with the bridge off it sends nothing', async ({ probe, context, port }) => {
  await setCaps(probe, [])
  const off = allOff()
  const actions = { ...off.gestures.actions, s: 'sendToInbox' }
  await setSettings(probe, { ...off, gestures: { ...off.gestures, enabled: true, actions }, bridge: { enabled: true } } as never)
  const url = `http://127.0.0.1:${port}/pages/handoff.html`
  const page = await context.newPage()
  await page.goto(url)
  await probe.evaluate(async u => {
    const [tab] = await chrome.tabs.query({ url: u })
    await chrome.scripting.executeScript({ target: { tabId: tab.id!, allFrames: true }, files: ['gestures.js'] })
  }, url)
  await page.bringToFront()

  const quote = (await page.locator('#quote').boundingBox())!
  const gesture = async () => {
    const x = quote.x + 700
    const y = quote.y + 300
    await page.mouse.dblclick(x, y)
    await page.waitForTimeout(150)
    await page.mouse.move(x, y + 70) // down
  }

  await select(page, '#quote')
  await gesture()
  await expect.poll(async () => (await inbox(probe)).length).toBe(1)
  expect((await inbox(probe))[0]).toMatchObject({ kind: 'selection', from: 'gesture', text: 'The tide waits for no one, said the harbour master.', url, title: 'Hand-off page' })

  // No selection: the page alone
  await gesture()
  await expect.poll(async () => (await inbox(probe)).length).toBe(2)
  expect((await inbox(probe))[1]).toMatchObject({ kind: 'page', from: 'gesture' })

  // The bridge off: the page says so, and nothing is sent
  await setSettings(probe, { ...off, gestures: { ...off.gestures, enabled: true, actions } } as never)
  await page.waitForTimeout(300)
  await gesture()
  await page.waitForTimeout(800)
  expect(await inbox(probe)).toHaveLength(2)
})

test('inbox UI: the popup sends the page with a note and the selection; the Assistants inbox lists, removes and clears', async ({ probe, context, port, extensionId }) => {
  await setCaps(probe, [])
  await setSettings(probe, { ...allOff(), bridge: { enabled: true } })
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/pages/handoff.html`)
  await select(page, '#quote')
  const tabId = await tabIdOf(probe, '/pages/handoff.html')

  const popup = await context.newPage()
  await popup.goto(`chrome-extension://${extensionId}/popup.html?tab=${tabId}`)
  const card = popup.getByLabel('Send to assistants')
  await expect(card.getByLabel(/With the selected text/)).toBeChecked()
  await card.getByLabel('Note for assistants').fill('Check the quote')
  await card.getByRole('button', { name: 'Send page and selection' }).click()
  await expect(card.getByRole('status')).toContainText('Sent, with the selected text')
  await card.getByLabel(/With the selected text/).uncheck()
  await card.getByRole('button', { name: 'Send page' }).click()
  await expect.poll(async () => (await inbox(probe)).map(i => [i.kind, i.note ?? null])).toEqual([['selection', 'Check the quote'], ['page', null]])

  await probe.goto(`chrome-extension://${extensionId}/options.html#assistants/inbox`)
  await expect(probe.getByRole('heading', { name: 'Inbox (2)' })).toBeVisible()
  await expect(probe.getByText('Check the quote')).toBeVisible()
  await expect(probe.getByText(/cannot read the inbox until you tick/)).toBeVisible()
  await probe.getByRole('button', { name: 'Remove Hand-off page' }).first().click()
  await expect(probe.getByRole('heading', { name: 'Inbox (1)' })).toBeVisible()
  await probe.getByRole('button', { name: 'Clear' }).click()
  await expect(probe.getByText('Nothing waiting.')).toBeVisible()
  expect(await inbox(probe)).toEqual([])
})
