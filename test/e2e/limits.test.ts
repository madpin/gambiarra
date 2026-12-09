/** Limits per assistant: a client kept to some capabilities, what `capabilities` tells each one, and the settings that write the rule */
import { expect } from '@playwright/test'
import { allOff, setSettings, test } from './fixtures'

test('a client limited to tabs is refused reading a page that another client may read; capabilities says so', async ({ probe, context, port, rpc }) => {
  await probe.evaluate(c => chrome.storage.local.set({ bridge: c }), { setUp: true, capabilities: ['tabs', 'read'], recipes: [], clients: { 'Limited-Bot': ['tabs'] } })
  await setSettings(probe, { ...allOff(), bridge: { enabled: true } })
  await expect.poll(async () => (await rpc({ path: 'ext.ping' })).ok, { timeout: 15_000 }).toBe(true)
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/pages/limits.html`)
  const tabId = await probe.evaluate(async () => (await chrome.tabs.query({ title: 'Limits article' }))[0]?.id)
  expect(tabId).toBeDefined()

  // Compared without case: the rule was written for "limited-bot"
  const refused = await rpc({ client: 'LIMITED-bot', path: 'ext.content', args: [tabId, { format: 'text' }] })
  expect(refused).toMatchObject({ ok: false, code: 'capability-off' })
  expect(refused.error).toContain('The user limited LIMITED-bot to "Tabs and windows"')
  expect((await rpc({ client: 'limited-bot', path: 'tabs.query', args: [{}] })).ok).toBe(true)

  const read = await rpc({ client: 'other-bot', path: 'ext.content', args: [tabId, { format: 'text' }] })
  expect(read.ok, read.error).toBe(true)
  expect(read.result.content).toContain('refused to another')

  const on = (r: { result: { capabilities: { id: string; on: boolean }[] } }) => r.result.capabilities.filter(c => c.on).map(c => c.id)
  const limited = await rpc({ client: 'limited-bot', path: 'ext.capabilities' })
  expect(limited).toMatchObject({ ok: true, result: { client: 'limited-bot', limitedByRule: true } })
  expect(on(limited as never)).toEqual(['tabs'])
  const other = await rpc({ client: 'other-bot', path: 'ext.capabilities' })
  expect(other).toMatchObject({ ok: true, result: { client: 'other-bot', limitedByRule: false } })
  expect(on(other as never)).toEqual(['tabs', 'read'])
  // Asking needs no capability, even for a client allowed nothing
  await probe.evaluate(async () => {
    const { bridge } = (await chrome.storage.local.get('bridge')) as { bridge: object }
    await chrome.storage.local.set({ bridge: { ...bridge, otherClients: [] } })
  })
  const nothing = await rpc({ client: 'stranger', path: 'ext.capabilities' })
  expect(nothing).toMatchObject({ ok: true, result: { limitedByRule: true } })
  expect(on(nothing as never)).toEqual([])
  expect(await rpc({ client: 'stranger', path: 'tabs.query', args: [{}] })).toMatchObject({ ok: false, code: 'capability-off' })

  // The refusal is in the activity log, under the name the client sent
  const log = (await probe.evaluate(async () => (await chrome.storage.local.get('bridgeLog')).bridgeLog)) as { client: string; path: string; outcome: string }[]
  expect(log).toEqual(expect.arrayContaining([expect.objectContaining({ client: 'LIMITED-bot', path: 'ext.content', outcome: 'refused' })]))
})

test('the settings save a rule per assistant, limited to what is ticked globally', async ({ probe }) => {
  await probe.evaluate(async () =>
    chrome.storage.local.set({
      bridge: { setUp: true, capabilities: ['tabs', 'read'], recipes: [] },
      bridgeLog: [
        { time: Date.now(), client: 'Codex', path: 'tabs.query', args: '[]', confirm: false, outcome: 'ok', ms: 3 },
        // Names that are also object properties must not break the page
        { time: Date.now(), client: 'constructor', path: 'tabs.query', args: '[]', confirm: false, outcome: 'ok', ms: 3 },
        { time: Date.now(), client: '__proto__', path: 'tabs.query', args: '[]', confirm: false, outcome: 'ok', ms: 3 },
      ],
    }),
  )
  await probe.evaluate(() => (location.hash = '#assistants'))
  const bridge = () => probe.evaluate(async () => (await chrome.storage.local.get('bridge')).bridge as { clients?: Record<string, string[]>; otherClients?: unknown })

  const codex = probe.getByRole('group', { name: 'Limits for codex' })
  await expect(codex).toBeVisible()
  await expect(probe.getByText('not a lock')).toBeVisible()
  await expect(probe.getByRole('group', { name: 'Limits for constructor' }).getByRole('checkbox')).toHaveCount(0)
  await codex.getByRole('button', { name: 'Only these' }).click()
  await expect.poll(async () => (await bridge()).clients).toEqual({ codex: ['tabs', 'read'] })
  // Only the capabilities ticked globally are offered
  await expect(codex.getByRole('checkbox')).toHaveCount(2)
  await codex.getByRole('checkbox', { name: 'Read page content' }).uncheck()
  await expect.poll(async () => (await bridge()).clients).toEqual({ codex: ['tabs'] })

  await probe.getByLabel('Assistant name').fill('Claude Code')
  await probe.getByRole('button', { name: 'Add a rule' }).click()
  await expect.poll(async () => (await bridge()).clients).toEqual({ codex: ['tabs'], 'claude code': ['tabs', 'read'] })

  const others = probe.getByRole('group', { name: 'Limits for other assistants' })
  await others.getByRole('button', { name: 'Only these' }).click()
  await others.getByRole('checkbox', { name: 'Tabs and windows' }).uncheck()
  await expect.poll(async () => (await bridge()).otherClients).toEqual(['read'])

  await codex.getByRole('button', { name: 'Same as other assistants' }).click()
  await expect.poll(async () => (await bridge()).clients).toEqual({ 'claude code': ['tabs', 'read'] })
  // The global ticks and the rest of the setup are kept
  expect(await bridge()).toMatchObject({ setUp: true, capabilities: ['tabs', 'read'] })
})
