/** The bookmarks organizer for assistants (`ext.bookmarks*`, `gambiarra bookmarks`), through the real bridge, with the organizer itself off */
import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { allOff, setGroups, setSettings, sleep, test } from './fixtures'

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

const configure = (probe: Page, capabilities: string[]) => probe.evaluate(c => chrome.storage.local.set({ bridge: c }), { setUp: true, capabilities, recipes: [] })

const create = (probe: Page, b: { parentId: string; title: string; url?: string }) => probe.evaluate(async x => (await chrome.bookmarks.create(x)).id, b)
const exists = (probe: Page, id: string) => probe.evaluate(async i => !!(await chrome.bookmarks.get(i).catch(() => undefined)), id)
const findUrl = (probe: Page, url: string) => probe.evaluate(async u => (await chrome.bookmarks.search({ url: u })).map(b => ({ id: b.id, parentId: b.parentId })), url)

test('assistants report, remove (with a yes), restore and sort bookmarks through the organizer, even while it is off', async ({ probe, rpc, state }) => {
  await configure(probe, ['tabs'])
  await setSettings(probe, { ...allOff(), bridge: { enabled: true } })
  await expect.poll(async () => (await rpc({ path: 'ext.ping' })).ok, { timeout: 15_000 }).toBe(true)
  expect(await rpc({ path: 'ext.bookmarksReport' })).toMatchObject({ ok: false, code: 'capability-off' })

  await configure(probe, ['bookmarks'])
  await setGroups(probe, [{ id: 'g1', title: 'Code', color: 'blue', matchers: ['github.com'] }])
  const bar = '1'
  const keep = await create(probe, { parentId: bar, title: 'Example', url: 'https://example.com/a' })
  await sleep(20)
  const copy = await create(probe, { parentId: bar, title: 'Example again', url: 'https://example.com/a?utm_source=news' })
  const empty = await create(probe, { parentId: bar, title: 'Empty E2E' })
  const loose = await create(probe, { parentId: bar, title: 'A repo', url: 'https://github.com/someone/repo' })

  const report = await rpc({ path: 'ext.bookmarksReport', args: [{}] })
  expect(report.ok, report.error).toBe(true)
  const set = report.result.duplicates.find((d: { keep: { id: string } }) => d.keep.id === keep)
  expect(set.extras.map((b: { id: string }) => b.id)).toEqual([copy])
  expect(set.keep.path).toBe('Bookmarks bar')
  expect(report.result.emptyFolders.map((f: { id: string }) => f.id)).toContain(empty)
  expect(report.result.sortSuggestions).toEqual([expect.objectContaining({ id: loose, folder: 'Code' })])
  expect(report.result.deadLinks).toBeUndefined()

  // Removing needs a yes, like bookmarks.remove; the command line says so with exit 5
  expect(await rpc({ path: 'ext.bookmarksRemove', args: [[copy]] })).toMatchObject({ ok: false, code: 'needs-confirm' })
  expect((await cli(state, ['bookmarks', 'remove', copy])).code).toBe(5)
  expect(await exists(probe, copy)).toBe(true)
  const removed = await rpc({ path: 'ext.bookmarksRemove', args: [[copy]], confirm: true })
  expect(removed.ok, removed.error).toBe(true)
  expect(removed.result).toMatchObject({ removed: 1, keys: [expect.any(String)] })
  expect(await exists(probe, copy)).toBe(false)

  // It is on the removed list (the organizer page's), and comes back where it was
  const list = await rpc({ path: 'ext.bookmarksRemoved' })
  expect(list.result[0]).toMatchObject({ key: removed.result.keys[0], url: 'https://example.com/a?utm_source=news', path: 'Bookmarks bar' })
  expect(await probe.evaluate(async () => ((await chrome.storage.local.get('bookmarks:removed'))['bookmarks:removed'] as unknown[]).length)).toBe(1)
  const restored = await rpc({ path: 'ext.bookmarksRestore', args: [removed.result.keys] })
  expect(restored).toMatchObject({ ok: true, result: { restored: 1 } })
  expect(await findUrl(probe, 'https://example.com/a?utm_source=news')).toEqual([expect.objectContaining({ parentId: bar })])
  expect((await rpc({ path: 'ext.bookmarksRemoved' })).result).toEqual([])

  // Empty folders need a yes too; a folder that is not empty is never removed
  expect(await rpc({ path: 'ext.bookmarksRemoveEmptyFolders', args: [[empty]] })).toMatchObject({ ok: false, code: 'needs-confirm' })
  expect(await rpc({ path: 'ext.bookmarksRemoveEmptyFolders', args: [[empty, bar]], confirm: true })).toMatchObject({ ok: true, result: { removed: 1 } })
  expect(await exists(probe, empty)).toBe(false)
  expect(await exists(probe, bar)).toBe(true)

  // Sorting only moves, so it needs no yes: the dry run first, then --apply
  const dry = await cli(state, ['bookmarks', 'sort', '--json'])
  expect(dry.code, dry.stderr).toBe(0)
  expect(JSON.parse(dry.stdout)).toMatchObject({ applied: false, moves: [expect.objectContaining({ id: loose })] })
  const applied = await cli(state, ['bookmarks', 'sort', '--apply', '--json'])
  expect(applied.code, applied.stderr).toBe(0)
  expect(JSON.parse(applied.stdout)).toMatchObject({ moved: 1, applied: true })
  const [moved] = await findUrl(probe, 'https://github.com/someone/repo')
  expect(await probe.evaluate(async id => (await chrome.bookmarks.get(id))[0].title, moved.parentId!)).toBe('Code')
})
