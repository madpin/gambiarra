// End-to-end fixtures: the built Chromium extension in a real browser
import { test as base, chromium, type BrowserContext, type Page, type Worker } from '@playwright/test'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import zlib from 'node:zlib'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { ask } from '../../bridge/client.mjs'
import { hostManifest } from '../../bridge/install.mjs'
import { paths } from '../../bridge/paths.mjs'
import { defaultSettings, type FeatureSettings } from '../../src/core/settings'
import { HOST_NAME } from '../../scripts/extension-key.mjs'

const extensionPath = resolve(import.meta.dirname, '../../dist/chromium')
/** A solid-colour PNG of any size, so pages can be given images with real dimensions */
export function png(width: number, height: number) {
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(data.length)
    head.write(type, 4, 'ascii')
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])))
    return Buffer.concat([head, data, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr.set([8, 2, 0, 0, 0], 8) // 8-bit RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x88)])
  const raw = Buffer.concat(Array.from({ length: height }, () => row))
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

type Reply = { ok: boolean; result?: any; error?: string; code?: string; target?: string }
type Fixtures = { state: string; profileDir: string; rpc: (body: object) => Promise<Reply>; context: BrowserContext; worker: Worker; extensionId: string; port: number; probe: Page; workerStarts: () => number; stopWorker: () => Promise<void> }

export const test = base.extend<Fixtures>({
  // oxlint-disable-next-line no-empty-pattern
  port: async ({}, use) => {
    const server = http
      .createServer((request, response) => {
        // /img/600x400.png: a picture of that size. /pages/x.html: a fixture page from test/e2e/pages.
        const image = /^\/img\/(\d+)x(\d+)\.png/.exec(request.url ?? '')
        if (image) {
          response.setHeader('content-type', 'image/png')
          return response.end(png(Number(image[1]), Number(image[2])))
        }
        const fixture = /^\/pages\/([\w-]+\.html)/.exec(request.url ?? '')
        if (fixture) {
          response.setHeader('content-type', 'text/html')
          return response.end(readFileSync(resolve(import.meta.dirname, 'pages', fixture[1])))
        }
        // /api/x.json: a small JSON answer, for pages that load their data from their own API
        if (/^\/api\/[\w-]+\.json/.test(request.url ?? '')) {
          response.setHeader('content-type', 'application/json; charset=utf-8')
          return response.end(JSON.stringify({ items: [{ id: 1, name: 'First item' }, { id: 2, name: 'Second item' }], total: 2, page: new URL(request.url!, 'http://x').searchParams.get('page') }))
        }
        // /release/v9.9.9.json: GitHub's "latest release" answer, for the update check
        const release = /^\/release\/(v[\d.]+)\.json/.exec(request.url ?? '')
        if (release) {
          const tag = release[1]
          response.setHeader('content-type', 'application/json; charset=utf-8')
          return response.end(JSON.stringify({ tag_name: tag, draft: false, prerelease: false, html_url: `https://github.com/madpin/gambiarra/releases/tag/${tag}`, assets: [{ name: 'gambiarra-chromium.zip', browser_download_url: `https://github.com/madpin/gambiarra/releases/download/${tag}/gambiarra-chromium.zip` }] }))
        }
        // /redirect-away: sends the browser to another origin (localhost instead of 127.0.0.1)
        if (request.url === '/redirect-away') {
          response.statusCode = 302
          response.setHeader('location', `http://localhost:${(request.socket.localPort ?? 0)}/api/away.json`)
          return response.end()
        }
        response.setHeader('content-type', 'text/html')
        response.end(`<title>Page ${request.url}</title>`)
      })
      .listen(0, '127.0.0.1')
    await new Promise(done => server.once('listening', done))
    await use((server.address() as AddressInfo).port)
    server.close()
  },
  // Where the bridge's helper keeps its socket and log in this test. /tmp: macOS limits a socket path to 104 bytes.
  // oxlint-disable-next-line no-empty-pattern
  state: async ({}, use) => use(mkdtempSync('/tmp/gb-e2e-')),
  // oxlint-disable-next-line no-empty-pattern
  profileDir: async ({}, use) => use(mkdtempSync(join(tmpdir(), 'gambiarra-'))),
  // What an assistant does: ask the helper over its socket, like the `gambiarra` command does
  rpc: async ({ state }, use) => {
    const socket = paths({ GAMBIARRA_STATE: state } as never).socket
    await use(async body => {
      try {
        return await ask(socket, { op: 'rpc', client: 'e2e', ...body })
      } catch {
        return { ok: false, code: 'not-connected', error: 'not connected' }
      }
    })
  },
  context: async ({ state, profileDir: profile }, use) => {
    // The browser starts the helper through native messaging: register it in this test profile, as the user's `make install-host` does for theirs
    const launcher = join(profile, 'host.sh')
    writeFileSync(launcher, `#!/bin/sh\nexec "${process.execPath}" "${resolve(import.meta.dirname, '../../bridge/host.mjs')}"\n`)
    chmodSync(launcher, 0o755)
    mkdirSync(join(profile, 'NativeMessagingHosts'))
    writeFileSync(join(profile, 'NativeMessagingHosts', `${HOST_NAME}.json`), JSON.stringify(hostManifest(launcher)))
    const context = await chromium.launchPersistentContext(profile, {
      env: { ...process.env, GAMBIARRA_STATE: state } as Record<string, string>,
      channel: 'chromium',
      executablePath: process.env.CHROMIUM_PATH || undefined,
      headless: !process.env.HEADED,
      args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
    })
    await use(context)
    await context.close()
  },
  worker: async ({ context }, use) => {
    const [worker] = context.serviceWorkers()
    await use(worker ?? (await context.waitForEvent('serviceworker')))
  },
  extensionId: async ({ worker }, use) => use(new URL(worker.url()).host),
  // A page of the extension itself: used to read and write storage without touching the worker
  probe: async ({ context, extensionId }, use) => {
    const page = await context.newPage()
    await page.goto(`chrome-extension://${extensionId}/options.html`)
    // The settings render once their data is read: wait, so a test that changes the address does not do it too early
    await page.getByRole('link', { name: 'Gambiarra home' }).waitFor()
    await use(page)
  },
  // Counts how often the worker was started, as seen by the browser
  workerStarts: async ({ probe }, use) => {
    const cdp = await probe.context().newCDPSession(probe)
    let starts = 0
    let last = 'running'
    cdp.on('ServiceWorker.workerVersionUpdated', e => {
      for (const v of e.versions) {
        if (v.runningStatus === 'starting' && last !== 'starting') starts++
        last = v.runningStatus
      }
    })
    await cdp.send('ServiceWorker.enable')
    await sleep(500)
    ;(globalThis as any).__cdp = cdp
    await use(() => starts)
  },
  stopWorker: async ({ workerStarts: _ }, use) => {
    await use(async () => {
      await (globalThis as any).__cdp.send('ServiceWorker.stopAllWorkers')
      await sleep(1500)
    })
  },
})

export const allOff = (): FeatureSettings => {
  const s = defaultSettings()
  for (const key of Object.keys(s) as (keyof FeatureSettings)[]) s[key].enabled = false
  return s
}

/** Grouping on, as most grouping tests need (nothing is on by default) */
export const groupingOn = (): FeatureSettings => ({ ...defaultSettings(), autoGroup: { enabled: true }, groupsFirst: { enabled: true } })

export const setSettings = (page: Page, settings: FeatureSettings) => page.evaluate(s => chrome.storage.sync.set({ settings: s }), settings as never)

export const setGroups = (page: Page, groups: { id: string; title: string; color: string; matchers: string[] }[]) =>
  page.evaluate(gs => {
    const items: Record<string, unknown> = { groupOrder: gs.map(g => g.id) }
    for (const g of gs) items['g:' + g.id] = { ...g, options: {} }
    return chrome.storage.sync.set(items)
  }, groups)

export const snapshot = (worker: Worker) =>
  worker.evaluate(async () => {
    const [tabs, groups] = await Promise.all([chrome.tabs.query({}), chrome.tabGroups.query({})])
    return tabs.map(t => ({ url: t.url ?? '', group: groups.find(g => g.id === t.groupId)?.title ?? null }))
  })
