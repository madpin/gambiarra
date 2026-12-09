import { expect } from '@playwright/test'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { allOff, setSettings, test } from './fixtures'

/** This device is "set up" (the wizard ran): which capabilities are on */
const configure = (page: import('@playwright/test').Page, capabilities: string[]) =>
  page.evaluate(c => chrome.storage.local.set({ bridge: c }), { setUp: true, capabilities })

test('bridge: the browser starts the helper, an assistant lists tabs; refused and logged otherwise', async ({ probe, port, rpc, state }) => {
  // Off by default: no helper is running, nobody is listening
  expect((await rpc({ path: 'tabs.query', args: [{}] })).code).toBe('not-connected')

  await configure(probe, ['tabs'])
  await setSettings(probe, { ...allOff(), bridge: { enabled: true } })
  await expect.poll(async () => (await rpc({ path: 'ext.ping' })).ok, { timeout: 15_000 }).toBe(true)

  // The capability it has works
  const page = await probe.context().newPage()
  await page.goto(`http://127.0.0.1:${port}/bridge-target`)
  const tabs = await rpc({ path: 'tabs.query', args: [{}] })
  expect(tabs.ok).toBe(true)
  expect(tabs.result.some((t: { url: string }) => t.url.endsWith('/bridge-target'))).toBe(true)

  // The ones it does not have are refused, and so are the ones it may not touch at all
  expect(await rpc({ path: 'bookmarks.getTree' })).toMatchObject({ ok: false, code: 'capability-off' })
  expect(await rpc({ path: 'storage.local.get', args: [['bridge']] })).toMatchObject({ ok: false, code: 'unknown-api' })
  expect(await rpc({ path: 'ext.eval', args: [1, '1'] })).toMatchObject({ ok: false, code: 'capability-off' })

  // Destructive calls need confirm
  const tab = tabs.result.find((t: { url: string }) => t.url.endsWith('/bridge-target'))
  expect(await rpc({ path: 'tabs.remove', args: [tab.id] })).toMatchObject({ ok: false, code: 'needs-confirm' })
  expect((await rpc({ path: 'tabs.remove', args: [tab.id], confirm: true })).ok).toBe(true)

  // Changing a capability takes effect at once, without reconnecting
  await configure(probe, ['tabs', 'bookmarks'])
  await expect.poll(async () => (await rpc({ path: 'bookmarks.getTree' })).code).not.toBe('capability-off')

  // Both ends logged everything, with who asked
  const audit = readFileSync(join(state, 'bridge.log'), 'utf8').trim().split('\n').map(l => JSON.parse(l))
  const seen = audit.map(e => [e.client, e.path, e.outcome])
  expect(seen).toContainEqual(['e2e', 'bookmarks.getTree', 'refused'])
  expect(seen).toContainEqual(['e2e', 'tabs.remove', 'ok'])
  const inBrowser = await probe.evaluate(async () => (await chrome.storage.local.get('bridgeLog')).bridgeLog as { path: string; outcome: string }[])
  expect(inBrowser.map(e => [e.path, e.outcome])).toContainEqual(['bookmarks.getTree', 'refused'])

  // The extension shows it too: the Activity view lists the calls, also the refused ones, and the popup the latest
  await probe.evaluate(() => (location.hash = '#activity'))
  await expect(probe.getByRole('link', { name: /^Activity/ })).toHaveAttribute('aria-current', 'page')
  const row = probe.getByRole('row').filter({ hasText: 'storage.local.get' })
  await expect(row).toContainText('e2e')
  await expect(row).toContainText('refused')
  await expect(probe.getByRole('row').filter({ hasText: 'tabs.remove' }).first()).toContainText('confirmed')
  const popup = await probe.context().newPage()
  await popup.goto(probe.url().replace('options.html#activity', 'popup.html'))
  await expect(popup.getByLabel('Recent assistant actions')).toContainText('bookmarks.getTree')

  // The link state is visible in the settings
  await probe.evaluate(() => (location.hash = '#assistants'))
  await expect(probe.getByText('Connected: assistants can reach this browser').first()).toBeVisible()

  // Turning it off stops the helper: the browser closes it, and nothing is left running
  await setSettings(probe, allOff())
  await expect.poll(async () => (await rpc({ path: 'ext.ping', timeout: 1 })).code, { timeout: 15_000 }).toBe('not-connected')
})

test('bridge wizard: switching it on opens the wizard, which only turns it on at the end', async ({ probe }) => {
  await probe.reload()
  await probe.getByRole('link', { name: 'Gambiarra home' }).waitFor()
  await probe.evaluate(() => (location.hash = '#assistants'))
  // The switch of a bridge that is not set up leads to the wizard, and does not turn anything on
  await probe.getByRole('switch', { name: 'Browser bridge' }).click({ force: true })
  const wizard = probe.getByRole('region', { name: 'Browser bridge set-up' })
  await expect(wizard).toContainText('step 1 of 4')
  await expect(wizard).toContainText('No password and no server')
  expect(((await probe.evaluate(() => chrome.storage.sync.get('settings'))) as any).settings?.bridge?.enabled ?? false).toBe(false)

  await wizard.getByRole('button', { name: 'Next' }).click()
  await expect(wizard).toContainText('make install-host')
  await wizard.getByRole('button', { name: 'Done, next' }).click()

  // This build has no debugger permission: page access is offered as unavailable, not as a checkbox you can tick
  await expect(wizard.getByRole('checkbox', { name: /Read and drive pages/ })).toBeDisabled()
  await expect(wizard.getByRole('checkbox', { name: /Tabs and windows/ })).toBeChecked()
  await wizard.getByRole('button', { name: 'Next' }).click()
  await wizard.getByRole('button', { name: 'Allow and turn on' }).click()
  await expect(wizard).toContainText('Last step')
  // The wizard shows whether the helper really started, in plain words
  await expect(wizard.getByRole('status')).toContainText('Connected')
  const stored: any = await probe.evaluate(async () => ({ sync: (await chrome.storage.sync.get('settings')).settings, local: (await chrome.storage.local.get('bridge')).bridge }))
  expect(stored.sync.bridge.enabled).toBe(true)
  expect(stored.local).toEqual({ setUp: true, capabilities: ['tabs'], recipes: [], confirmInBrowser: false, groupAssistantTabs: true, clients: {}, otherClients: 'all' })
})

test('bridge: without the helper installed, the settings say what to do', async ({ probe, profileDir }) => {
  // What `make install-host` writes is gone: the browser cannot find the helper
  rmSync(join(profileDir, 'NativeMessagingHosts'), { recursive: true, force: true })
  await configure(probe, ['tabs'])
  await setSettings(probe, { ...allOff(), bridge: { enabled: true } })
  await probe.evaluate(() => (location.hash = '#assistants'))
  await expect(probe.getByText('Not connected.').first()).toBeVisible({ timeout: 15_000 })
  await expect(probe.getByText('make install-host').first()).toBeVisible()
})

test('bridge: switched on by sync on a computer where it was never set up, it stays quiet', async ({ probe, rpc }) => {
  // The on/off switch syncs between computers; the helper, the permission and the set-up do not
  await setSettings(probe, { ...allOff(), bridge: { enabled: true } })
  await probe.waitForTimeout(2500)
  expect(await probe.evaluate(async () => (await chrome.storage.session.get('bridgeLink')).bridgeLink)).toBeUndefined()
  expect(await probe.evaluate(() => chrome.action.getBadgeText({}))).toBe('')
  expect((await rpc({ path: 'ext.ping', timeout: 1 })).code).toBe('not-connected')
})
