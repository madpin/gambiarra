// `gambiarra data` and `gambiarra api …`: what the command line asks the browser for, with a fake browser behind the real helper
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Reader, frame } from '../protocol.mjs'

let dir, env, children
beforeEach(() => {
  // /tmp: macOS limits a socket path to 104 bytes
  dir = mkdtempSync('/tmp/gb-cli-')
  env = { ...process.env, GAMBIARRA_STATE: join(dir, 's'), GAMBIARRA_HOME: join(dir, 'c') }
  children = []
})
afterEach(() => children.forEach(c => c.kill()))

async function startHost() {
  const child = spawn(process.execPath, [join(process.cwd(), 'bridge/host.mjs')], { env, stdio: ['pipe', 'pipe', 'pipe'] })
  children.push(child)
  const inbox = []
  const waiting = []
  const reader = new Reader(m => (waiting.length ? waiting.shift()(m) : inbox.push(m)))
  child.stdout.on('data', c => reader.push(c))
  const browser = {
    next: () => new Promise(resolve => (inbox.length ? resolve(inbox.shift()) : waiting.push(resolve))),
    send: m => child.stdin.write(frame(m)),
    /** Answers the next command with `reply(command)` and returns the command */
    answer: async reply => {
      const command = await browser.next()
      browser.send({ id: command.id, ...reply(command) })
      return command
    },
  }
  expect(await browser.next()).toMatchObject({ type: 'ready' })
  return browser
}

function cli(...args) {
  const child = spawn(process.execPath, [join(process.cwd(), 'bridge/cli.mjs'), ...args, '--client', 'test'], { env })
  children.push(child)
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', c => (stdout += c))
  child.stderr.on('data', c => (stderr += c))
  return new Promise(resolve => child.on('close', code => resolve({ code, stdout, stderr })))
}

describe('gambiarra api', () => {
  it('runs a page API with name=value parameters and prints its data', async () => {
    const browser = await startHost()
    const run = cli('api', 'jira', 'key=ABC-1', 'q=a=b', '--keep')
    const command = await browser.answer(() => ({ ok: true, result: { api: 'jira', url: 'https://j.test/browse/ABC-1', data: { title: 'T' }, missing: ['status'] } }))
    expect(command).toMatchObject({ path: 'ext.pageApi', args: ['jira', { key: 'ABC-1', q: 'a=b' }, { keep: true, waitMs: 30_000 }] })
    // Long enough for the load, the settle and the "wait" selector
    expect(command.timeout).toBeGreaterThanOrEqual(70)
    const r = await run
    expect(r.code).toBe(0)
    expect(JSON.parse(r.stdout)).toEqual({ title: 'T' })
    expect(r.stderr).toContain('Matched nothing: status')
  })

  it('exits 8 when a page API led to a sign-in page', async () => {
    const browser = await startHost()
    const run = cli('api', 'jira', 'key=A')
    await browser.answer(() => ({ ok: true, result: { loginWall: true, tabId: 9, requested: 'https://j.test/browse/A', landed: 'https://sso.j.test/login' } }))
    const r = await run
    expect(r.code).toBe(8)
    expect(r.stderr).toContain('wait-signin 9')
  })

  it('saves a definition from a file, and tries one on a tab or an address', async () => {
    const browser = await startHost()
    const file = join(dir, 'def.json')
    writeFileSync(file, JSON.stringify({ name: 'x', url: 'https://x.test/{id}', fields: { t: 'h1' } }))
    const save = cli('api', 'save', file)
    expect(await browser.answer(() => ({ ok: true, result: { saved: 'x', replaced: false, params: ['id'] } }))).toMatchObject({ path: 'ext.pageApiSave', args: [{ name: 'x' }] })
    expect((await save).stdout).toContain('gambiarra api x id=…')

    const onTab = cli('api', 'try', '12', '--def', '{"fields":{"t":"h1"}}')
    expect(await browser.answer(() => ({ ok: true, result: { data: { t: 'A' }, missing: [] } }))).toMatchObject({ path: 'ext.pageApiTry', args: [12, { fields: { t: 'h1' } }] })
    expect((await onTab).code).toBe(0)

    const onUrl = cli('api', 'try', '--url', 'https://x.test/1', '--def', '{"fields":{"t":"h1"}}')
    expect(await browser.answer(() => ({ ok: true, result: { data: { t: 'A' }, missing: [] } }))).toMatchObject({ path: 'ext.pageApiTry', args: ['https://x.test/1', { fields: { t: 'h1' } }, { keep: false }] })
    expect((await onUrl).code).toBe(0)
  })

  it('discovers on an address by opening a tab of its own and closing it again', async () => {
    const browser = await startHost()
    const run = cli('api', 'discover', '--url', 'https://app.test/', '--seconds', '5', '--json')
    expect(await browser.answer(() => ({ ok: true, result: { id: 44 } }))).toMatchObject({ path: 'tabs.create', args: [{ url: 'https://app.test/', active: false }] })
    const discover = await browser.answer(() => ({ ok: true, result: { tabId: 44, seconds: 5, calls: [] } }))
    expect(discover).toMatchObject({ path: 'ext.apiDiscover', args: [44, { seconds: 5 }] })
    expect(await browser.answer(() => ({ ok: true, result: null }))).toMatchObject({ path: 'tabs.remove', args: [44] })
    const r = await run
    expect(r.code).toBe(0)
    expect(JSON.parse(r.stdout)).toMatchObject({ tabId: 44 })
  })

  it('closes the tab discover opened when the call is refused, and exits with the refusal', async () => {
    const browser = await startHost()
    const run = cli('api', 'discover', '--url', 'https://app.test/')
    await browser.answer(() => ({ ok: true, result: { id: 44 } }))
    expect(await browser.answer(() => ({ ok: false, code: 'capability-off', error: 'The "Read and drive pages" capability is off.' }))).toMatchObject({ path: 'ext.apiDiscover' })
    expect(await browser.answer(() => ({ ok: true, result: null }))).toMatchObject({ path: 'tabs.remove', args: [44] })
    const r = await run
    expect(r.code).toBe(6)
    expect(r.stderr).toContain('capability-off')
  })

  it('reads structured data, and says what is wrong with the arguments', async () => {
    const browser = await startHost()
    const run = cli('data', '7')
    await browser.answer(() => ({ ok: true, result: { title: 'T', url: 'https://a.test', meta: { og: {}, twitter: {} }, tables: [{ caption: 'C', headers: ['a', 'b'], rows: [{ a: '1', b: '2' }], totalRows: 1 }], jsonLd: [], microdata: [], lists: [], truncated: {} } }))
    const r = await run
    expect(r.stdout).toContain('## Table 1: C (1 rows)')
    expect(r.stdout).toContain('1 | 2')
    expect((await cli('api', 'jira', 'oops')).code).toBe(64)
    expect((await cli('api', 'fetch', '3')).code).toBe(64)
  })
})
