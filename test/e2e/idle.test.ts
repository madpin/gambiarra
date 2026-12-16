/**
 * The headline promise: a feature that is off cannot wake the background worker.
 * See docs/DESIGN.md.
 */
import { expect } from '@playwright/test'
import { groupingOn, allOff, setSettings, sleep, test } from './fixtures'

test('with every feature off, tab and window activity never starts the worker', async ({ context, probe, stopWorker, workerStarts }) => {
  await setSettings(probe, allOff())
  await sleep(500)
  // Let one full run end with the settings applied: that is what the browser remembers
  await stopWorker()
  await stopWorker()
  const before = workerStarts()

  const page = await context.newPage()
  await page.goto('about:blank')
  await page.goto('http://127.0.0.1:1/').catch(() => {})
  const second = await context.newPage()
  await second.close()
  await page.close()
  await sleep(2000)

  expect(workerStarts()).toBe(before)
})

test('a feature that is on does wake the worker, and handles the event that did', async ({ context, probe, stopWorker, workerStarts, worker, port }) => {
  const settings = allOff()
  settings.autoGroup.enabled = true
  await setSettings(probe, settings)
  await probe.evaluate(() =>
    chrome.storage.sync.set({ groupOrder: ['a'], 'g:a': { id: 'a', title: 'Local', color: 'red', matchers: ['127.0.0.1'], options: {} } }),
  )
  await sleep(800)
  await stopWorker()
  await stopWorker()
  const before = workerStarts()

  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/woken`)
  await expect.poll(() => workerStarts()).toBeGreaterThan(before)
  const [freshWorker] = context.serviceWorkers().slice(-1)
  await expect
    .poll(async () => (await freshWorker.evaluate(async () => (await chrome.tabGroups.query({})).map(g => g.title))).includes('Local'))
    .toBe(true)
  void worker
})

test('switching a feature off at runtime removes its ability to wake the worker', async ({ context, probe, stopWorker, workerStarts, port }) => {
  const on = groupingOn()
  await setSettings(probe, on)
  await sleep(800)
  await setSettings(probe, allOff())
  await sleep(800)
  await stopWorker()
  await stopWorker()
  const before = workerStarts()

  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/x`)
  await sleep(2000)
  expect(workerStarts()).toBe(before)
})

test('tab rules wake the worker only for the sites they name', async ({ context, probe, stopWorker, workerStarts, port }) => {
  const settings = allOff()
  settings.tabRules = { enabled: true, rules: [{ id: 'r', name: 'mail', enabled: true, hosts: ['mail.example.invalid'], pathRegex: '', pin: true, mute: false, ownWindow: false }] }
  await setSettings(probe, settings)
  await sleep(800)
  await stopWorker()
  await stopWorker()
  const before = workerStarts()

  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/not-a-rule-site`)
  await sleep(2000)
  expect(workerStarts()).toBe(before)
})

test('duplicate tabs: without "switch to the open tab", navigations never wake the worker; with it, only the sites it watches', async ({ context, probe, stopWorker, workerStarts, port }) => {
  const settings = allOff()
  settings.duplicates = { ...settings.duplicates, enabled: true }
  await setSettings(probe, settings)
  await sleep(800)
  await stopWorker()
  await stopWorker()
  let before = workerStarts()
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/no-prevent`)
  await sleep(2000)
  expect(workerStarts()).toBe(before)

  settings.duplicates = { ...settings.duplicates, prevent: true, sites: ['google'] }
  await setSettings(probe, settings)
  await sleep(800)
  await stopWorker()
  await stopWorker()
  before = workerStarts()
  await page.goto(`http://127.0.0.1:${port}/not-watched`)
  await sleep(2000)
  expect(workerStarts()).toBe(before)
})

test('duplicate tabs: the navigation that wakes the worker is the one it switches away from', async ({ context, probe, stopWorker, workerStarts, port }) => {
  const settings = allOff()
  settings.duplicates = { ...settings.duplicates, enabled: true, prevent: true, sites: [], rules: [{ id: 'r', enabled: true, host: '127.0.0.1', pattern: '/doc/(\\w+)' }] }
  await setSettings(probe, settings)
  await sleep(800)
  const open = await context.newPage()
  await open.goto(`http://127.0.0.1:${port}/doc/a/edit`)
  await sleep(500)
  await stopWorker()
  await stopWorker()
  const before = workerStarts()

  const copy = await context.newPage()
  await copy.goto(`http://127.0.0.1:${port}/doc/a/view`)
  await expect.poll(() => workerStarts()).toBeGreaterThan(before)
  await expect.poll(() => copy.isClosed() || !copy.url().includes('/doc/')).toBe(true)
})
