/** The compass in a real page: where a double-click opens it, and where it must not */
import { expect } from '@playwright/test'
import type { Frame, Page } from '@playwright/test'
import { allOff, setSettings, sleep, test } from './fixtures'

/** The compass is a full-page overlay at the top of the stacking order */
const compassOpen = (target: Page | Frame) => target.evaluate(() => [...document.documentElement.children].some(e => (e as HTMLElement).style?.zIndex === '2147483647' && (e as HTMLElement).style.cursor === 'crosshair'))

test('the compass opens beside text, in frames and when the page stops the event; not on a word or in an app that uses double-click', async ({ probe, context, port }) => {
  const off = allOff()
  await setSettings(probe, { ...off, gestures: { ...off.gestures, enabled: true } })
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/pages/gestures.html`)
  // The test build has access to this host only, so the script is injected the way switching on does it for open tabs
  await probe.evaluate(async url => {
    const [tab] = await chrome.tabs.query({ url })
    await chrome.scripting.executeScript({ target: { tabId: tab.id!, allFrames: true }, files: ['gestures.js'] })
  }, `http://127.0.0.1:${port}/pages/gestures.html`)
  await page.bringToFront()

  // Beside the short paragraph: the browser selects the nearest word, but this is not selecting text
  const text = (await page.locator('#text').boundingBox())!
  await page.mouse.dblclick(text.x + 600, text.y + text.height / 2)
  await expect.poll(() => compassOpen(page)).toBe(true)
  expect(await page.evaluate(() => String(getSelection()))).toBe('')
  await page.keyboard.press('Escape')
  await expect.poll(() => compassOpen(page)).toBe(false)

  // On the word itself: that is selecting it. With Option held, it opens anyway.
  await page.mouse.dblclick(text.x + 10, text.y + text.height / 2)
  await sleep(300)
  expect(await compassOpen(page)).toBe(false)
  await page.keyboard.down('Alt')
  await page.mouse.dblclick(text.x + 10, text.y + text.height / 2)
  await page.keyboard.up('Alt')
  await expect.poll(() => compassOpen(page)).toBe(true)
  await page.keyboard.press('Escape')

  // An app that uses double-click itself (preventDefault) keeps it
  const app = (await page.locator('#app').boundingBox())!
  await page.mouse.dblclick(app.x + app.width / 2, app.y + app.height - 10)
  await sleep(300)
  expect(await compassOpen(page)).toBe(false)

  // Inside a frame
  const box = (await page.locator('#frame').boundingBox())!
  await page.mouse.dblclick(box.x + 300, box.y + 150)
  const frame = page.frames().find(f => f !== page.mainFrame())!
  await expect.poll(() => compassOpen(frame)).toBe(true)
  await page.mouse.move(box.x + 300, box.y + 150 + 70) // down: scroll to bottom (in the frame)
  await expect.poll(() => compassOpen(frame)).toBe(false)

  // An action runs: down scrolls the page to the bottom
  await page.mouse.dblclick(text.x + 600, text.y + text.height / 2 + 300)
  await expect.poll(() => compassOpen(page)).toBe(true)
  await page.mouse.move(text.x + 600, text.y + text.height / 2 + 300 + 70)
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(1000)
})

/** The notification pill: its host carries the tone (the pill itself is in a closed shadow root) */
const pill = (target: Page | Frame) => target.evaluate(() => document.querySelector('[data-gambiarra-toast]')?.getAttribute('data-gambiarra-toast') ?? null)

test('every gesture says what it did, in the top page, as the appearance says; switched off, it does not', async ({ probe, context, port }) => {
  const off = allOff()
  const actions = { ...off.gestures.actions, s: 'scrollBottom', e: 'pinTab', w: 'scrollTop' }
  await setSettings(probe, { ...off, gestures: { ...off.gestures, enabled: true, actions } } as never)
  const url = `http://127.0.0.1:${port}/pages/gestures.html`
  const page = await context.newPage()
  await page.goto(url)
  await probe.evaluate(async url => {
    const [tab] = await chrome.tabs.query({ url })
    await chrome.scripting.executeScript({ target: { tabId: tab.id!, allFrames: true }, files: ['gestures.js'] })
  }, url)
  await page.bringToFront()
  const text = (await page.locator('#text').boundingBox())!
  // Far enough from the top that the compass opens where the double-click was (it is kept clear of the edges)
  const flick = async (dx: number, dy: number) => {
    await page.evaluate(() => scrollTo(0, 0))
    const y = text.y + text.height / 2 + 300
    await page.mouse.dblclick(text.x + 600, y)
    await expect.poll(() => compassOpen(page)).toBe(true)
    await page.mouse.move(text.x + 600 + dx, y + dy)
  }

  // Run in the page: drawn there at once
  await flick(0, 70)
  await expect.poll(() => pill(page)).toBe('info')

  // Run by the worker: drawn by it, in the same page
  await page.evaluate(() => document.querySelector('[data-gambiarra-toast]')?.remove())
  await flick(70, 0)
  await expect.poll(() => probe.evaluate(async url => (await chrome.tabs.query({ url }))[0].pinned, url)).toBe(true)
  await expect.poll(() => pill(page)).toBe('ok')

  // From inside a frame: the top page shows it, not the frame
  await page.evaluate(() => document.querySelector('[data-gambiarra-toast]')?.remove())
  const box = (await page.locator('#frame').boundingBox())!
  await page.mouse.dblclick(box.x + 300, box.y + 150)
  const frame = page.frames().find(f => f !== page.mainFrame())!
  await expect.poll(() => compassOpen(frame)).toBe(true)
  // Left, and inside the small frame (the compass is kept clear of its edges: its center is 96 px down)
  await page.mouse.move(box.x + 200, box.y + 96)
  await expect.poll(() => pill(page)).toBe('info')
  expect(await pill(frame)).toBeNull()

  // Switched off on the Appearance page: no pill (the toolbar button marks it instead)
  await page.evaluate(() => document.querySelector('[data-gambiarra-toast]')?.remove())
  await probe.evaluate(() => chrome.storage.local.set({ appearance: { theme: 'system', accent: 'indigo', notifications: { enabled: false } } }))
  await flick(70, 0)
  await expect.poll(() => probe.evaluate(async url => (await chrome.tabs.query({ url }))[0].pinned, url)).toBe(false)
  await sleep(400)
  expect(await pill(page)).toBeNull()
})

test('injected again, the new copy replaces the old one: one compass, not two', async ({ probe, context, port }) => {
  const off = allOff()
  await setSettings(probe, { ...off, gestures: { ...off.gestures, enabled: true } })
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/pages/gestures.html`)
  const inject = () => probe.evaluate(async url => {
    const [tab] = await chrome.tabs.query({ url })
    await chrome.scripting.executeScript({ target: { tabId: tab.id! }, files: ['gestures.js'] })
  }, `http://127.0.0.1:${port}/pages/gestures.html`)
  await inject()
  await inject()
  await page.bringToFront()
  const text = (await page.locator('#text').boundingBox())!
  await page.mouse.dblclick(text.x + 600, text.y + text.height / 2)
  await expect.poll(() => compassOpen(page)).toBe(true)
  await sleep(300)
  expect(await page.evaluate(() => [...document.documentElement.children].filter(e => (e as HTMLElement).style?.cursor === 'crosshair').length)).toBe(1)
})

test('the settings: presets, a slip pointed out, and a pad that says what a gesture would run', async ({ probe }) => {
  const off = allOff()
  await setSettings(probe, { ...off, gestures: { ...off.gestures, enabled: true } })
  await probe.goto(probe.url().replace(/#.*$/, '') + '#helpers')
  await probe.reload()
  const stored = () => probe.evaluate(async () => ((await chrome.storage.sync.get('settings')).settings as any)?.gestures?.actions)

  await expect(probe.getByRole('button', { name: 'Browse', pressed: true })).toBeVisible()
  await probe.getByRole('button', { name: 'Tabs' }).click()
  await expect.poll(async () => (await stored())?.w).toBe('previousTab')
  await expect(probe.getByLabel('Action for Left')).toHaveValue('previousTab')

  // The same action on two directions is allowed, and pointed out
  await probe.getByLabel('Action for Right').selectOption('previousTab')
  await expect(probe.getByText('Also on Left')).toBeVisible()
  await expect(probe.getByText('Your own set')).toBeVisible()
  await probe.getByRole('button', { name: 'Reset to default' }).click()
  await expect.poll(async () => (await stored())?.w).toBe('back')

  // The pad: double-click, move left
  const pad = probe.getByRole('application', { name: /Try the compass/ })
  await pad.scrollIntoViewIfNeeded()
  const box = (await pad.boundingBox())!
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  await probe.mouse.dblclick(cx, cy)
  await probe.mouse.move(cx - 20, cy)
  await probe.mouse.move(cx - 70, cy)
  await expect(pad).toContainText('Left: Back')
})
