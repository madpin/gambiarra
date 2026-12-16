import { expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setGroups, sleep, test } from './fixtures'

const go = (page: import('@playwright/test').Page, hash: string) => page.evaluate(h => (location.hash = h), hash)
const stored = (page: import('@playwright/test').Page) => page.evaluate(async () => (await chrome.storage.sync.get('settings')).settings as Record<string, { enabled: boolean }> | undefined)

test('the options page toggles a feature and edits groups', async ({ probe }) => {
  await expect(probe.getByRole('heading', { name: 'Gambiarra' })).toBeVisible()

  await go(probe, '#groups/behavior')
  const toggle = probe.getByRole('switch', { name: 'Tab count' })
  await expect(toggle).not.toBeChecked()
  await toggle.check()
  await expect.poll(async () => (await stored(probe))?.tabCount?.enabled).toBe(true)
  // Its own settings unfold underneath once it is on
  await expect(probe.getByRole('group', { name: 'Tab count style' })).toBeVisible()

  await go(probe, '#groups')
  // No groups yet: the Groups tab has no "0" badge; it appears with the first group
  await expect(probe.locator('.tabs a').first()).toHaveText('Groups')
  await probe.getByRole('button', { name: 'Add group' }).first().click()
  await expect(probe.locator('.tabs a').first().locator('.badge')).toHaveText('1')
  await probe.getByLabel('Group name').fill('Reading')
  // Cards start folded, with the pattern count in the head
  await expect(probe.getByLabel('Add pattern')).toHaveCount(0)
  await probe.getByRole('button', { name: 'Unfold' }).click()
  const add = probe.getByLabel('Add pattern')
  await add.fill('news.ycombinator.com')
  await add.press('Enter')
  await add.fill('*.example.com, 192.168.*')
  await add.press('Enter')
  await expect
    .poll(async () =>
      probe.evaluate(async () => {
        const all = await chrome.storage.sync.get(null)
        const key = Object.keys(all).find(k => k.startsWith('g:'))
        return key ? all[key] : undefined
      }),
    )
    .toMatchObject({ title: 'Reading', matchers: ['news.ycombinator.com', '*.example.com', '192.168.*'] })

  // The pills show the patterns, and a bad pattern is explained instead of saved
  await expect(probe.getByText('*.example.com')).toBeVisible()
  await add.fill('/(unclosed')
  await expect(probe.getByText('Not a valid pattern')).toBeVisible()

  await probe.getByPlaceholder('https://github.com/madpin/gambiarra').fill('https://news.ycombinator.com/item?id=1')
  await expect(probe.locator('.tester-group')).toHaveText('Reading')
})

test('group cards are reordered by dragging the handle, or from the ⋮ menu, which opens under its button', async ({ probe }) => {
  await setGroups(probe, ['A', 'B', 'C'].map(t => ({ id: t.toLowerCase(), title: t, color: 'blue', matchers: [`${t.toLowerCase()}.example.com`] })))
  await go(probe, '#groups')
  const titles = () => probe.getByLabel('Group name').evaluateAll(els => els.map(e => (e as HTMLInputElement).value))
  const order = () => probe.evaluate(async () => (await chrome.storage.sync.get('groupOrder')).groupOrder)
  await expect.poll(titles).toEqual(['A', 'B', 'C'])

  // A dropped on the lower half of C goes after it
  const cards = probe.locator('.gcard')
  const c = (await cards.nth(2).boundingBox())!
  await cards.nth(0).locator('.grip').dragTo(cards.nth(2), { targetPosition: { x: c.width / 2, y: c.height - 8 } })
  await expect.poll(titles).toEqual(['B', 'C', 'A'])
  await expect.poll(order).toEqual(['b', 'c', 'a'])
  await expect(probe.locator('.gcard.dragging, .gcard.drop-before, .gcard.drop-after')).toHaveCount(0)

  // The menu opens right under its button, and choosing closes it
  const more = cards.nth(0).getByLabel('More')
  await more.click()
  const button = (await more.boundingBox())!
  const menu = (await cards.nth(0).locator('.menu-items').boundingBox())!
  expect(Math.abs(menu.y - (button.y + button.height))).toBeLessThan(12)
  expect(Math.abs(menu.x + menu.width - (button.x + button.width))).toBeLessThan(2)
  await probe.getByRole('button', { name: 'Move down' }).click()
  await expect.poll(titles).toEqual(['C', 'B', 'A'])
  await expect(probe.getByRole('button', { name: 'Move down' })).toBeHidden()
})

test('groups are suggested from open tabs, and patterns that only look at site names are explained', async ({ probe, port }) => {
  for (const path of ['one', 'two']) await (await probe.context().newPage()).goto(`http://127.0.0.1:${port}/${path}`)
  await probe.bringToFront()
  await go(probe, '#groups')

  // Two local tabs no group catches: one suggestion makes the group
  const suggestion = probe.locator('.suggestion', { hasText: 'Local network' })
  await expect(suggestion).toContainText('catches 2 open tabs')
  await suggestion.getByRole('button', { name: 'Create' }).click()
  await expect(probe.getByLabel('Group name')).toHaveValue('Local network')
  await expect(suggestion).toHaveCount(0)

  // *eve* only looks at site names: say so while typing, and offer what was probably meant
  await probe.getByRole('button', { name: 'Unfold' }).click()
  const add = probe.getByLabel('Add pattern')
  await add.fill('*eve*')
  await expect(probe.locator('.pattern-hint')).toContainText('only looks at the site name')
  await probe.getByRole('button', { name: 'Use */*eve*' }).click()
  await expect(add).toHaveValue('*/*eve*')
  await expect(probe.locator('.pattern-hint')).toHaveCount(0)

  // The guide is folded at the bottom, and the link opens it
  await expect(probe.locator('table.guide')).toBeHidden()
  await probe.getByRole('button', { name: 'How patterns work' }).first().click()
  await expect(probe.locator('table.guide')).toBeVisible()
  await expect(probe.locator('table.guide')).toContainText('/eve/i')
})

test('the home page is a portal to the apps, and every feature is a row in one standard kit', async ({ probe }) => {
  for (const app of ['Tab groups', 'Tabs', 'Search', 'Page actions', 'Bookmarks', 'Assistants', 'Import & export']) await expect(probe.locator('.app-card-title').getByText(app, { exact: true })).toBeVisible()

  const pages: [string, string, string[]][] = [
    ['#groups', 'Tab groups', ['Auto-group tabs']],
    ['#groups/behavior', 'Tab groups', ['Groups before single tabs', 'Sort tabs in groups', 'Tab count', 'Collapse groups']],
    ['#tabs', 'Tabs', ['Duplicate tabs', 'Unused tabs']],
    ['#tabs/sessions', 'Tabs', ['Sessions']],
    ['#tabs/rules', 'Tabs', ['Tab rules', 'Auto-close pages']],
    ['#search', 'Search', ['Command center']],
    ['#actions', 'Page actions', ['Share page shortcut', 'Compass gestures']],
    ['#assistants', 'Assistants', ['Browser bridge']],
  ]
  for (const [hash, heading, switches] of pages) {
    await go(probe, hash)
    await expect(probe.getByRole('heading', { name: heading, level: 1 })).toBeVisible()
    for (const name of switches) {
      const sw = probe.getByRole('switch', { name })
      await expect(sw).toBeVisible()
      // Collapse and auto-group are the same kind of row: a switch, its name and its explanation, in a feature row
      await expect(probe.locator('.feature').filter({ has: sw }).locator('.setting-title').first()).toHaveText(name)
    }
  }
  // The old per-feature addresses still lead to the right page
  await go(probe, '#collapse')
  await expect(probe.getByRole('switch', { name: 'Collapse groups' })).toBeVisible()
  await go(probe, '#assistants/activity')
  await expect(probe.getByText('No assistant has done anything yet')).toBeVisible()
})

test('home lists every feature in expandable groups, each with its switch; folding is remembered', async ({ probe }) => {
  const group = (name: string) => probe.locator('.section.foldable').filter({ has: probe.locator('.section-toggle', { hasText: name }) })
  for (const [name, switches] of [['Tab groups', 6], ['Tabs', 5], ['Search', 2], ['Page actions', 2], ['Bookmarks', 1], ['Assistants', 1]] as const) {
    await expect(group(name)).toBeVisible()
    await expect(group(name).getByRole('switch')).toHaveCount(switches)
    await expect(group(name).locator('.section-toggle')).toHaveAttribute('aria-expanded', 'true')
  }
  // A switch on the home page is the real one
  await probe.getByRole('switch', { name: 'Tab count' }).check()
  await expect.poll(async () => (await stored(probe))?.tabCount?.enabled).toBe(true)
  await expect(group('Tab groups')).toContainText('1 of 6 on')

  // Fold a group: its rows are hidden, the state is kept after a reload
  await group('Tab groups').locator('.section-toggle').click()
  await expect(group('Tab groups').locator('.section-toggle')).toHaveAttribute('aria-expanded', 'false')
  await expect(probe.getByRole('switch', { name: 'Tab count' })).toBeHidden()
  await probe.reload()
  await probe.getByRole('link', { name: 'Gambiarra home' }).waitFor()
  await expect(group('Tab groups').locator('.section-toggle')).toHaveAttribute('aria-expanded', 'false')
  await expect(group('Page actions').locator('.section-toggle')).toHaveAttribute('aria-expanded', 'true')
  await group('Tab groups').locator('.section-toggle').click()
  await expect(probe.getByRole('switch', { name: 'Tab count' })).toBeVisible()

  // The app pages fold their sections the same way
  await go(probe, '#groups/behavior')
  await probe.locator('.section-toggle', { hasText: 'Folding' }).click()
  await expect(probe.getByRole('switch', { name: 'Collapse groups' })).toBeHidden()
})

test('collapse settings unfold under the same row pattern as every other feature', async ({ probe }) => {
  await go(probe, '#groups/behavior')
  const row = probe.locator('.feature').filter({ has: probe.getByRole('switch', { name: 'Collapse groups' }) })
  await expect(row.locator('.feature-settings')).toHaveCount(0)
  await probe.getByRole('switch', { name: 'Collapse groups' }).check()
  await expect(row.locator('.feature-settings .setting')).toHaveCount(4)
  await expect(row.getByRole('switch', { name: 'Collapse after a delay' })).toBeChecked()
  await row.getByRole('switch', { name: 'Collapse after a delay' }).uncheck()
  await expect.poll(async () => probe.evaluate(async () => ((await chrome.storage.sync.get('settings')).settings as any).collapse.afterDelay)).toBe(false)
})

test('the welcome tour teaches the tools and only turns on what you choose', async ({ probe }) => {
  await go(probe, '#welcome')
  await expect(probe.getByRole('heading', { name: 'Welcome to Gambiarra' })).toBeVisible()
  await expect(probe.getByText('Everything is off until you switch it on')).toBeVisible()
  expect(await stored(probe)).toBeUndefined()

  await probe.getByRole('button', { name: 'Next' }).click()
  await expect(probe.getByRole('heading', { name: 'Tab groups: sort tabs by site' })).toBeVisible()
  await expect(probe.getByText('For example: Open github.com')).toBeVisible()
  await expect(probe.getByRole('switch', { name: 'Auto-group tabs' })).not.toBeChecked() // nothing is on until you say so
  await probe.getByRole('switch', { name: 'Auto-group tabs' }).check()
  await expect.poll(async () => (await stored(probe))?.autoGroup?.enabled).toBe(true)

  await probe.getByRole('button', { name: 'Next' }).click() // start with a few groups
  await probe.getByRole('button', { name: 'Add group' }).first().click() // preset
  await expect.poll(async () => probe.evaluate(async () => Object.keys(await chrome.storage.sync.get(null)).filter(k => k.startsWith('g:')).length)).toBe(1)

  for (let i = 0; i < 5; i++) await probe.getByRole('button', { name: 'Next' }).click()
  await expect(probe.getByRole('heading', { name: 'Assistants (optional)' })).toBeVisible()
  await expect(probe.getByText('No password and no server')).toBeVisible()
  await probe.getByRole('button', { name: 'Next' }).click()
  await expect(probe.getByRole('heading', { name: 'You are all set' })).toBeVisible()
  await probe.getByRole('button', { name: 'Finish' }).click()
  await expect(probe.getByRole('heading', { name: 'Gambiarra', level: 1 })).toBeVisible()
  expect(await probe.evaluate(async () => (await chrome.storage.local.get('welcomeSeen')).welcomeSeen)).toBe(true)
})

test('import: a groups file from Auto-Group Tabs is merged, or replaces, and can be dropped anywhere', async ({ probe }) => {
  await setGroups(probe, [{ id: 'a', title: 'Work', color: 'blue', matchers: ['example.com'] }])
  const file = JSON.stringify([
    { id: 'x', title: 'Work', color: 'blue', matchers: ['github.com'], options: {} },
    { id: 'y', title: 'News', color: 'red', matchers: ['news.ycombinator.com'], options: {} },
  ])
  await go(probe, '#import')
  await expect(probe.getByRole('heading', { name: 'Import & export', level: 1 })).toBeVisible()
  await expect(probe.getByText('Drop a Gambiarra or Auto-Group Tabs file here')).toBeVisible()
  const titles = () => probe.evaluate(async () => { const all: Record<string, any> = await chrome.storage.sync.get(null); return Object.keys(all).filter(k => k.startsWith('g:')).map(k => all[k].title as string).sort() })

  // Merge (default)
  await probe.getByLabel('Configuration file').setInputFiles({ name: 'rules.json', mimeType: 'application/json', buffer: Buffer.from(file) })
  await expect(probe.getByRole('status')).toContainText('1 added, 1 merged')
  await expect.poll(titles).toEqual(['News', 'Work'])

  // A broken file is explained
  await probe.getByLabel('Configuration file').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('nope') })
  await expect(probe.getByRole('status')).toContainText('not a JSON file')

  // Dropped on another page: it still arrives
  await go(probe, '#helpers')
  await probe.evaluate(content => {
    const dt = new DataTransfer()
    dt.items.add(new File([content], 'dropped.json', { type: 'application/json' }))
    document.querySelector('.shell')!.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
  }, JSON.stringify([{ id: 'z', title: 'Dropped', color: 'green', matchers: ['dropped.test'], options: {} }]))
  await expect(probe.getByRole('heading', { name: 'Import & export', level: 1 })).toBeVisible()
  await expect(probe.getByRole('status')).toContainText('dropped.json')
  await expect.poll(titles).toEqual(['Dropped', 'News', 'Work'])

  // Replace
  await probe.getByRole('button', { name: 'Replace' }).click()
  await probe.getByLabel('Configuration file').setInputFiles({ name: 'rules.json', mimeType: 'application/json', buffer: Buffer.from(file) })
  await expect.poll(titles).toEqual(['News', 'Work'])
})

test('keyboard shortcuts show the real binding, the macOS way', async ({ probe }) => {
  // Home tip: the open-settings command, as Chrome reports it (⌥⇧G here), with sign and name for every key
  await expect(probe.getByRole('img', { name: 'Option Shift G' })).toBeVisible()
  await expect(probe.locator('.tips kbd').first()).toContainText('⌥')
  await expect(probe.locator('.tips kbd').first()).toContainText('Option')
  await go(probe, '#actions')
  await expect(probe.getByRole('img', { name: 'Option Shift S' })).toBeVisible()
  // The search shortcut on the groups page
  await go(probe, '#groups')
  await expect(probe.locator('.searchbox').getByRole('img', { name: 'Command K' })).toBeVisible()
  await expect(probe.locator('.searchbox kbd').nth(1)).toContainText('K')
})

test('themes: choose one, it persists, System follows the computer, and it is applied before the page paints', async ({ probe }) => {
  const attr = (name: string) => probe.evaluate(n => document.documentElement.dataset[n], name)
  await probe.emulateMedia({ colorScheme: 'light' })
  await go(probe, '#appearance')
  await expect(probe.getByRole('heading', { name: 'Appearance', level: 1 })).toBeVisible()
  await expect(probe.getByRole('radio', { name: /^System/ })).toHaveAttribute('aria-checked', 'true')

  // System follows the computer, live
  expect(await attr('theme')).toBe('light')
  await probe.emulateMedia({ colorScheme: 'dark' })
  await expect.poll(() => attr('theme')).toBe('dark')
  await probe.emulateMedia({ colorScheme: 'light' })
  await expect.poll(() => attr('theme')).toBe('light')

  // A chosen theme wins over the computer, and sets color-scheme itself (selects and scrollbars follow the theme)
  await probe.getByRole('radio', { name: /^Midnight/ }).click()
  await expect.poll(() => attr('theme')).toBe('midnight')
  expect(await probe.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('dark')
  await probe.getByRole('radio', { name: /^Teal/ }).click()
  await expect.poll(() => attr('accent')).toBe('teal')
  expect(await probe.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())).toBe('#4fd1c5')
  expect(await probe.evaluate(async () => (await chrome.storage.local.get('appearance')).appearance)).toMatchObject({ theme: 'midnight', accent: 'teal', notifications: { enabled: true } })

  // Reload: still there, and set before the app rendered anything (no flash of the wrong theme)
  await probe.addInitScript(() => {
    new MutationObserver((_, o) => {
      if (!document.documentElement.dataset.theme) return
      ;(window as any).__first = { theme: document.documentElement.dataset.theme, appChildren: document.getElementById('app')?.children.length ?? 0 }
      o.disconnect()
    }).observe(document, { attributes: true, subtree: true })
  })
  await probe.reload()
  await probe.getByRole('link', { name: 'Gambiarra home' }).waitFor()
  expect(await probe.evaluate(() => (window as any).__first)).toEqual({ theme: 'midnight', appChildren: 0 })
})

test('notifications: place, style and length are chosen on the Appearance page, each choice shows a sample, and off hides the rest', async ({ probe }) => {
  const stored = () => probe.evaluate(async () => ((await chrome.storage.local.get('appearance')).appearance as { notifications?: unknown } | undefined)?.notifications)
  const sample = () => probe.evaluate(() => document.querySelector('[data-gambiarra-toast]')?.getAttribute('data-gambiarra-toast') ?? null)
  await go(probe, '#appearance')
  await expect(probe.getByRole('heading', { name: 'Notifications' })).toBeVisible()
  await expect(probe.getByRole('radio', { name: 'Bottom center' })).toHaveAttribute('aria-checked', 'true')

  await probe.getByRole('radio', { name: 'Top right' }).click()
  await expect(probe.getByRole('radio', { name: 'Top right' })).toHaveAttribute('aria-checked', 'true')
  await expect.poll(sample).toBe('ok')
  await probe.getByRole('group', { name: 'Notification style' }).getByRole('button', { name: 'Accent' }).click()
  await probe.getByRole('group', { name: 'How long notifications stay' }).getByRole('button', { name: '4 s' }).click()
  await expect.poll(stored).toEqual({ enabled: true, position: 'top-right', style: 'accent', seconds: 4 })

  await probe.getByRole('switch', { name: 'Show notifications' }).click()
  await expect.poll(stored).toMatchObject({ enabled: false, position: 'top-right' })
  await expect(probe.getByRole('radio', { name: 'Top right' })).toHaveCount(0)
})

test('new versions: switched on, a newer release is announced once and shown until installed; off leaves nothing behind', async ({ probe, port }) => {
  const notes = () => probe.evaluate(async () => Object.keys(await chrome.notifications.getAll()))
  const alarm = () => probe.evaluate(async () => !!(await chrome.alarms.get('gambiarra:update-check')))
  await probe.evaluate(p => chrome.storage.local.set({ testReleaseApi: `http://127.0.0.1:${p}/release/v99.0.0.json` }), port)
  await go(probe, '#changelog')
  const card = probe.locator('section').filter({ has: probe.getByRole('heading', { name: 'New versions' }) })
  await expect(card.getByText('Tell me about new versions')).toBeVisible()
  await card.getByRole('switch', { name: 'Tell me about new versions' }).click()

  // Checked right away: found, announced, offered in the top bar and on the page
  await expect(card.getByText('Version 99.0.0 is available')).toBeVisible()
  await expect.poll(notes).toEqual(['gambiarra:update'])
  expect(await alarm()).toBe(true)
  await expect(probe.locator('.topbar .update-pill')).toHaveAttribute('href', 'https://github.com/madpin/gambiarra/releases/download/v99.0.0/gambiarra-chromium.zip')
  await go(probe, '#home')
  await expect(probe.getByText('Version 99.0.0 is available.')).toBeVisible()

  // Checking again does not announce the same version twice
  await probe.evaluate(() => chrome.notifications.clear('gambiarra:update'))
  await go(probe, '#changelog')
  await card.getByRole('button', { name: 'Check now' }).click()
  await expect(card.getByRole('button', { name: 'Check now' })).toBeEnabled()
  expect(await notes()).toEqual([])

  // An older release is not an update
  await probe.evaluate(p => chrome.storage.local.set({ testReleaseApi: `http://127.0.0.1:${p}/release/v0.0.1.json`, updateCheck: { checkedAt: 1 } }), port)
  await card.getByRole('button', { name: 'Check now' }).click()
  await expect(card.getByText(/You have the latest version/)).toBeVisible()
  await expect(probe.locator('.topbar .update-pill')).toHaveCount(0)

  // Off: no alarm, nothing kept
  await card.getByRole('switch', { name: 'Tell me about new versions' }).click()
  await expect.poll(alarm).toBe(false)
  await expect.poll(() => probe.evaluate(async () => (await chrome.storage.local.get('updateCheck')).updateCheck ?? null)).toBeNull()
})

/** The popup is opened as a tab here, so tell it which tab it is about (what the toolbar button knows by itself) */
async function openPopup(probe: import('@playwright/test').Page, port: number, path = 'some') {
  const site = await probe.context().newPage()
  await site.goto(`http://127.0.0.1:${port}/${path}`)
  const id = await probe.evaluate(async p => (await chrome.tabs.query({})).find(t => t.url?.endsWith(`/${p}`))!.id, path)
  const popup = await probe.context().newPage()
  await popup.setViewportSize({ width: 400, height: 600 })
  await popup.goto(probe.url().replace(/options\.html.*/, `popup.html?tab=${id}`))
  return popup
}

const version = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')).version as string

test("what's new: the changelog is readable in the extension, with the installed version, and an update is announced once", async ({ probe }) => {
  // The version is in the top bar, taken from the manifest (which takes it from package.json)
  await expect(probe.getByRole('link', { name: new RegExp(`^v${version.replaceAll('.', '\\.')}`) })).toBeVisible()
  // A fresh install has nothing to catch up on: no banner, and the version is remembered
  await expect(probe.locator('.update-banner')).toHaveCount(0)
  await expect.poll(() => probe.evaluate(async () => (await chrome.storage.local.get('lastSeenVersion')).lastSeenVersion)).toBe(version)

  await go(probe, '#changelog')
  await expect(probe.getByRole('heading', { name: "What's new", level: 1 })).toBeVisible()
  const latest = probe.locator('.section.foldable').filter({ has: probe.locator('.section-toggle', { hasText: `Version ${version}` }) })
  await expect(latest).toContainText('installed')
  await expect(latest.locator('.section-toggle')).toHaveAttribute('aria-expanded', 'true')
  // Rendered, not raw markdown: take the 0.2.0 entry, which has bold text and code in it
  const bigRelease = probe.locator('.section.foldable').filter({ has: probe.locator('.section-toggle', { hasText: 'Version 0.2.0' }) })
  if ((await bigRelease.locator('.section-toggle').getAttribute('aria-expanded')) !== 'true') await bigRelease.locator('.section-toggle').click()
  await expect(bigRelease.locator('strong').first()).toBeVisible()
  await expect(bigRelease.locator('code').first()).toBeVisible()
  expect(await bigRelease.innerText()).not.toMatch(/\*\*|`/)
  // Older versions are folded away but there
  await expect(probe.locator('.section-toggle', { hasText: 'Version 0.1.0' })).toHaveAttribute('aria-expanded', 'false')
  // The upcoming (unreleased) block is not shown
  await expect(probe.getByText('Unreleased')).toHaveCount(0)

  // After an update: a notice on the home page, once
  await go(probe, '#home') // (being on the What's new page counts as having seen it)
  await probe.evaluate(async () => chrome.storage.local.set({ lastSeenVersion: '0.0.1' }))
  await probe.reload()
  await probe.getByRole('link', { name: 'Gambiarra home' }).waitFor()
  await expect(probe.locator('.update-banner')).toContainText(`Updated to version ${version}`)
  await probe.locator('.update-banner').getByRole('link', { name: "What's new" }).click()
  await expect(probe.getByRole('heading', { name: "What's new", level: 1 })).toBeVisible()
  await expect.poll(() => probe.evaluate(async () => (await chrome.storage.local.get('lastSeenVersion')).lastSeenVersion)).toBe(version)
  await go(probe, '#home')
  await expect(probe.locator('.update-banner')).toHaveCount(0)
})

test('the skill text is in the extension, exactly as the file assistants read', async ({ probe }) => {
  const file = readFileSync(join(process.cwd(), 'skills/gambiarra-browser/SKILL.md'), 'utf8')
  await go(probe, '#assistants/skill')
  await expect(probe.getByRole('link', { name: 'Skill' })).toHaveAttribute('aria-current', 'page')
  await expect(probe.getByText('make skills').first()).toBeVisible()

  // Formatted: headings, the exit-code table and the commands are real elements, not raw markdown
  await expect(probe.getByRole('heading', { name: 'Gambiarra browser bridge' })).toBeVisible()
  await expect(probe.getByRole('columnheader', { name: 'exit code' })).toBeVisible()
  await expect(probe.locator('.doc pre', { hasText: 'gambiarra status' }).first()).toBeVisible()
  expect(await probe.locator('.doc').innerText()).not.toMatch(/\*\*|^```/m)

  // Raw: the very text of the file, front matter included
  await probe.getByRole('button', { name: 'Raw text' }).click()
  await expect(probe.getByLabel('Raw skill text')).toHaveText(file.trim())
  await expect(probe.getByLabel('Raw skill text')).toContainText('name: gambiarra-browser')

  // The reference files the skill links to are there too: a link in the text opens one, and it links back
  await probe.getByRole('button', { name: 'Formatted' }).click()
  await probe.locator('.doc').getByRole('link', { name: 'Commands, calls and capabilities' }).click()
  await expect(probe.getByRole('heading', { name: 'Commands, calls and capabilities' })).toBeVisible()
  await expect(probe.getByRole('group', { name: 'Document' }).getByRole('button', { name: 'Commands' })).toHaveAttribute('aria-pressed', 'true')
  await expect(probe).toHaveURL(/#assistants\/skill$/)
  await probe.getByRole('button', { name: 'Raw text' }).click()
  const commands = readFileSync(join(process.cwd(), 'skills/gambiarra-browser/reference/commands.md'), 'utf8')
  await expect(probe.getByLabel('Raw text of reference/commands.md')).toHaveText(commands.trim())
  await probe.getByRole('button', { name: 'Formatted' }).click()
  await probe.locator('.doc').getByRole('link', { name: 'the skill' }).click()
  await expect(probe.getByRole('heading', { name: 'Gambiarra browser bridge' })).toBeVisible()
  await probe.getByRole('group', { name: 'Document' }).getByRole('button', { name: 'Page APIs' }).click()
  await expect(probe.getByRole('heading', { name: /A page as an API/ })).toBeVisible()
})

test('the popup is never a dead end: switch auto-group on right there, then add the page to a group, and undo', async ({ probe, port }) => {
  await setGroups(probe, [{ id: 'a', title: 'Work', color: 'blue', matchers: ['github.com'] }])
  const popup = await openPopup(probe, port)
  await expect(popup.getByRole('button', { name: 'Settings' })).toBeVisible()
  await expect(popup.getByRole('link', { name: `v${version}` })).toBeVisible()
  // The site: its title and host, and that it is in no group yet
  await expect(popup.locator('.site-title')).toHaveText('Page /some')
  await expect(popup.locator('.site')).toContainText('127.0.0.1')
  await expect(popup.locator('.site')).toContainText('No group')

  // Auto-group is off on a fresh install: the switch is in the popup
  await expect(popup.getByText('Off until you switch it on')).toBeVisible()
  await popup.getByRole('switch', { name: 'Auto-group tabs' }).click() // the popup moves on to the add flow once it is on
  await expect.poll(async () => (await stored(probe))?.autoGroup?.enabled).toBe(true)

  // Add this site to Work, with the real Return key shown on the button
  await expect(popup.getByRole('radiogroup', { name: 'Which pages' })).toBeVisible()
  await popup.getByRole('button', { name: 'Work' }).click()
  await expect(popup.getByRole('button', { name: /Add to group/ }).getByRole('img', { name: 'Return' })).toBeVisible()
  await popup.getByRole('button', { name: /Add to group/ }).click()
  await expect(popup.getByRole('status')).toContainText('Added')
  const matchers = () => probe.evaluate(async () => ((await chrome.storage.sync.get('g:a')) as any)['g:a'].matchers as string[])
  await expect.poll(async () => (await matchers()).length).toBe(2)

  // Undo puts it back
  await popup.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(matchers).toEqual(['github.com'])
})

test('the popup creates a new group with a color, inline', async ({ probe, port }) => {
  await probe.evaluate(async () => chrome.storage.sync.set({ settings: { autoGroup: { enabled: true } } }))
  const popup = await openPopup(probe, port)
  await popup.getByRole('button', { name: 'New group' }).click()
  await popup.getByLabel('Group name').fill('Local things')
  await popup.getByRole('button', { name: 'green' }).click()
  await popup.getByRole('button', { name: /Create “Local things” and add/ }).click()
  await expect(popup.getByRole('status')).toContainText('Added')
  const group = () => probe.evaluate(async () => { const all: Record<string, any> = await chrome.storage.sync.get(null); const k = Object.keys(all).find(x => x.startsWith('g:')); return k ? all[k] : undefined })
  await expect.poll(group).toMatchObject({ title: 'Local things', color: 'green' })
})

test('the popup shows the bridge when it is on, and what assistants did', async ({ probe, port }) => {
  await probe.evaluate(async () => {
    await chrome.storage.sync.set({ settings: { autoGroup: { enabled: true }, bridge: { enabled: true } } })
    await chrome.storage.local.set({ bridgeLog: [{ time: Date.now(), client: 'claude', path: 'ext.content', args: '[null]', confirm: false, outcome: 'ok', ms: 5, target: 'https://example.com/post' }] })
  })
  const popup = await openPopup(probe, port)
  await expect(popup.getByRole('button', { name: /Assistants:/ })).toBeVisible()
  await expect(popup.getByLabel('Recent assistant actions')).toContainText('example.com/post')
  await expect(popup.getByRole('button', { name: 'Regroup all tabs' })).toBeVisible()
})

test('the popup shows what the user chose: search, quick actions, groups; chosen on the Appearance page', async ({ probe, port }) => {
  await probe.evaluate(async () => {
    await chrome.storage.sync.set({ settings: { autoGroup: { enabled: true }, duplicates: { enabled: true } } })
    await chrome.storage.local.set({ popupLayout: { sections: ['search', 'actions', 'groups', 'page', 'link', 'assistants', 'tidy', 'sessions', 'switches'].map((id, i) => ({ id, on: i < 3 })), actions: ['do:duplicates', 'not:a-tool'] } })
  })
  await setGroups(probe, [{ id: 'g1', title: 'Local', color: 'green', matchers: ['127.0.0.1'] }])
  const popup = await openPopup(probe, port)

  // Search first, focused, and quiet until something is typed
  const search = popup.getByRole('combobox')
  await expect(search).toBeFocused()
  await expect(popup.locator('.cc-row')).toHaveCount(0)
  await search.fill('page some')
  await expect(popup.getByRole('group', { name: 'Open tabs' })).toContainText('Page /some')
  // This page is not chosen
  await expect(popup.locator('.site')).toHaveCount(0)

  // Quick actions: the chosen ones that exist, and what they say
  await popup.getByRole('button', { name: 'Close duplicate tabs' }).click()
  await expect(popup.getByLabel('Quick actions').getByRole('status')).toContainText('No duplicate tabs')

  // Your groups, with their open tabs
  await expect(popup.getByLabel('Your tab groups')).toContainText('Local')
  await expect(popup.getByLabel('Your tab groups')).toContainText('1 tab')

  // Chosen on the Appearance page: reorder, and presets
  await go(probe, '#appearance')
  const layout = () => probe.evaluate(async () => ((await chrome.storage.local.get('popupLayout')).popupLayout as { sections: { id: string; on: boolean }[] }).sections.filter(s => s.on).map(s => s.id))
  await probe.getByRole('button', { name: 'Move Search down' }).click()
  await expect.poll(layout).toEqual(['actions', 'search', 'groups'])
  await probe.getByRole('group', { name: 'Popup preset' }).getByRole('button', { name: 'This page' }).click()
  await expect.poll(layout).toEqual(['page', 'link', 'assistants', 'tidy', 'sessions'])
  await probe.getByRole('switch', { name: 'Show Feature switches in the popup' }).check()
  await expect.poll(layout).toContain('switches')
})

test('backup: written to Downloads when there is something to keep, and restored from the file on the welcome tour', async ({ probe }) => {
  const state = () => probe.evaluate(async () => (await chrome.storage.local.get('backupState')).backupState as { at?: number; results: Record<string, { ok: boolean; message: string }> } | undefined)
  await go(probe, '#import')
  await expect(probe.getByText('Never Remove it')).toBeVisible()
  await probe.getByRole('switch', { name: 'Back up automatically' }).check()
  // A fresh install has nothing to keep: nothing is written over a good copy
  await probe.getByRole('button', { name: 'Back up now' }).click()
  await expect.poll(async () => (await state())?.results.downloads?.message).toContain('Nothing to keep yet')

  await setGroups(probe, [{ id: 'g1', title: 'Work', color: 'blue', matchers: ['github.com'] }])
  await probe.evaluate(async () => chrome.storage.local.set({ sessions: [{ id: 's1', name: 'Taxes', savedAt: 1, source: 'manual', groups: [], tabs: [{ url: 'https://example.com/', title: 'Ex', pinned: false }] }] }))
  await probe.getByRole('button', { name: 'Back up now' }).click()
  await expect.poll(async () => (await state())?.results.downloads).toMatchObject({ ok: true, message: expect.stringContaining('gambiarra-backup.json') })
  expect((await state())?.at).toBeGreaterThan(0)

  // Removing erases everything; the tour offers the restore, and the file brings groups and sessions back
  const file = await probe.evaluate(async () => {
    const r = await chrome.storage.sync.get(null)
    return JSON.stringify({ format: 'gambiarra-config', version: '0.12.0', exportedAt: '', settings: (r.settings ?? {}), groups: [r['g:g1']], sessions: (await chrome.storage.local.get('sessions')).sessions })
  })
  await probe.evaluate(async () => (await chrome.storage.sync.clear(), await chrome.storage.local.clear()))
  // Opened fresh on the tour, as after a reinstall (changing the address after a reload races the page loading)
  await go(probe, '#welcome')
  await probe.reload()
  await expect(probe.getByText('Coming back? Restore a backup')).toBeVisible()
  await probe.getByLabel('Backup file').setInputFiles({ name: 'gambiarra-backup.json', mimeType: 'application/json', buffer: Buffer.from(file) })
  await expect(probe.getByRole('status').filter({ hasText: 'Imported 1 groups' })).toContainText('1 saved session')
  expect(await probe.evaluate(async () => ((await chrome.storage.local.get('sessions')).sessions as { name: string }[]).map(s => s.name))).toEqual(['Taxes'])
})

test('the popup follows the theme', async ({ probe, port }) => {
  await probe.evaluate(async () => chrome.storage.local.set({ appearance: { theme: 'graphite', accent: 'rose' } }))
  const popup = await openPopup(probe, port)
  await expect.poll(() => popup.evaluate(() => document.documentElement.dataset.theme)).toBe('graphite')
  expect(await popup.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())).toBe('#ff93b4')
})

test('tidy up and sessions: switches, a saved session in the list, and Unused tabs brings Sessions along', async ({ probe, port, context }) => {
  await go(probe, '#tabs/tidy')
  await probe.getByRole('switch', { name: 'Unused tabs' }).check()
  await expect.poll(async () => { const s = await stored(probe); return [s?.staleTabs?.enabled, s?.sessions?.enabled] }).toEqual([true, true])
  await expect(probe.getByLabel('Days unused')).toBeVisible()
  await probe.getByRole('switch', { name: 'Duplicate tabs' }).check()
  await expect(probe.getByText('No duplicate tabs.')).toBeVisible()

  await (await context.newPage()).goto(`http://127.0.0.1:${port}/to-save`)
  await go(probe, '#tabs/sessions')
  await expect(probe.getByText('No sessions yet.')).toBeVisible()
  await probe.getByLabel('Session name').fill('From settings')
  await probe.getByRole('button', { name: 'Save this window' }).click()
  await expect(probe.locator('.session').filter({ hasText: 'From settings' })).toContainText('1 tab')
  await probe.getByRole('button', { name: 'Show tabs' }).click()
  await expect(probe.locator('.session-tabs')).toContainText('/to-save')
  await probe.getByRole('button', { name: 'Delete', exact: true }).click()
  await probe.getByRole('button', { name: 'Really delete' }).click()
  await expect(probe.getByText('No sessions yet.')).toBeVisible()
})

test('the popup offers what is switched on: copy a link, duplicates, sessions', async ({ probe, port }) => {
  await probe.evaluate(async () => chrome.storage.sync.set({ settings: { share: { enabled: true }, duplicates: { enabled: true }, sessions: { enabled: true } } }))
  const popup = await openPopup(probe, port)
  await expect(popup.getByRole('button', { name: 'Markdown link' })).toBeVisible()
  await expect(popup.getByRole('button', { name: 'Title and link' })).toBeVisible()
  await expect(popup.getByText('No duplicate tabs.')).toBeVisible()
  await popup.getByLabel('Session name').fill('Popup save')
  await popup.getByRole('button', { name: 'Save this window' }).click()
  await expect(popup.getByRole('status')).toContainText('Saved 1 tab as “Popup save”')
  // Not switched on: not there
  await probe.evaluate(async () => chrome.storage.sync.set({ settings: { share: { enabled: false } } }))
  await popup.reload()
  await expect(popup.getByText('No duplicate tabs.')).toHaveCount(0)
  await expect(popup.getByRole('button', { name: 'Markdown link' })).toHaveCount(0)
})

test('recipes are written in the settings, checked before they are saved, and kept with the bridge setup', async ({ probe }) => {
  await probe.evaluate(async () => chrome.storage.local.set({ bridge: { setUp: true, capabilities: ['tabs'] } }))
  await go(probe, '#assistants')
  await expect(probe.getByText('Tick “Run your recipes” above')).toBeVisible()
  await probe.getByRole('button', { name: 'Write a recipe' }).click()
  await probe.getByRole('button', { name: 'Save recipes' }).click()
  await expect(probe.getByRole('alert')).toContainText('needs a name')

  await probe.getByLabel('Recipe name').fill('Weekly tidy')
  await probe.getByLabel('Step', { exact: true }).selectOption({ label: 'Save and close every tab of a site' })
  await probe.getByRole('button', { name: 'Save recipes' }).click()
  await expect(probe.getByRole('alert')).toContainText('write the site to close')
  await probe.getByLabel('Site to close').fill('https://News.Example.com/front')
  await probe.getByRole('button', { name: 'Add a step' }).click()
  await probe.getByRole('button', { name: 'Save recipes' }).click()
  await expect(probe.getByText('Saved.')).toBeVisible()

  const bridge = await probe.evaluate(async () => (await chrome.storage.local.get('bridge')).bridge)
  expect(bridge).toMatchObject({ setUp: true, capabilities: ['tabs'], recipes: [{ name: 'Weekly tidy', ask: true, steps: [{ kind: 'closeSite', host: 'news.example.com' }, { kind: 'closeDuplicates' }] }] })

  // Ticking a capability afterwards keeps the recipes
  await probe.getByRole('checkbox', { name: /Run your recipes/ }).check()
  const bridgeConfig = () => probe.evaluate(async () => (await chrome.storage.local.get('bridge')).bridge as { capabilities: string[]; recipes: unknown[] })
  await expect.poll(async () => (await bridgeConfig()).capabilities).toContain('recipes')
  expect((await bridgeConfig()).recipes).toHaveLength(1)
})
