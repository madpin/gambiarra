/** Sample tabs and groups for screenshots of the extension UI. */
export async function seedScreenshots(ctx, id) {
  // Made-up sites, so the groups have open tabs to count
  await ctx.route(/^https:\/\/.*/, route => {
    const u = new URL(route.request().url())
    route.fulfill({ contentType: 'text/html', body: `<title>${u.host}${u.pathname}</title><h1>${u.host}</h1>` })
  })

  const opts = { strict: false, merge: false, dedicatedWindow: false, sort: 'none', sortDirection: 'asc', sortRegex: '' }
  const groups = [
    { id: 'a1', title: 'Code', color: 'blue', options: opts, matchers: ['github.com', 'gitlab.example.com'] },
    { id: 'a2', title: 'Docs', color: 'green', options: { ...opts, sort: 'title' }, matchers: ['wiki.example.com', '*.readthedocs.io'] },
    { id: 'a3', title: 'Tickets', color: 'orange', options: opts, matchers: ['tracker.example.com'] },
    { id: 'a4', title: 'Mail & Cal', color: 'purple', options: { ...opts, merge: true }, matchers: ['mail.google.com', 'calendar.google.com'] },
    { id: 'a5', title: 'Dashboards', color: 'cyan', options: opts, matchers: ['metrics.example.com'] },
  ]
  const page0 = await ctx.newPage()
  await page0.goto(`chrome-extension://${id}/options.html`)
  await page0.evaluate(async groups => {
    const { settings = {} } = await chrome.storage.sync.get('settings')
    const on = k => ({ ...(settings[k] ?? {}), enabled: true })
    const data = { groupOrder: groups.map(g => g.id) }
    for (const g of groups) data[`g:${g.id}`] = g
    data.settings = { ...settings, autoGroup: on('autoGroup'), groupsFirst: on('groupsFirst'), tabCount: on('tabCount'), sessions: on('sessions'),
      duplicates: on('duplicates'), share: on('share'), staleTabs: on('staleTabs'), autoClose: on('autoClose'), tabRules: on('tabRules') }
    await chrome.storage.sync.set(data)
    await chrome.storage.local.set({ welcomeSeen: true })
  }, groups)

  for (const u of ['https://github.com/madpin/gambiarra', 'https://github.com/pulls', 'https://wiki.example.com/Onboarding',
    'https://tracker.example.com/browse/ABC-123', 'https://tracker.example.com/browse/ABC-124', 'https://mail.google.com/',
    'https://metrics.example.com/d/1', 'https://news.example.org/a', 'https://news.example.org/a']) {
    const p = await ctx.newPage()
    await p.goto(u)
  }
  return page0
}
