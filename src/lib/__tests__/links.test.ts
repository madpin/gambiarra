import { describe, expect, it } from 'vitest'
import { formatLink, normalizeLinkFormat, richLink } from '../links'

const page = { title: 'A [nice] page', url: 'https://a.com/p?id=3&utm_source=x' }

describe('formatLink', () => {
  it('copies a plain link, with or without the tracking removed', () => {
    expect(formatLink(page, { stripTracking: true, format: 'url' })).toBe('https://a.com/p?id=3')
    expect(formatLink(page, { stripTracking: false, format: 'url' })).toBe(page.url)
  })
  it('writes a Markdown link whose title cannot break it', () => {
    expect(formatLink(page, { stripTracking: true, format: 'markdown' })).toBe('[A nice page](https://a.com/p?id=3)')
    expect(formatLink({ title: 'x', url: 'https://a.com/(1)' }, { stripTracking: true, format: 'markdown' })).toBe('[x](https://a.com/(1%29)')
  })
  it('writes the title and the link on one line', () => {
    expect(formatLink({ title: 'Hello\n  world', url: 'https://a.com/' }, { stripTracking: true, format: 'text' })).toBe('Hello world — https://a.com/')
  })
  it('falls back to the address when the page has no title', () => {
    expect(formatLink({ url: 'https://a.com/' }, { stripTracking: true, format: 'markdown' })).toBe('[https://a.com/](https://a.com/)')
    expect(formatLink({ title: '  ', url: 'https://a.com/' }, { stripTracking: true, format: 'text' })).toBe('https://a.com/')
  })
})

describe('normalizeLinkFormat', () => {
  it('accepts the known formats and falls back to a plain link', () => {
    expect(normalizeLinkFormat('text')).toBe('text')
    expect(normalizeLinkFormat('markdown')).toBe('markdown')
    expect(normalizeLinkFormat('html')).toBe('url')
    expect(normalizeLinkFormat(undefined)).toBe('url')
  })
})

describe('richLink', () => {
  it('links the title in HTML, escaped, and falls back to "title — link" as text', () => {
    expect(richLink({ title: 'A <b> & "c"', url: 'https://a.com/?utm_source=x&q="1"' }, { stripTracking: true })).toEqual({
      html: '<a href="https://a.com/?q=%221%22">A &lt;b&gt; &amp; &quot;c&quot;</a>',
      text: 'A <b> & "c" — https://a.com/?q=%221%22',
    })
    expect(richLink({ title: '', url: 'https://a.com/' }, { stripTracking: false }).text).toBe('https://a.com/')
  })
})
