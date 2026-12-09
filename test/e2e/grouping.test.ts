import { expect } from '@playwright/test'
import { groupingOn, setGroups, setSettings, sleep, snapshot, test } from './fixtures'

test('groups tabs by pattern, and ungroups nothing else', async ({ context, probe, worker, port }) => {
  await setSettings(probe, groupingOn())
  await setGroups(probe, [{ id: 'a', title: 'Local', color: 'blue', matchers: [`127.0.0.1:${port}/a*`] }])
  await sleep(500)

  const a1 = await context.newPage()
  await a1.goto(`http://127.0.0.1:${port}/a1`)
  const a2 = await context.newPage()
  await a2.goto(`http://127.0.0.1:${port}/a2`)
  const b = await context.newPage()
  await b.goto(`http://127.0.0.1:${port}/b`)

  await expect
    .poll(async () => (await snapshot(worker)).filter(t => t.group === 'Local').map(t => t.url.split('/').pop()).sort())
    .toEqual(['a1', 'a2'])
  const tabs = await snapshot(worker)
  expect(tabs.find(t => t.url.endsWith('/b'))?.group).toBeNull()
  // one browser group for both tabs
  expect(await worker.evaluate(async () => (await chrome.tabGroups.query({})).length)).toBe(1)
})

test('renaming a group in the browser updates its configuration', async ({ context, probe, worker, port }) => {
  await setSettings(probe, groupingOn())
  await setGroups(probe, [{ id: 'a', title: 'Local', color: 'blue', matchers: [`127.0.0.1:${port}/*`] }])
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/one`)
  await expect.poll(async () => (await snapshot(worker)).some(t => t.group === 'Local')).toBe(true)

  await worker.evaluate(async () => {
    const [group] = await chrome.tabGroups.query({})
    await chrome.tabGroups.update(group.id, { title: 'Renamed', color: 'red' })
  })
  await expect
    .poll(() => probe.evaluate(async () => ((await chrome.storage.sync.get('g:a'))['g:a'] as { title: string } | undefined)?.title))
    .toBe('Renamed')
})

test('renaming a configuration renames its live group', async ({ context, probe, worker, port }) => {
  await setSettings(probe, groupingOn())
  await setGroups(probe, [{ id: 'a', title: 'Local', color: 'blue', matchers: [`127.0.0.1:${port}/*`] }])
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:${port}/one`)
  await expect.poll(async () => (await snapshot(worker)).some(t => t.group === 'Local')).toBe(true)

  await setGroups(probe, [{ id: 'a', title: 'Work', color: 'green', matchers: [`127.0.0.1:${port}/*`] }])
  await expect.poll(async () => (await snapshot(worker)).some(t => t.group === 'Work')).toBe(true)
})

test('groups come before single tabs', async ({ context, probe, worker, port }) => {
  await setSettings(probe, groupingOn())
  await setGroups(probe, [{ id: 'a', title: 'Local', color: 'blue', matchers: [`127.0.0.1:${port}/g*`] }])
  const plain = await context.newPage()
  await plain.goto(`http://127.0.0.1:${port}/plain`)
  const grouped = await context.newPage()
  await grouped.goto(`http://127.0.0.1:${port}/g1`)

  await expect
    .poll(() =>
      worker.evaluate(async () => {
        const tabs = (await chrome.tabs.query({ currentWindow: true })).sort((a, b) => a.index - b.index)
        const firstGrouped = tabs.findIndex(t => t.groupId !== -1)
        const lastUngrouped = tabs.map(t => t.groupId === -1 && !t.pinned).lastIndexOf(true)
        return firstGrouped !== -1 && firstGrouped < lastUngrouped
      }),
    )
    .toBe(true)
})
