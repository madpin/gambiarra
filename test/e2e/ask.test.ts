/** Asking the user in the browser: destructive calls confirmed in a window of the extension (--ask), and `ext.ask` */
import { expect } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { allOff, setSettings, test } from './fixtures'

const CLI = resolve(import.meta.dirname, '../../bridge/cli.mjs')

/** Runs `gambiarra <args>` against this test's helper */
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

type Rpc = (body: object) => Promise<{ ok: boolean; result?: any; error?: string; code?: string }>

const configure = (probe: Page, capabilities: string[], confirmInBrowser = false) =>
  probe.evaluate(c => chrome.storage.local.set({ bridge: c }), { setUp: true, capabilities, recipes: [], confirmInBrowser })

async function bridgeOn(probe: Page, rpc: Rpc, capabilities: string[], confirmInBrowser = false) {
  await configure(probe, capabilities, confirmInBrowser)
  await setSettings(probe, { ...allOff(), bridge: { enabled: true } })
  await expect.poll(async () => (await rpc({ path: 'ext.ping' })).ok, { timeout: 15_000 }).toBe(true)
}

/** Opens a page of the local server and returns its tab id */
async function openTab(context: BrowserContext, probe: Page, url: string) {
  await (await context.newPage()).goto(url)
  return probe.evaluate(async u => (await chrome.tabs.query({})).find(t => t.url === u)!.id!, url)
}

const askWindow = (context: BrowserContext) => context.waitForEvent('page', { predicate: p => p.url().includes('/ask.html'), timeout: 10_000 })
const tabExists = (probe: Page, id: number) => probe.evaluate(i => chrome.tabs.get(i).then(() => true, () => false), id)
const lastLog = (probe: Page) => probe.evaluate(async () => ((await chrome.storage.local.get('bridgeLog')).bridgeLog as { path: string; confirm: unknown; outcome: string; error?: string }[]).at(-1))
const asksLeft = (probe: Page) => probe.evaluate(async () => Object.keys(await chrome.storage.session.get(['bridge:ask', 'bridge:answer'])))

test('--ask: the user confirms a destructive call in the browser; yes runs it, no and closing the window decline it', async ({ probe, context, port, rpc, state }) => {
  await bridgeOn(probe, rpc, ['tabs'])
  const base = `http://127.0.0.1:${port}`

  // Yes: the tab closes, and the log says the user confirmed it in the browser
  const victim = await openTab(context, probe, `${base}/victim`)
  let shown = askWindow(context)
  const yes = rpc({ path: 'tabs.remove', args: [victim], ask: true, timeout: 60 })
  let win = await shown
  await expect(win.getByText('Close 1 tab?')).toBeVisible()
  await expect(win.getByText('Page /victim')).toBeVisible()
  await expect(win.getByText('e2e', { exact: true })).toBeVisible()
  await win.getByRole('button', { name: 'Yes, do it' }).click()
  expect(await yes).toMatchObject({ ok: true, confirmed: 'browser' })
  expect(await tabExists(probe, victim)).toBe(false)
  expect(await lastLog(probe)).toMatchObject({ path: 'tabs.remove', confirm: 'browser', outcome: 'ok' })
  await expect.poll(() => win.isClosed()).toBe(true)
  expect(await asksLeft(probe)).toEqual([])

  // No, through the command line: exit 10, the tab stays
  const kept = await openTab(context, probe, `${base}/kept`)
  shown = askWindow(context)
  const no = cli(state, ['call', 'tabs.remove', `[${kept}]`, '--ask', '--json'])
  win = await shown
  await win.getByRole('button', { name: 'No' }).click()
  const r = await no
  expect(r.code, r.stderr).toBe(10)
  expect(JSON.parse(r.stdout)).toMatchObject({ ok: false, code: 'declined' })
  expect(await tabExists(probe, kept)).toBe(true)
  expect(await lastLog(probe)).toMatchObject({ path: 'tabs.remove', outcome: 'refused', error: 'declined' })

  // Closing the window is a no
  shown = askWindow(context)
  const closed = rpc({ path: 'tabs.remove', args: [kept], ask: true, timeout: 60 })
  win = await shown
  await win.close()
  expect(await closed).toMatchObject({ ok: false, code: 'declined' })
  expect(await tabExists(probe, kept)).toBe(true)

  // A call too short for a question to end before it is not asked at all
  const short = await rpc({ path: 'tabs.remove', args: [kept], ask: true, timeout: 4 })
  expect(short).toMatchObject({ ok: false })
  expect(short.error).toContain('--timeout 10')
  expect(await tabExists(probe, kept)).toBe(true)

  // A call that would be refused anyway is never asked about
  expect(await rpc({ path: 'history.deleteAll', args: [], ask: true })).toMatchObject({ ok: false, code: 'capability-off' })
  // Without --ask or --confirm it is refused as before, and the message mentions --ask
  const plain = await rpc({ path: 'tabs.remove', args: [kept] })
  expect(plain).toMatchObject({ ok: false, code: 'needs-confirm' })
  expect(plain.error).toContain('ask=true')
})

test('"confirm in the browser": --confirm is not enough, every destructive call shows the question', async ({ probe, context, port, rpc }) => {
  await bridgeOn(probe, rpc, ['tabs'], true)
  const base = `http://127.0.0.1:${port}`
  const a = await openTab(context, probe, `${base}/a`)
  const b = await openTab(context, probe, `${base}/b`)

  let shown = askWindow(context)
  const confirmed = rpc({ path: 'tabs.remove', args: [[a, b]], confirm: true, timeout: 60 })
  let win = await shown
  await expect(win.getByText('Close 2 tabs?')).toBeVisible()
  await win.getByRole('button', { name: 'No' }).click()
  expect(await confirmed).toMatchObject({ ok: false, code: 'declined' })
  expect(await tabExists(probe, a)).toBe(true)

  // Without any flag it asks too, instead of refusing
  shown = askWindow(context)
  const bare = rpc({ path: 'tabs.remove', args: [a], timeout: 60 })
  win = await shown
  await win.getByRole('button', { name: 'Yes, do it' }).click()
  expect(await bare).toMatchObject({ ok: true, confirmed: 'browser' })
  expect(await tabExists(probe, a)).toBe(false)

  // Calls that destroy nothing never ask
  expect(await rpc({ path: 'tabs.query', args: [{}], confirm: true })).toMatchObject({ ok: true })
})

test('ext.ask: a question of the assistant’s own, one at a time; the window is out of reach of the page tools', async ({ probe, context, rpc, state }) => {
  await bridgeOn(probe, rpc, ['tabs'])
  expect(await rpc({ path: 'ext.ask', args: ['Which?'] })).toMatchObject({ ok: false, code: 'capability-off' })
  await configure(probe, ['tabs', 'ask', 'read'])

  let shown = askWindow(context)
  const asked = cli(state, ['ask', 'Archive the 12 old tabs?', '--choices', 'Archive,Keep,Later', '--details', 'news.example: 9\nblog.example: 3', '--json'])
  const win = await shown
  await expect(win.getByText('Archive the 12 old tabs?')).toBeVisible()
  await expect(win.getByText('blog.example: 3')).toBeVisible()

  // While it is open: a second question is refused, and nothing an assistant can call reads it, shows it or answers it
  expect(await rpc({ path: 'ext.ask', args: ['Another?'] })).toMatchObject({ ok: false, code: 'busy' })
  const askTab = await probe.evaluate(async () => (await chrome.tabs.query({})).find(t => t.url?.includes('/ask.html'))!)
  expect(askTab.url).toContain('chrome-extension://')
  for (const path of ['ext.content', 'ext.snapshot', 'ext.images']) {
    const r = await rpc({ path, args: [askTab.id] })
    expect(r.ok, path).toBe(false)
    expect(r.error, path).toMatch(/off limits|extension pages/)
  }
  const shot = await rpc({ path: 'tabs.captureVisibleTab', args: [askTab.windowId, { format: 'png' }] })
  expect(shot.ok).toBe(false)
  expect(shot.error).toMatch(/Refused: extension pages/)
  expect(await rpc({ path: 'storage.session.set', args: [{ 'bridge:answer': { answer: 'Archive' } }] })).toMatchObject({ ok: false, code: 'unknown-api' })
  // The lean build has no page access at all; full.test.ts checks that ext.eval and ext.cdp refuse the ask window
  expect(await rpc({ path: 'ext.eval', args: [askTab.id, '1'] })).toMatchObject({ ok: false, code: 'capability-off' })

  await win.getByRole('button', { name: 'Keep' }).click()
  const r = await asked
  expect(r.code, r.stderr).toBe(0)
  expect(JSON.parse(r.stdout)).toEqual({ answer: 'Keep' })

  // Default choices, and no answer in time is exit 10
  shown = askWindow(context)
  const late = cli(state, ['ask', 'Still there?', '--timeout', '5'])
  const w2 = await shown
  await expect(w2.getByRole('button', { name: 'Yes' })).toBeVisible()
  await expect(w2.getByRole('button', { name: 'No' })).toBeVisible()
  const t = await late
  expect(t.code, t.stderr).toBe(10)
  expect(t.stderr).toContain('did not answer within 5 s')
  await expect.poll(() => w2.isClosed()).toBe(true)
})

test('recipe --ask shows its dry run in the browser; the settings switch keeps "confirm in the browser" with the bridge set-up', async ({ probe, context, port, rpc, state }) => {
  const recipes = [{ id: 'r1', name: 'Close local', ask: true, steps: [{ kind: 'closeSite', host: '127.0.0.1' }] }]
  await probe.evaluate(c => chrome.storage.local.set({ bridge: c }), { setUp: true, capabilities: ['tabs', 'recipes'], recipes, confirmInBrowser: false })
  await setSettings(probe, { ...allOff(), bridge: { enabled: true } })
  await expect.poll(async () => (await rpc({ path: 'ext.ping' })).ok, { timeout: 15_000 }).toBe(true)
  for (const p of ['/r1', '/r2']) await (await context.newPage()).goto(`http://127.0.0.1:${port}${p}`)

  const shown = askWindow(context)
  const run = cli(state, ['recipe', 'close local', '--ask'])
  const win = await shown
  await expect(win.getByText('Run the recipe “Close local”?', { exact: false })).toBeVisible()
  await expect(win.getByText('would close 2 tabs, saved to a session first', { exact: false })).toBeVisible()
  await win.getByRole('button', { name: 'No' }).click()
  const r = await run
  expect(r.code, r.stderr).toBe(10)
  expect(await probe.evaluate(async () => (await chrome.tabs.query({})).filter(t => t.url?.startsWith('http://127.0.0.1')).length)).toBe(2)

  await probe.goto(probe.url().replace(/#.*$/, '') + '#assistants')
  const toggle = probe.getByRole('switch', { name: 'Confirm destructive calls in the browser' })
  await expect(toggle).not.toBeChecked()
  await toggle.click()
  await expect.poll(() => probe.evaluate(async () => (await chrome.storage.local.get('bridge')).bridge)).toMatchObject({ confirmInBrowser: true, capabilities: ['tabs', 'recipes'], recipes: [{ name: 'Close local' }] })
})

test('--ask never asks about ids that do not exist, and an assistant turned down twice has to wait', async ({ probe, context, port, rpc }) => {
  await bridgeOn(probe, rpc, ['tabs'])
  const kept = await openTab(context, probe, `http://127.0.0.1:${port}/kept-twice`)

  // An id that does not exist (yet) next to a real one: refused before any window opens
  const future = (await probe.evaluate(async () => Math.max(...(await chrome.tabs.query({})).map(t => t.id!)))) + 5
  const missing = await rpc({ path: 'tabs.remove', args: [[kept, future]], ask: true, timeout: 60 })
  expect(missing).toMatchObject({ ok: false, code: 'not-found' })
  expect(await asksLeft(probe)).toEqual([])
  expect(await tabExists(probe, kept)).toBe(true)

  // Two no's in a row: the third question is refused without a window
  for (let i = 0; i < 2; i++) {
    const shown = askWindow(context)
    const asked = rpc({ path: 'tabs.remove', args: [kept], ask: true, timeout: 60 })
    const win = await shown
    await win.getByRole('button', { name: 'No' }).click()
    expect(await asked).toMatchObject({ ok: false, code: 'declined' })
  }
  const again = await rpc({ path: 'tabs.remove', args: [kept], ask: true, timeout: 60 })
  expect(again).toMatchObject({ ok: false, code: 'busy' })
  expect(again.error).toMatch(/wait \d+ s/)
  expect(await asksLeft(probe)).toEqual([])
  expect(await tabExists(probe, kept)).toBe(true)
})
