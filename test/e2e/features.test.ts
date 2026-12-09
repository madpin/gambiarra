import { expect } from '@playwright/test'
import { groupingOn, allOff, setGroups, setSettings, sleep, snapshot, test } from './fixtures'

test('auto-close closes matching pages after the delay, and only those', async ({ context, probe, worker, port }) => {
  const settings = allOff()
  settings.autoClose = {
    enabled: true,
    rules: [{ id: 'r', name: 'test', enabled: true, hosts: ['127.0.0.1'], pathRegex: '^/closeme', delaySeconds: 1 }],
  }
  await setSettings(probe, settings)
  await sleep(500)

  const keep = await context.newPage()
  await keep.goto(`http://127.0.0.1:${port}/keep`)
  const doomed = await context.newPage()
  await doomed.goto(`http://127.0.0.1:${port}/closeme`)

  await expect.poll(async () => (await snapshot(worker)).some(t => t.url.endsWith('/closeme')), { timeout: 15_000 }).toBe(false)
  expect((await snapshot(worker)).some(t => t.url.endsWith('/keep'))).toBe(true)
})

test('tab count adds the count, and removes it when switched off', async ({ context, probe, worker, port }) => {
  const settings = groupingOn()
  settings.tabCount.enabled = true
  await setSettings(probe, settings)
  await setGroups(probe, [{ id: 'a', title: 'Local', color: 'blue', matchers: [`127.0.0.1:${port}/*`] }])
  for (const path of ['one', 'two']) {
    const page = await context.newPage()
    await page.goto(`http://127.0.0.1:${port}/${path}`)
  }
  await expect.poll(async () => (await snapshot(worker)).find(t => t.url.endsWith('/one'))?.group).toBe('Local (2)')

  settings.tabCount.enabled = false
  await setSettings(probe, settings)
  await expect.poll(async () => (await snapshot(worker)).find(t => t.url.endsWith('/one'))?.group).toBe('Local')
})

test('collapse folds other groups when a new tab opens', async ({ context, probe, worker, port }) => {
  const settings = groupingOn()
  settings.collapse = { ...settings.collapse, enabled: true, afterDelay: false, onNewTab: true }
  await setSettings(probe, settings)
  await setGroups(probe, [{ id: 'a', title: 'Local', color: 'blue', matchers: [`127.0.0.1:${port}/g*`] }])
  const grouped = await context.newPage()
  await grouped.goto(`http://127.0.0.1:${port}/g1`)
  await expect.poll(async () => (await snapshot(worker)).some(t => t.group === 'Local')).toBe(true)

  const plain = await context.newPage()
  await plain.goto(`http://127.0.0.1:${port}/plain`)
  await expect
    .poll(() => worker.evaluate(async () => (await chrome.tabGroups.query({}))[0]?.collapsed))
    .toBe(true)
})

test('auto-close never closes pages that are already open when a rule is added or edited', async ({ context, probe, worker, port }) => {
  await setSettings(probe, allOff())
  await sleep(500)
  const keep = await context.newPage()
  await keep.goto(`http://127.0.0.1:${port}/keep`)

  // Switching the feature on with a rule that matches everything on the host
  const settings = allOff()
  const rule = { id: 'r', name: 'all', enabled: true, hosts: ['127.0.0.1'], pathRegex: '', delaySeconds: 1 }
  settings.autoClose = { enabled: true, rules: [rule] }
  await setSettings(probe, settings)
  await sleep(4000)
  expect((await snapshot(worker)).some(t => t.url.endsWith('/keep'))).toBe(true)

  // Editing the rule while it is on, as typing in the settings page does
  for (const pathRegex of ['^', '^/', '^/k']) {
    settings.autoClose = { enabled: true, rules: [{ ...rule, pathRegex }] }
    await setSettings(probe, settings)
    await sleep(300)
  }
  await sleep(4000)
  expect((await snapshot(worker)).some(t => t.url.endsWith('/keep'))).toBe(true)
})
