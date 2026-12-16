// Screenshots of the extension for the README, with sample groups and tabs.
// Run from the repo root after a build: node scripts/build.mjs chromium && node docs/screenshots/shoot.mjs
// Writes PNGs to a temporary folder, then JPEGs (via macOS `sips`) next to this script.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { seedScreenshots } from '../../scripts/screenshot-fixtures.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const ext = resolve(here, '../../dist/chromium')
const raw = mkdtempSync(join(tmpdir(), 'gb-shots-png-'))
const profile = mkdtempSync(join(tmpdir(), 'gb-shots-profile-'))

const ctx = await chromium.launchPersistentContext(profile, {
  headless: true,
  channel: 'chromium',
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  viewport: { width: 1280, height: 860 },
  deviceScaleFactor: 2,
})
const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'))
const id = new URL(sw.url()).host

const page0 = await seedScreenshots(ctx, id)
await new Promise(r => setTimeout(r, 1500))

const shots = []
const shot = async (hash, name, { width = 1280, height = 860, full = false, before } = {}) => {
  const p = await ctx.newPage()
  await p.setViewportSize({ width, height })
  await p.goto(`chrome-extension://${id}/options.html${hash}`)
  await p.waitForTimeout(900)
  if (before) await before(p)
  await p.screenshot({ path: join(raw, `${name}.png`), fullPage: full })
  await p.close()
  shots.push({ name, width: Math.min(width, 1280) })
  console.log('shot', name)
}
const theme = (t, accent) =>
  page0.evaluate(async ([t, accent]) => {
    const { appearance = {} } = await chrome.storage.local.get('appearance')
    const a = { ...appearance, theme: t, ...(accent ? { accent } : {}) }
    await chrome.storage.local.set({ appearance: a })
    localStorage.setItem('gambiarra:appearance', JSON.stringify(a))
  }, [t, accent])

await theme('light', 'indigo')
await shot('', 'home')
await shot('#welcome', 'welcome')
await shot('#groups', 'groups')
await shot('#groups/behavior', 'behavior')
await shot('#tabs/tidy', 'tidy')
await shot('#tabs/rules', 'helpers')
await shot('#assistants/skill', 'assistants')
// The notification pill, shown by the sample button, over the Appearance page
await shot('#appearance', 'notifications', {
  before: async p => {
    await p.getByRole('heading', { name: 'Notifications' }).scrollIntoViewIfNeeded()
    await p.getByRole('button', { name: 'Show a sample' }).click()
    await p.waitForTimeout(500)
  },
})
await theme('dark', 'teal')
await shot('#groups', 'groups-dark')

// The popup, at its own size, about one of the open tabs
await theme('light', 'indigo')
const tabId = await page0.evaluate(async () => (await chrome.tabs.query({ url: 'https://github.com/*' }))[0]?.id)
const pop = await ctx.newPage()
await pop.setViewportSize({ width: 400, height: 1400 })
await pop.goto(`chrome-extension://${id}/popup.html${tabId ? `?tab=${tabId}` : ''}`)
// The popup scrolls inside 580 px: let it grow for the picture, and cut to what it shows
await pop.addStyleTag({ content: '.popup{max-height:none!important;overflow:visible!important}' })
await pop.waitForTimeout(900)
const tall = await pop.evaluate(() => Math.ceil(document.querySelector('.popup').getBoundingClientRect().bottom))
await pop.screenshot({ path: join(raw, 'popup.png'), clip: { x: 0, y: 0, width: 400, height: Math.min(tall, 1400) } })
shots.push({ name: 'popup', width: 400 })
console.log('shot popup')
await ctx.close()

// Half the pixels of the 2x capture is still sharp on a retina screen, at a fraction of the size
for (const { name, width } of shots) {
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '82', '--resampleWidth', String(Math.round(width * 1.25)), join(raw, `${name}.png`), '--out', join(here, `${name}.jpg`)], { stdio: 'ignore' })
}
rmSync(raw, { recursive: true, force: true })
rmSync(profile, { recursive: true, force: true })
console.log(`wrote ${shots.length} screenshots to ${here}`)
