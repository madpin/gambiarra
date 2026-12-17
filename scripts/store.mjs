/** Builds and validates the Chrome Web Store upload and listing images. */
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { expect } from '@playwright/test'
import { icon } from './icons.mjs'
import { buildLeanChromium, version, writeReleaseZip } from './release-zip.mjs'
import { seedScreenshots } from './screenshot-fixtures.mjs'
import { checkPng } from './store-png.mjs'

const root = resolve(import.meta.dirname, '..')
const dist = join(root, 'dist')
const store = join(root, 'store')
const zip = join(dist, 'gambiarra-chromium-store.zip')
const iconName = 'icon-128.png'
const viewport = { width: 1280, height: 800 }
const artwork = size => `data:image/png;base64,${icon(size).toString('base64')}`

function checkZip(zip) {
  const readZip = args => execFileSync('unzip', args, { encoding: 'utf8' })
  const manifest = JSON.parse(readZip(['-p', zip, 'manifest.json']))
  if ('key' in manifest || manifest.version !== version) {
    throw new Error(`Expected a keyless store manifest at version ${version}`)
  }
  const listing = readFileSync(join(store, 'listing.md'), 'utf8')
  const summary = /^## Summary \/ short description\r?\n\r?\n([^\r\n]+)/m.exec(listing)?.[1]
  if (!summary || summary.length > 132 || manifest.description !== summary) {
    throw new Error('The store manifest description must match the listing summary and be at most 132 characters')
  }
  const unwanted = readZip(['-Z1', zip]).split('\n').filter(name =>
    /(?:\.map$|(?:^|\/)(?:__tests__|tests?|fixtures)(?:[/.]|$)|\.(?:test|spec)\.)/i.test(name))
  if (unwanted.length) throw new Error(`Unexpected store archive files: ${unwanted.join(', ')}`)
}

async function save(page, name, size, transparent = false) {
  const png = await page.screenshot({ omitBackground: transparent, animations: 'disabled' })
  try {
    checkPng(png, size.width, size.height, { transparent })
  } catch (error) {
    throw new Error(`${name}: ${error.message}`, { cause: error })
  }
  writeFileSync(join(store, name), png)
  console.log(`store/${name} (${size.width}×${size.height}, ${transparent ? 'RGBA' : 'RGB'})`)
}

function brand(content, css) {
  return `<!doctype html><meta charset="utf-8"><style>
    * { box-sizing: border-box }
    html { height: 100%; background: radial-gradient(ellipse at 24% 8%, #3b4088, #191d43 72%) no-repeat fixed }
    body { margin: 0; height: 100%; display: grid; place-items: center;
      color: #fff;
      font: 20px system-ui, sans-serif }
    h1 { margin: 0; letter-spacing: -.035em; line-height: 1.08 }
    p { margin: 12px 0 0; color: #e0e5ff }
    ${css}
    </style>${content}`
}

async function shoot(context, id) {
  const seed = await seedScreenshots(context, id)
  const base = `chrome-extension://${id}`
  await seed.evaluate(async () => {
    const savedAt = Date.UTC(2026, 11, 12, 14)
    const tabs = [
      { url: 'https://wiki.example.com/Onboarding', title: 'Onboarding' },
      { url: 'https://tracker.example.com/browse/ABC-123', title: 'Project checklist' },
    ]
    await chrome.storage.local.set({
      sessions: [
        { id: 's1', name: 'Project planning', savedAt, tabs, source: 'manual', groups: [] },
        { id: 's2', name: 'Unused tabs, 11 Dec', savedAt: savedAt - 86400000, tabs: tabs.slice(0, 1), source: 'stale', groups: [] },
      ],
      popupLayout: {
        sections: [
          { id: 'page', on: false }, { id: 'actions', on: true }, { id: 'link', on: true },
          { id: 'tidy', on: true }, { id: 'sessions', on: false },
        ],
      },
    })
  })
  const shots = [
    ['', 'Gambiarra', 1],
    ['#groups', 'Tab groups', 2],
    ['#tabs/sessions', 'Tabs', 4],
    ['#assistants', 'Assistants', 5],
  ]
  for (const [hash, heading, number] of shots) {
    const page = await context.newPage()
    await page.goto(`${base}/options.html${hash}`)
    await page.getByRole('heading', { name: heading, exact: true }).first().waitFor()
    if (number === 1) await page.addStyleTag({ content: 'html { zoom: .88 } .home-h { margin-top: 54px }' })
    if (number === 2) await expect(page.getByRole('textbox', { name: 'Group name' }).last()).toHaveValue('Dashboards')
    if (number === 4) await page.getByText('Project planning', { exact: true }).waitFor()
    if (number === 5) await page.getByRole('button', { name: 'Set up…' }).click()
    await save(page, `screenshot-${number}.png`, viewport)
    await page.close()
  }

  const tabId = await seed.evaluate(async () => (await chrome.tabs.query({ url: 'https://github.com/*' }))[0].id)
  const popup = await context.newPage()
  await popup.setViewportSize({ width: 480, height: 720 })
  await popup.goto(`${base}/popup.html?tab=${tabId}`)
  await popup.getByRole('button', { name: 'Close the extras', exact: true }).waitFor()
  await popup.addStyleTag({ content: '.popup { width: 480px; max-height: none }' })
  const panel = await popup.locator('.popup').screenshot({ animations: 'disabled' })
  await popup.close()
  const page = await context.newPage()
  await page.setContent(brand(`
    <main><section><img width="72" height="72" src="${artwork(72)}" alt="">
    <h1>Tab tools, one<br>click away</h1>
    <p>Tidy tabs, save a window, or copy a clean link.</p></section>
    <img class="panel" src="data:image/png;base64,${panel.toString('base64')}" alt="Gambiarra toolbar popup"></main>`,
    'main { width: 1120px; display: flex; align-items: center; justify-content: space-around; gap: 48px }' +
    'section h1 { font-size: 64px; margin-top: 24px } .panel { display: block; border-radius: 12px; box-shadow: 0 24px 70px #080a23 }'))
  await save(page, 'screenshot-3.png', viewport)

  const iconPage = await context.newPage()
  await iconPage.setViewportSize({ width: 128, height: 128 })
  await iconPage.setContent(`<!doctype html><style>body{margin:16px}</style><img width="96" height="96" src="${artwork(96)}" alt="">`)
  await save(iconPage, iconName, { width: 128, height: 128 }, true)
  await iconPage.close()

  for (const [name, width, height, mark, title] of [
    ['promo-small-440x280.png', 440, 280, 72, 48],
    ['marquee-1400x560.png', 1400, 560, 144, 106],
  ]) {
    const tile = await context.newPage()
    await tile.setViewportSize({ width, height })
    await tile.setContent(brand(`<main><img width="${mark}" height="${mark}" src="${artwork(mark)}" alt="">
      <h1>Gambiarra</h1><p>Small tools for a tidier browser.</p></main>`,
      `html { width: ${width}px; height: ${height}px } main { text-align: center } img { margin-bottom: ${width === 440 ? 16 : 27}px }
      h1 { font-size: ${title}px } p { font-size: ${width === 440 ? 19 : 32}px }`))
    await tile.locator('img').evaluate(img => img.decode())
    await save(tile, name, { width, height })
    await tile.close()
  }
}

mkdirSync(dist, { recursive: true })
mkdirSync(store, { recursive: true })
const staging = mkdtempSync(join(dist, 'store-'))
try {
  const extension = join(staging, 'chromium')
  const manifest = buildLeanChromium(extension)
  if (!process.argv.includes('--zip-only')) {
    const context = await chromium.launchPersistentContext(join(staging, 'profile'), {
      channel: 'chromium',
      headless: true,
      args: ['--disable-background-networking', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
      viewport,
      deviceScaleFactor: 1,
      colorScheme: 'light',
      locale: 'en-US',
      timezoneId: 'UTC',
    })
    try {
      const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
      await shoot(context, new URL(worker.url()).host)
    } finally {
      await context.close()
    }
  }
  copyFileSync(join(store, iconName), join(extension, manifest.icons[128]))
  const candidate = join(staging, 'upload.zip')
  writeReleaseZip(extension, candidate, manifest)
  checkZip(candidate)
  renameSync(candidate, zip)
  console.log(`dist/gambiarra-chromium-store.zip (verified lean ${version})`)
} finally {
  rmSync(staging, { recursive: true, force: true })
}
