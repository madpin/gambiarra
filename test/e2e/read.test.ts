import { expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { allOff, setSettings, test } from './fixtures'

test('read tools: clean content and relevant images, only with the capability, logged with the page', async ({ probe, port, context, rpc, state }) => {
  const setCaps = (capabilities: string[]) => probe.evaluate(c => chrome.storage.local.set({ bridge: c }), { setUp: true, capabilities })
  {
    await setCaps(['tabs'])
    await setSettings(probe, { ...allOff(), bridge: { enabled: true } })
    await expect.poll(async () => (await rpc({ path: 'ext.ping' })).ok, { timeout: 15_000 }).toBe(true)

    const page = await context.newPage()
    await page.goto(`http://127.0.0.1:${port}/pages/article.html?session=SECRET`)
    await page.bringToFront()

    // Without the capability: refused, and the log says which page it was about
    expect(await rpc({ path: 'ext.content' })).toMatchObject({ ok: false, code: 'capability-off' })

    await setCaps(['tabs', 'read'])
    const content = await rpc({ path: 'ext.content', args: [null, { format: 'markdown' }] })
    expect(content.ok, content.error).toBe(true)
    const c = content.result
    expect(c).toMatchObject({ article: true, siteName: 'Daily Local', lang: 'en' })
    expect(c.byline).toContain('Ada Writer')
    expect(c.content).toContain('highest tide in a decade')
    expect(c.content).toContain('## What happens next')
    for (const noise of ['We use cookies', 'Buy one get one', 'Related stories', 'Other story', '© Daily Local', 'Weather']) expect(c.content).not.toContain(noise)

    const images = await rpc({ path: 'ext.images' })
    expect(images.ok, images.error).toBe(true)
    const urls: string[] = images.result.images.map((i: { url: string }) => i.url)
    expect(urls[0]).toContain('/img/1200x630.png')
    expect(urls.some(u => u.includes('700x400'))).toBe(true)
    for (const bad of ['200x60', '728x90', '1x1', '80x80', '300x200', '32x32']) expect(urls.join(' '), bad).not.toContain(bad)
    expect(images.result.images[0].width).toBeGreaterThan(300) // a real, rendered size

    // By tab id, and the extension's own pages stay off limits
    const tabs = (await rpc({ path: 'tabs.query', args: [{}] })).result as { id: number; url: string }[]
    const own = tabs.find(t => t.url.startsWith('chrome-extension://'))!
    expect((await rpc({ path: 'ext.content', args: [own.id] })).ok).toBe(false)
    // captureVisibleTab: our guard lets a normal page through (Chrome then wants <all_urls>, which this test build lacks) ...
    expect((await rpc({ path: 'tabs.captureVisibleTab' })).error).not.toContain('Refused')
    // ... and refuses when the extension's own page is what is on screen
    await probe.bringToFront()
    expect((await rpc({ path: 'tabs.captureVisibleTab' })).error).toContain('Refused')

    // The log shows what was read, without the query string
    const logFile = join(state, 'bridge.log')
    const audit = readFileSync(logFile, 'utf8').trim().split('\n').map(l => JSON.parse(l))
    expect(audit.find(e => e.path === 'ext.content' && e.outcome === 'ok')).toMatchObject({ client: 'e2e', target: `http://127.0.0.1:${port}/pages/article.html` })
    expect(audit.find(e => e.path === 'ext.content' && e.outcome === 'refused')).toMatchObject({ target: `http://127.0.0.1:${port}/pages/article.html` })
    expect(readFileSync(logFile, 'utf8')).not.toContain('SECRET')
    const inBrowser = await probe.evaluate(async () => (await chrome.storage.local.get('bridgeLog')).bridgeLog as { path: string; target?: string }[])
    expect(inBrowser.find(e => e.path === 'ext.images')?.target).toBe(`http://127.0.0.1:${port}/pages/article.html`)
    expect(JSON.stringify(inBrowser)).not.toContain('SECRET')
  }
})
