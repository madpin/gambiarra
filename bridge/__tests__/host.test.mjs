import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EXTENSION_ID, extensionId } from '../../scripts/extension-key.mjs'
import { ask } from '../client.mjs'
import { browsers, hostManifest, hostStatus, installHost, removeLegacy, uninstallHost } from '../install.mjs'
import { paths } from '../paths.mjs'
import { Reader, frame } from '../protocol.mjs'

let dir, env, hosts
// /tmp, not os.tmpdir(): macOS limits a socket path to 104 bytes
beforeEach(() => {
  dir = mkdtempSync('/tmp/gb-')
  env = { ...process.env, GAMBIARRA_STATE: join(dir, 's'), GAMBIARRA_HOME: join(dir, 'c') }
  hosts = []
})
afterEach(() => hosts.forEach(h => h.kill()))

/** Starts the host the way a browser does, and plays the browser: `browser.next()` is what the host sent */
async function startHost() {
  const child = spawn(process.execPath, [join(process.cwd(), 'bridge/host.mjs')], { env, stdio: ['pipe', 'pipe', 'pipe'] })
  hosts.push(child)
  const inbox = []
  const waiting = []
  let stdout = Buffer.alloc(0)
  const reader = new Reader(m => (waiting.length ? waiting.shift()(m) : inbox.push(m)))
  child.stdout.on('data', c => ((stdout = Buffer.concat([stdout, c])), reader.push(c)))
  const browser = {
    child,
    next: () => new Promise(resolve => (inbox.length ? resolve(inbox.shift()) : waiting.push(resolve))),
    send: m => child.stdin.write(frame(m)),
    rawStdout: () => stdout,
  }
  expect(await browser.next()).toMatchObject({ type: 'ready' })
  return browser
}
const p = () => paths(env)
const rpc = (body, ms) => ask(p().socket, { op: 'rpc', client: 'test', ...body }, ms)
const logged = () => readFileSync(p().logFile, 'utf8').trim().split('\n').map(l => JSON.parse(l))

describe('the host', () => {
  it('relays a command to the browser and the answer back, and logs it', async () => {
    const browser = await startHost()
    const call = rpc({ path: 'tabs.query', args: [{ active: true }], client: 'claude' })
    const command = await browser.next()
    expect(command).toMatchObject({ path: 'tabs.query', args: [{ active: true }], client: 'claude', confirm: false })
    browser.send({ id: command.id, ok: true, result: [{ id: 1 }], target: 'https://a.test/x' })
    expect(await call).toMatchObject({ ok: true, result: [{ id: 1 }] })
    expect(logged().at(-1)).toMatchObject({ client: 'claude', path: 'tabs.query', args: '[{"active":true}]', outcome: 'ok', target: 'https://a.test/x' })
  })

  it('passes --ask and its timeout on, so a question in the browser ends before the call; logs a yes given there', async () => {
    const browser = await startHost()
    const call = rpc({ path: 'tabs.remove', args: [5], ask: true, timeout: 500 })
    const command = await browser.next()
    expect(command).toMatchObject({ path: 'tabs.remove', ask: true, confirm: false, timeout: 120 })
    browser.send({ id: command.id, ok: true, result: null, confirmed: 'browser' })
    await call
    expect(logged().at(-1)).toMatchObject({ path: 'tabs.remove', ask: true, confirm: 'browser', outcome: 'ok' })

    const no = rpc({ path: 'tabs.remove', args: [6], ask: true })
    const second = await browser.next()
    expect(second.timeout).toBe(30)
    browser.send({ id: second.id, ok: false, code: 'declined', error: 'The user said no' })
    expect(await no).toMatchObject({ ok: false, code: 'declined' })
    expect(logged().at(-1)).toMatchObject({ outcome: 'refused', confirm: false })
  })

  it('answers status, and the socket belongs to you alone', async () => {
    await startHost()
    expect(await ask(p().socket, { op: 'status' })).toMatchObject({ ok: true, connected: true })
    expect(statSync(p().socket).mode & 0o777).toBe(0o600)
    expect(statSync(p().state).mode & 0o777).toBe(0o700)
  })

  it('logs refusals as refused, and never writes results to the log', async () => {
    const browser = await startHost()
    const call = rpc({ path: 'cookies.getAll' })
    const command = await browser.next()
    browser.send({ id: command.id, ok: false, code: 'capability-off', error: 'The "Cookies" capability is off' })
    expect((await call).code).toBe('capability-off')
    expect(logged().at(-1)).toMatchObject({ outcome: 'refused' })

    const second = rpc({ path: 'cookies.getAll' })
    browser.send({ id: (await browser.next()).id, ok: true, result: 'SECRET-COOKIE-VALUE' })
    await second
    expect(readFileSync(p().logFile, 'utf8')).not.toContain('SECRET-COOKIE-VALUE')
  })

  it('times out when the browser does not answer, and shortens huge arguments in the log', async () => {
    await startHost()
    const reply = await rpc({ path: 'ext.eval', args: [1, 'x'.repeat(5000)], timeout: 1 })
    expect(reply).toMatchObject({ ok: false, code: 'timeout' })
    const last = logged().at(-1)
    expect(last).toMatchObject({ outcome: 'timeout', client: 'test' })
    expect(last.args.length).toBeLessThan(400)
  })

  it('keeps stdout for the protocol: only framed messages are ever written', async () => {
    const browser = await startHost()
    await rpc({ path: 'ext.ping', timeout: 1 })
    const frames = []
    new Reader(m => frames.push(m)).push(browser.rawStdout())
    expect(frames.map(f => f.type ?? f.path)).toEqual(['ready', 'ext.ping'])
  })

  it('refuses a request that is too large for the browser instead of breaking the protocol', async () => {
    const browser = await startHost()
    const reply = await rpc({ path: 'ext.eval', args: ['y'.repeat(1_100_000)] })
    expect(reply.ok).toBe(false)
    expect(reply.error).toMatch(/too large|invalid/)
    // the host is still fine
    const call = rpc({ path: 'ext.ping' })
    browser.send({ id: (await browser.next()).id, ok: true, result: 'pong' })
    expect((await call).result).toBe('pong')
  })

  it('exits and removes its socket when the browser goes away', async () => {
    const browser = await startHost()
    expect(existsSync(p().socket)).toBe(true)
    const exited = new Promise(r => browser.child.on('exit', r))
    browser.child.stdin.end()
    await exited
    expect(existsSync(p().socket)).toBe(false)
  })

  it('takes over from a stale socket; the last host started owns it, and the first leaving does not remove it', async () => {
    mkdirSync(p().state, { recursive: true })
    writeFileSync(p().socket, '') // left behind by a crash
    const first = await startHost()
    const second = await startHost()
    const call = rpc({ path: 'ext.ping' })
    const command = await second.next() // the newest host gets the call
    expect(command.path).toBe('ext.ping')
    second.send({ id: command.id, ok: true, result: 'pong' })
    expect((await call).result).toBe('pong')

    const gone = new Promise(r => first.child.on('exit', r))
    first.child.stdin.end()
    await gone
    expect(existsSync(p().socket)).toBe(true)
  })
})

describe('installing the host', () => {
  it('writes one manifest per browser found, naming only our extension, and a launcher with an absolute node', () => {
    const home = mkdtempSync(join(tmpdir(), 'gb-home-'))
    mkdirSync(browsers('darwin', home)[0][1], { recursive: true })
    const done = installHost({ env, home, platform: 'darwin' })
    expect(done.map(d => d.name)).toEqual(['Chrome'])
    const manifest = JSON.parse(readFileSync(done[0].file, 'utf8'))
    expect(manifest).toMatchObject({ name: 'dev.madpin.gambiarra', type: 'stdio', allowed_origins: [`chrome-extension://${EXTENSION_ID}/`] })
    expect(readFileSync(manifest.path, 'utf8')).toContain(`exec "${process.execPath}"`)
    expect(statSync(manifest.path).mode & 0o111).not.toBe(0)
    expect(hostStatus({ env, home, platform: 'darwin' })).toEqual([{ name: 'Chrome', file: done[0].file, problems: [] }])
    expect(uninstallHost({ env, home, platform: 'darwin' })).toEqual(['Chrome'])
    expect(hostStatus({ env, home, platform: 'darwin' })).toEqual([])
  })

  it('notices a launcher whose node has gone away', () => {
    const home = mkdtempSync(join(tmpdir(), 'gb-home-'))
    mkdirSync(browsers('linux', home)[0][1], { recursive: true })
    installHost({ env, home, platform: 'linux', nodePath: '/nonexistent/node' })
    expect(hostStatus({ env, home, platform: 'linux' })[0].problems[0]).toContain('node is gone')
  })

  it('cleans up the first design (a token and a server)', () => {
    mkdirSync(p().config, { recursive: true })
    writeFileSync(p().legacy[0], '{"token":"x"}')
    expect(removeLegacy({ env }).join()).toContain('bridge.json')
    expect(existsSync(p().legacy[0])).toBe(false)
  })

  it('derives the extension id from the key', () => {
    expect(EXTENSION_ID).toBe('hidfieiholahemlineflmdfgbhgifcoc')
    expect(extensionId('AAAA')).toMatch(/^[a-p]{32}$/)
    expect(hostManifest('/x', ['abc']).allowed_origins).toHaveLength(2)
  })
})
