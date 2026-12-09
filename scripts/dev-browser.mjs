/**
 * Opens a separate Chromium (own profile in .dev-profile, never your daily one) with
 * dist/chromium loaded. Your own Chrome is not touched.
 *
 *   node scripts/dev-browser.mjs        (needs: npx playwright install chromium)
 *
 * Keep it open and run `make watch`; the extension reloads itself when the build changes.
 */
import { chromium } from '@playwright/test'
import { chmodSync, mkdirSync, watch, writeFileSync } from 'node:fs'
import { hostManifest } from '../bridge/install.mjs'
import { HOST_NAME } from './extension-key.mjs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const extension = resolve(root, 'dist/chromium')
// The bridge works here too: register the helper in this profile, with a state folder of its own so that it
// never competes with the browser you live in. Talk to it with: GAMBIARRA_STATE=.dev-profile/state gambiarra status
const profile = resolve(root, '.dev-profile')
const state = resolve(profile, 'state')
mkdirSync(resolve(profile, 'NativeMessagingHosts'), { recursive: true })
const launcher = resolve(profile, 'host.sh')
writeFileSync(launcher, `#!/bin/sh\nexec "${process.execPath}" "${resolve(root, 'bridge/host.mjs')}"\n`)
chmodSync(launcher, 0o755)
writeFileSync(resolve(profile, 'NativeMessagingHosts', `${HOST_NAME}.json`), JSON.stringify(hostManifest(launcher)))

const context = await chromium.launchPersistentContext(profile, {
  env: { ...process.env, GAMBIARRA_STATE: state },
  channel: 'chromium',
  executablePath: process.env.CHROMIUM_PATH || undefined,
  headless: false,
  viewport: null,
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
})
const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
const id = new URL(worker.url()).host
console.log(`Dev browser open. Extension id ${id}\nSettings: chrome-extension://${id}/options.html\nBridge in this browser: GAMBIARRA_STATE=${state} gambiarra status`)
const page = context.pages()[0] ?? (await context.newPage())
await page.goto(`chrome-extension://${id}/options.html`)

// Reload the extension when a rebuild finishes (background.js is written last-but-one, manifest.json last)
let timer
watch(extension, { recursive: true }, (_, file) => {
  if (file !== 'manifest.json') return
  clearTimeout(timer)
  timer = setTimeout(async () => {
    console.log('rebuilt: reloading the extension')
    const w = context.serviceWorkers()[0]
    await w?.evaluate(() => chrome.runtime.reload()).catch(() => {})
    await new Promise(r => setTimeout(r, 1000))
    for (const p of context.pages()) if (p.url().startsWith('chrome-extension://')) await p.reload().catch(() => {})
  }, 500)
})
context.on('close', () => process.exit(0))
