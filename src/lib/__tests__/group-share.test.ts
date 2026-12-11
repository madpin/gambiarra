import { describe, expect, it } from 'vitest'
import { MAILTO_LIMIT, MAX_SHARED_TABS, SHARE_PAGE, composeEmail, decodeShared, describeSites, encodeShared, findShareCode, parseRecipients, readPasted, shareLink, shareMessage, shareableGroup } from '../group-share'

/** Compresses any JSON the way a share link does, to test what a hostile link can carry */
async function codeOf(value: unknown) {
  const stream = new Blob([JSON.stringify(value)]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const group = shareableGroup({
  title: 'Trip',
  color: 'blue',
  tabs: [
    { url: 'https://maps.example.com/lisbon?utm_source=x', title: 'Lisbon — Maps' },
    { url: 'https://maps.example.com/lisbon', title: 'again' },
    { url: 'chrome://settings', title: 'Settings' },
    { pendingUrl: 'https://www.hotels.example.com/a', title: '' },
  ],
})

describe('shareableGroup', () => {
  it('keeps web pages once, without tracking, and a known color', () => {
    expect(group).toEqual({ title: 'Trip', color: 'blue', tabs: [{ url: 'https://maps.example.com/lisbon', title: 'Lisbon — Maps' }, { url: 'https://www.hotels.example.com/a', title: '' }] })
    expect(shareableGroup({ color: 'rainbow', tabs: [] }).color).toBe('grey')
  })
  it('caps the number of tabs', () => {
    const many = Array.from({ length: MAX_SHARED_TABS + 20 }, (_, i) => ({ url: `https://a.com/${i}` }))
    expect(shareableGroup({ tabs: many }).tabs).toHaveLength(MAX_SHARED_TABS)
  })
})

describe('encode and decode', () => {
  it('round-trips through a link, found anywhere in a pasted message', async () => {
    const link = shareLink(await encodeShared(group))
    expect(link.startsWith(`${SHARE_PAGE}#share=v1.`)).toBe(true)
    expect(await decodeShared(findShareCode(link)!)).toEqual(group)
    expect(await readPasted(`Hi!\n\nHere: ${link}\n\nCheers`)).toEqual(group)
  })
  it('keeps a hundred tabs in a link of reasonable size', async () => {
    const big = shareableGroup({ title: 'Docs', color: 'red', tabs: Array.from({ length: 100 }, (_, i) => ({ url: `https://docs.example.com/guide/section-${i}`, title: `Section ${i} of the guide` })) })
    const code = await encodeShared(big)
    expect(code.length).toBeLessThan(4000)
    expect((await decodeShared(code))?.tabs).toHaveLength(100)
  })
  it('drops what is not safe to open from a hand-made link', async () => {
    const code = await codeOf({ t: 'x'.repeat(500), c: 'evil', u: [['javascript:alert(1)'], ['file:///etc/passwd'], ['data:text/html,hi'], ['chrome://settings'], ['https://ok.example.com/', 42], 'nope', [7]] })
    const decoded = await decodeShared(code)
    expect(decoded?.tabs).toEqual([{ url: 'https://ok.example.com/', title: '' }])
    expect(decoded?.color).toBe('grey')
    expect(decoded?.title.length).toBe(200)
  })
  it('refuses what is not a share', async () => {
    expect(await decodeShared('')).toBeUndefined()
    expect(await decodeShared('not base64 at all!')).toBeUndefined()
    expect(await decodeShared('AAAA')).toBeUndefined()
    expect(await decodeShared(await codeOf([1, 2]))).toBeUndefined()
    expect(await decodeShared(await codeOf({ u: 'x' }))).toBeUndefined()
  })
  it('refuses a link that unpacks to too much', async () => {
    const code = await codeOf({ t: '', c: 'grey', u: [['https://a.com/' + 'a'.repeat(400_000)]] })
    expect(await decodeShared(code)).toBeUndefined()
  })
})

describe('readPasted', () => {
  it('takes any list of links when there is no share link', async () => {
    const pasted = await readPasted('1. Maps\n   https://maps.example.com/x.\n- [Hotel](https://hotel.example.com/b), and https://maps.example.com/x')
    expect(pasted?.tabs.map(t => t.url)).toEqual(['https://maps.example.com/x', 'https://hotel.example.com/b'])
  })
  it('falls back to the listed links when the share link was cut short', async () => {
    const link = shareLink(await encodeShared(group))
    const cut = shareMessage(group, link.slice(0, link.length - 8)).body
    expect((await readPasted(cut))?.tabs.map(t => t.url)).toEqual(group.tabs.map(t => t.url))
  })
  it('finds nothing in plain text', async () => {
    expect(await readPasted('no links here')).toBeUndefined()
  })
})

describe('parseRecipients', () => {
  it('reads one or several addresses, each once', () => {
    expect(parseRecipients('ana@example.com')).toEqual({ emails: ['ana@example.com'], invalid: [] })
    expect(parseRecipients('ana@example.com, Bo <bo@example.org>;\nANA@example.com  cy@example.net')).toEqual({ emails: ['ana@example.com', 'bo@example.org', 'cy@example.net'], invalid: [] })
  })
  it('says which are not addresses', () => {
    expect(parseRecipients('ana@example.com, bob').invalid).toEqual(['bob'])
    expect(parseRecipients('  ')).toEqual({ emails: [], invalid: [] })
  })
})

describe('messages', () => {
  it('lists the links and ends with the link that opens the group', () => {
    const m = shareMessage(group, 'LINK', { note: 'For Saturday' })
    expect(m.subject).toBe('Tab group: Trip (2 tabs)')
    expect(m.body).toContain('For Saturday')
    expect(m.body).toContain('1. Lisbon — Maps\n   https://maps.example.com/lisbon')
    expect(m.body).toContain('2. https://www.hotels.example.com/a')
    expect(m.body.trim().endsWith('LINK')).toBe(true)
  })
  it('emails everyone at once, within what mail apps accept', () => {
    const mail = composeEmail(group, 'https://x/#share=v1.abc', ['ana@example.com', 'bo@example.org'])
    expect(mail.complete).toBe(true)
    expect(mail.url.startsWith('mailto:ana%40example.com,bo%40example.org?subject=')).toBe(true)
    expect(decodeURIComponent(mail.url)).toContain('https://x/#share=v1.abc')
  })
  it('drops the titles, then asks to paste, when the email link would be too long', () => {
    const big = shareableGroup({ title: 'Big', color: 'red', tabs: Array.from({ length: 30 }, (_, i) => ({ url: `https://a.example.com/${i}`, title: `A rather long page title number ${i}` })) })
    const shorter = composeEmail(big, 'L', [], { limit: 2500 })
    expect(shorter.complete).toBe(true)
    expect(decodeURIComponent(shorter.url)).not.toContain('A rather long page title')
    const pasted = composeEmail(big, 'L'.repeat(3000), [])
    expect(pasted.complete).toBe(false)
    expect(pasted.url.length).toBeLessThanOrEqual(MAILTO_LIMIT)
    expect(pasted.message.body).toContain('A rather long page title number 29')
  })
})

describe('describeSites', () => {
  it('names the busiest sites first', () => {
    const g = shareableGroup({ tabs: ['https://a.com/1', 'https://b.com/', 'https://a.com/2', 'https://c.com/', 'https://www.d.com/'].map(url => ({ url })) })
    expect(describeSites(g)).toBe('a.com, b.com, c.com and 1 more')
  })
})
