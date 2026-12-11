import { expect } from '@playwright/test'
import { encodeShared, shareLink } from '../../src/lib/group-share'
import { allOff, setSettings, sleep, test } from './fixtures'

/** The test build watches http://127.0.0.1:<port>/gambiarra-share instead of the GitHub page */
async function linkFor(port: number, tabs: string[]) {
  const code = await encodeShared({ title: 'Trip', color: 'green', tabs: tabs.map(url => ({ url, title: '' })) })
  return shareLink(code, `http://127.0.0.1:${port}/gambiarra-share`)
}

const groups = (page: import('@playwright/test').Page) =>
  page.evaluate(async () => Promise.all((await chrome.tabGroups.query({})).map(async g => ({ title: g.title, color: g.color, urls: (await chrome.tabs.query({ groupId: g.id })).map(t => t.pendingUrl || t.url) }))))

test('share tab groups: off, a share link is just the page; on, it becomes the group, opened only on a click', async ({ context, probe, port, extensionId }) => {
  const off = allOff()
  await setSettings(probe, off)
  await sleep(500)
  const link = await linkFor(port, [`http://127.0.0.1:${port}/a`, `http://127.0.0.1:${port}/b`, 'javascript:alert(1)'])

  const before = await context.newPage()
  await before.goto(link)
  await sleep(1000)
  expect(before.url()).toBe(link)
  await before.close()

  await setSettings(probe, { ...off, groupShare: { enabled: true } })
  await sleep(500)
  const page = await context.newPage()
  await page.goto(link).catch(() => {}) // the worker sends the tab elsewhere while it loads
  await expect.poll(() => page.url()).toBe(`chrome-extension://${extensionId}/options.html#groups/share?received`)
  const card = page.getByLabel('Shared group')
  await expect(card).toContainText('Trip')
  await expect(card).toContainText('2 tabs')
  // Nothing opened yet
  expect(await groups(probe)).toEqual([])

  await card.getByRole('button', { name: 'Open in a new window' }).click()
  await expect.poll(() => groups(probe)).toEqual([{ title: 'Trip', color: 'green', urls: [`http://127.0.0.1:${port}/a`, `http://127.0.0.1:${port}/b`] }])
  await expect(page.getByRole('status')).toContainText('Opened 2 tabs as “Trip”')
})

test('share tab groups: a link wakes the stopped worker, other pages do not', async ({ context, probe, port, extensionId, stopWorker, workerStarts }) => {
  await setSettings(probe, { ...allOff(), groupShare: { enabled: true } })
  await sleep(800)
  await stopWorker()
  await stopWorker()
  const before = workerStarts()

  const other = await context.newPage()
  await other.goto(`http://127.0.0.1:${port}/not-a-share`)
  await sleep(2000)
  expect(workerStarts()).toBe(before)

  const page = await context.newPage()
  await page.goto(await linkFor(port, [`http://127.0.0.1:${port}/c`])).catch(() => {})
  await expect.poll(() => page.url()).toBe(`chrome-extension://${extensionId}/options.html#groups/share?received`)
  expect(workerStarts()).toBeGreaterThan(before)
})

test('share tab groups: a pasted message with a share link, or any list of links, opens as one group', async ({ probe, port }) => {
  await setSettings(probe, { ...allOff(), groupShare: { enabled: true } })
  await probe.evaluate(() => (location.hash = '#groups/share'))
  const box = probe.getByLabel('Shared link or message')
  await box.fill(`Hi,\n1. http://127.0.0.1:${port}/x\n2. http://127.0.0.1:${port}/y`)
  const card = probe.getByLabel('Shared group')
  await expect(card).toContainText('Shared tabs')
  await expect(card).toContainText('2 tabs')
  await box.fill(await linkFor(port, [`http://127.0.0.1:${port}/z`]))
  await expect(card).toContainText('Trip')
  await expect(card).toContainText('1 tab')
  await box.fill('nothing here')
  await expect(probe.getByRole('status')).toContainText('No share link or web links found')
})

test('share tab groups: the share page sends the group asked for, and its link opens the same group', async ({ context, probe, port }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await setSettings(probe, { ...allOff(), groupShare: { enabled: true } })
  for (const u of ['/one', '/two', '/three']) await (await context.newPage()).goto(`http://127.0.0.1:${port}${u}?utm_source=mail`)
  const groupIds = await probe.evaluate(async () => {
    const tabs = await chrome.tabs.query({})
    const pick = (re: RegExp) => tabs.filter(t => re.test(t.url ?? '')).map(t => t.id!) as [number, ...number[]]
    const first = await chrome.tabs.group({ tabIds: pick(/\/three/) })
    await chrome.tabGroups.update(first, { title: 'Other', color: 'red' })
    const second = await chrome.tabs.group({ tabIds: pick(/\/(one|two)/) })
    await chrome.tabGroups.update(second, { title: 'Reading', color: 'purple' })
    return { first, second }
  })

  await probe.bringToFront()
  await probe.evaluate(id => (location.hash = `#groups/share?group=${id}`), groupIds.second)
  await expect(probe.getByLabel('Group to share')).toHaveValue(String(groupIds.second))
  await expect(probe.locator('.setting', { has: probe.getByLabel('Group to share') })).toContainText('2 tabs')
  await probe.getByLabel('Recipients').fill('ana@example.com, nope')
  await expect(probe.getByRole('button', { name: /^Email/ })).toBeDisabled()
  await probe.getByLabel('Recipients').fill('ana@example.com, bo@example.org')
  await expect(probe.getByRole('button', { name: 'Email 2 people' })).toBeEnabled()

  await probe.getByRole('button', { name: 'Copy message' }).click()
  const message = await probe.evaluate(() => navigator.clipboard.readText())
  expect(message).toContain(`http://127.0.0.1:${port}/one\n`)
  expect(message).not.toMatch(/http\S*utm_source/)

  await probe.getByRole('button', { name: 'Copy link' }).click()
  const link = await probe.evaluate(() => navigator.clipboard.readText())
  expect(link).toMatch(/^https:\/\/github\.com\/madpin\/gambiarra#share=v1\.[\w-]+$/)
  await probe.getByLabel('Shared link or message').fill(link)
  const card = probe.getByLabel('Shared group')
  await expect(card).toContainText('Reading')
  await expect(card).toContainText('2 tabs')
  await expect(card).toContainText(`http://127.0.0.1:${port}/two`)
})
