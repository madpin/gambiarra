/** The read-side commands an assistant runs (`gambiarra tabs`, `find`, `content --section`, `screenshot`, `wait-signin`), through the real command line */
import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { allOff, setSettings, test } from './fixtures'

const CLI = resolve(import.meta.dirname, '../../bridge/cli.mjs')

/** Runs `gambiarra <args>` against this test's helper */
function cli(state: string, args: string[], cwd = tmpdir()) {
  return new Promise<{ code: number; stdout: string; stderr: string }>(done => {
    const child = spawn(process.execPath, [CLI, ...args], { cwd, env: { ...process.env, GAMBIARRA_STATE: state, GAMBIARRA_CLIENT: 'e2e' } })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', d => (stdout += d))
    child.stderr.on('data', d => (stderr += d))
    child.on('close', code => done({ code: code ?? -1, stdout, stderr }))
  })
}

const bridgeOn = async (probe: Page, rpc: (b: object) => Promise<{ ok: boolean }>, capabilities: string[]) => {
  await probe.evaluate(c => chrome.storage.local.set({ bridge: c }), { setUp: true, capabilities, recipes: [] })
  await setSettings(probe, { ...allOff(), bridge: { enabled: true } })
  await expect.poll(async () => (await rpc({ path: 'ext.ping' })).ok, { timeout: 15_000 }).toBe(true)
}
const setCaps = (probe: Page, capabilities: string[]) => probe.evaluate(c => chrome.storage.local.set({ bridge: c }), { setUp: true, capabilities, recipes: [] })
const tabIdOf = (probe: Page, part: string) => probe.evaluate(async p => (await chrome.tabs.query({})).find(t => (t.url || t.pendingUrl || '').includes(p))?.id, part)

test('tabs and find: compact listings; find skips the sources whose capability is off', async ({ probe, context, port, rpc, state }) => {
  await bridgeOn(probe, rpc, ['tabs'])
  const base = `http://127.0.0.1:${port}`
  for (const p of ['/pages/article.html', '/pages/long-article.html']) await (await context.newPage()).goto(base + p)

  const listed = await cli(state, ['tabs', '--json'])
  expect(listed.code, listed.stderr).toBe(0)
  const tabs = JSON.parse(listed.stdout) as { id: number; windowId: number; title: string; url: string; active: boolean; group: string | null }[]
  expect(tabs.map(t => t.title)).toEqual(expect.arrayContaining(['The Field Guide to Tides']))
  expect(Object.keys(tabs[0]).sort()).toEqual(['active', 'group', 'id', 'pinned', 'title', 'url', 'windowId'])

  const text = await cli(state, ['tabs', '--search', 'FIELD guide'])
  expect(text.code, text.stderr).toBe(0)
  expect(text.stdout).toMatch(/Window \d+.*: 1 tab\b/)
  expect(text.stdout).toContain(`The Field Guide to Tides — 127.0.0.1:${port}/pages/long-article.html`)
  expect(text.stdout).not.toContain('Great Tide Report')
  expect((await cli(state, ['tabs', '--window', 'current', '--json'])).code).toBe(0)

  // Only tabs on: bookmarks and history are skipped, not an error
  const onlyTabs = await cli(state, ['find', 'tide', '--json'])
  expect(onlyTabs.code, onlyTabs.stderr).toBe(0)
  const r1 = JSON.parse(onlyTabs.stdout)
  expect(r1.status).toMatchObject({ bookmarks: 'skipped (capability off)', history: 'skipped (capability off)' })
  expect(r1.results.tabs.length).toBe(2)

  // With bookmarks on: a bookmark to an open page is not repeated
  await setCaps(probe, ['tabs', 'bookmarks'])
  await probe.evaluate(async b => {
    await chrome.bookmarks.create({ title: 'Field guide (bookmark)', url: `${b}/pages/long-article.html` })
    await chrome.bookmarks.create({ title: 'Tide tables', url: 'https://tides.example.org/' })
  }, base)
  const both = JSON.parse((await cli(state, ['find', 'tide', '--json'])).stdout)
  expect(both.results.bookmarks.map((b: { url: string }) => b.url)).toEqual(['https://tides.example.org/'])
  expect(both.status.history).toBe('skipped (capability off)')
  const printed = await cli(state, ['find', 'tide'])
  expect(printed.stdout).toContain('Bookmarks: 1 found')
  expect(printed.stdout).toContain('History (last 90 days): skipped (capability off)')

  // None of the three on: exit 6
  await setCaps(probe, ['read'])
  const none = await cli(state, ['find', 'tide'])
  expect(none.code).toBe(6)
  expect(none.stderr).toContain('capability-off')
  expect((await cli(state, ['tabs'])).code).toBe(6)
})

test('content in parts: one section, an offset, and the headings to choose from', async ({ probe, context, port, rpc, state }) => {
  await bridgeOn(probe, rpc, ['tabs', 'read'])
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/pages/long-article.html`)
  const id = (await tabIdOf(probe, 'long-article.html'))!

  const section = await rpc({ path: 'ext.content', args: [id, { section: 'when the water' }] })
  expect(section.ok, section.error).toBe(true)
  expect(section.result.section).toEqual({ query: 'when the water', found: true, heading: 'When the water comes higher' })
  expect(section.result.content).toContain('storm surge')
  expect(section.result.content).not.toContain('nearest gauge')
  expect(section.result.outline.map((h: { text: string }) => h.text)).toEqual(expect.arrayContaining(['Getting started', 'Finding a gauge', 'Questions people ask']))

  const viaCli = await cli(state, ['content', String(id), '--section', 'finding a gauge', '--format', 'text'])
  expect(viaCli.code, viaCli.stderr).toBe(0)
  expect(viaCli.stdout).toContain('section "Finding a gauge"')
  expect(viaCli.stdout).toContain('harbour office')
  expect(viaCli.stdout).not.toContain('Each line of the table')

  const missing = await cli(state, ['content', String(id), '--section', 'no such heading'])
  expect(missing.code).toBe(1)
  expect(missing.stderr).toContain('No heading contains "no such heading"')
  expect(missing.stderr).toContain('Questions people ask')

  const first = await cli(state, ['content', String(id), '--max', '500', '--format', 'text'])
  const header = /characters 0–(\d+) of (\d+); next: --offset (\d+)/.exec(first.stdout)
  expect(header, first.stdout.slice(0, 300)).not.toBeNull()
  const second = await cli(state, ['content', String(id), '--max', '500', '--format', 'text', '--offset', header![3]])
  expect(second.code, second.stderr).toBe(0)
  expect(second.stdout).toContain(`characters ${header![3]}–`)
})

test('screenshot: what a tab shows, refused for a tab that is not shown, a protected page, or without read access', async ({ probe, context, port, rpc, state }) => {
  await bridgeOn(probe, rpc, ['tabs'])
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/pages/article.html`)
  const hidden = await context.newPage()
  await hidden.goto(`http://127.0.0.1:${port}/pages/visited.html`)
  await page.bringToFront()
  const shownId = (await tabIdOf(probe, 'article.html'))!
  const hiddenId = (await tabIdOf(probe, 'visited.html'))!
  const dir = mkdtempSync(join(tmpdir(), 'gb-shot-'))

  expect((await cli(state, ['screenshot', String(shownId)], dir)).code).toBe(6)
  await setCaps(probe, ['tabs', 'read'])

  // Not shown in its window: refused, and the tab it shows is left as it was
  const notShown = await cli(state, ['screenshot', String(hiddenId)], dir)
  expect(notShown.code).toBe(1)
  expect(notShown.stderr).toContain('not the tab shown in its window')
  expect(await probe.evaluate(async id => (await chrome.tabs.get(id)).active, shownId)).toBe(true)
  expect(await probe.evaluate(async id => (await chrome.tabs.get(id)).active, hiddenId)).toBe(false)
  expect(existsSync(join(dir, `screenshot-${hiddenId}.png`))).toBe(false)

  // The extension's own page on screen: refused by the policy
  await probe.bringToFront()
  const own = await cli(state, ['screenshot'], dir)
  expect(own.code).toBe(1)
  expect(own.stderr).toContain('Refused')

  // A web page on screen: the policy lets it through, by tab id and without one. Chrome itself then wants access to every
  // site to capture, which the test build does not have (only 127.0.0.1), so this ends in Chrome's permission error; with
  // "Read page content" ticked the user's browser has it. The PNG writing is unit tested (listing.test.ts).
  await page.bringToFront()
  for (const args of [['screenshot', String(shownId), '-o', 'page.png', '--json'], ['screenshot']]) {
    const shot = await cli(state, args, dir)
    expect(shot.code, args.join(' ')).toBe(1)
    expect(shot.stdout + shot.stderr).not.toContain('Refused')
    expect(shot.stderr).toMatch(/<all_urls>' or 'activeTab' permission is required/)
  }
  expect((await cli(state, ['content', String(shownId), '--section'], dir)).code).toBe(64)
})

test('wait-signin: returns once the tab has left the sign-in page; times out with 9; a closed tab is 1', async ({ probe, context, port, rpc, state }) => {
  await bridgeOn(probe, rpc, ['tabs'])
  const base = `http://127.0.0.1:${port}`
  const login = await context.newPage()
  await login.goto(`${base}/pages/protected.html`)
  await expect.poll(() => login.url()).toContain('/login?next=')
  const id = (await tabIdOf(probe, '/login?next='))!

  // Still on the sign-in page: times out with exit 9
  const timedOut = await cli(state, ['wait-signin', String(id), '--timeout', '2', '--json'])
  expect(timedOut.code).toBe(9)
  expect(JSON.parse(timedOut.stdout)).toMatchObject({ ok: false, code: 'timeout', tabId: id })

  // The user signs in: the page moves on, and the wait ends with its address
  const waiting = cli(state, ['wait-signin', String(id), '--timeout', '30'])
  await new Promise(r => setTimeout(r, 1500))
  await login.goto(`${base}/pages/visited.html`)
  const done = await waiting
  expect(done.code, done.stderr).toBe(0)
  expect(done.stdout).toContain(`Signed in: tab ${id} is now at ${base}/pages/visited.html`)

  // Not on a sign-in page at all: done at once
  const already = await cli(state, ['wait-signin', String(id), '--json'])
  expect(already.code).toBe(0)
  expect(JSON.parse(already.stdout)).toMatchObject({ ok: true, done: true, wasSignIn: false })

  // The tab is closed while waiting: exit 1
  await login.goto(`${base}/login?next=/x`)
  const closing = cli(state, ['wait-signin', String(id), '--timeout', '30'])
  await new Promise(r => setTimeout(r, 1500))
  await login.close()
  const closed = await closing
  expect(closed.code).toBe(1)
  expect(closed.stderr).toContain('was closed')

  expect((await cli(state, ['wait-signin', 'abc'])).code).toBe(64)
})
