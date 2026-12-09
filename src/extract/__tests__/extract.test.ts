// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'
import { extractContent, toMarkdown } from '../content'
import { extractImages } from '../images'
import { snapshotPage } from '../snapshot'

const fixture = readFileSync(join(process.cwd(), 'test/e2e/pages/article.html'), 'utf8')
const page = (html = fixture, url = 'http://news.test/tide') => new JSDOM(html, { url }).window.document

describe('extractContent', () => {
  const r = extractContent(page())
  it('finds the article and its facts', () => {
    expect(r.article).toBe(true)
    expect(r.title).toContain('Great Tide Report')
    expect(r.byline).toContain('Ada Writer')
    expect(r.siteName).toBe('Daily Local')
    expect(r.lang).toBe('en')
    expect(r.words).toBeGreaterThan(80)
  })
  it('keeps the content as Markdown', () => {
    expect(r.content).toContain('highest tide in a decade')
    expect(r.content).toMatch(/^## What happens next/m)
    expect(r.content).toMatch(/^- Collect sandbags/m)
  })
  it('drops ads, menus, cookie banners, sidebars and footers', () => {
    for (const noise of ['We use cookies', 'Buy one get one', 'Sport', 'Related stories', 'Other story', '© Daily Local', 'Accept all'])
      expect(r.content, noise).not.toContain(noise)
  })
  it('can give plain text, with links as text and images on request', () => {
    const doc = page('<article><h1>T</h1><p>' + 'word '.repeat(80) + '<a href="/x">a link</a> and <strong>bold</strong></p><img src="/i.png" alt="pic"></article>')
    const text = extractContent(doc, { format: 'text' }).content
    expect(text).toContain('a link and bold')
    expect(text).not.toMatch(/[[\]*#]/)
    expect(extractContent(doc, { images: true }).content).toContain('![pic](http://news.test/i.png)')
    expect(extractContent(doc).content).toContain('[a link](http://news.test/x)')
  })
  it('truncates, and says so', () => {
    const doc = page('<article><h1>T</h1>' + '<p>' + 'sentence here. '.repeat(300) + '</p></article>')
    const t = extractContent(doc, { maxChars: 600 })
    expect(t.truncated).toBe(true)
    expect(t.chars).toBeLessThanOrEqual(602)
    expect(t.content.endsWith('…')).toBe(true)
  })
  it('still returns something for pages without an article', () => {
    const r2 = extractContent(page('<html><body><nav>Menu</nav><div>Hello there. <b>Short</b> page.</div></body></html>'))
    expect(r2.article).toBe(false)
    expect(r2.content).toContain('Hello there')
    expect(r2.content).not.toContain('Menu')
  })
})

describe('reading a long page in parts', () => {
  const guide = page(readFileSync(join(process.cwd(), 'test/e2e/pages/long-article.html'), 'utf8'), 'http://guide.test/tides')
  it('lists the headings, to pick a section from', () => {
    const r = extractContent(guide)
    expect(r.outline.map(h => h.text)).toEqual(expect.arrayContaining(['Getting started', 'Finding a gauge', 'Reading the table', 'When the water comes higher', 'Questions people ask']))
    expect(r.outline.find(h => h.text === 'Finding a gauge')!.level).toBeGreaterThan(r.outline.find(h => h.text === 'Getting started')!.level)
    expect(r).toMatchObject({ offset: 0, truncated: false, next: null })
    expect(r.end).toBe(r.total)
  })
  it('gives only the section asked for, with its subsections, up to the next heading of its level', () => {
    const r = extractContent(guide, { section: 'GETTING' })
    expect(r.section).toEqual({ query: 'GETTING', found: true, heading: 'Getting started' })
    expect(r.content).toMatch(/^#+ Getting started/)
    expect(r.content).toContain('nearest gauge')
    expect(r.content).toContain('Finding a gauge')
    expect(r.content).toContain('Spring tides come two days')
    expect(r.content).not.toContain('storm surge')
    expect(r.content).not.toContain('This guide explains')
    // The outline is still the whole article's
    expect(r.outline.some(h => h.text === 'Questions people ask')).toBe(true)
  })
  it('a subsection stops at the next one of its level; the last section runs to the end', () => {
    const sub = extractContent(guide, { section: 'finding a gauge', format: 'text' }).content
    expect(sub).toContain('harbour office')
    expect(sub).not.toContain('Each line of the table')
    const last = extractContent(guide, { section: 'questions' }).content
    expect(last).toContain('fifty minutes a day')
    expect(last).not.toContain('Tide Guides')
  })
  it('says when no heading matches, and gives no text', () => {
    const r = extractContent(guide, { section: 'nothing like this' })
    expect(r.section).toEqual({ query: 'nothing like this', found: false })
    expect(r.content).toBe('')
    expect(r.outline.length).toBeGreaterThan(3)
  })
  it('reads in parts from an offset, without skipping or repeating a character', () => {
    const whole = extractContent(guide, { format: 'text', maxChars: 200_000 }).content
    const parts: string[] = []
    let offset = 0
    for (let i = 0; i < 20; i++) {
      const r = extractContent(guide, { format: 'text', maxChars: 500, offset })
      expect(r.total).toBe(whole.length)
      expect(r.offset).toBe(offset)
      expect(r.end - r.offset).toBeLessThanOrEqual(500)
      parts.push(whole.slice(r.offset, r.end))
      if (r.next === null) {
        expect(r.truncated).toBe(false)
        break
      }
      expect(r.truncated).toBe(true)
      expect(r.content.endsWith('…')).toBe(true)
      offset = r.next
    }
    expect(parts.length).toBeGreaterThan(1)
    expect(parts.join('')).toBe(whole)
    expect(extractContent(guide, { format: 'text', offset: 99_999 })).toMatchObject({ content: '', next: null })
  })
  it('combines a section with an offset', () => {
    const r = extractContent(guide, { section: 'getting started', offset: 20, format: 'text' })
    expect(r.offset).toBe(20)
    expect(r.content.startsWith('…')).toBe(true)
    expect(r.content).toContain('Spring tides')
  })
})

describe('toMarkdown', () => {
  it('handles tables, quotes, code and ordered lists', () => {
    const holder = document.implementation.createHTMLDocument('').body
    holder.innerHTML = '<blockquote>Quote</blockquote><pre><code>a\nb</code></pre><ol><li>x</li><li>y</li></ol><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>'
    const md = toMarkdown(holder, 'http://x.test/')
    expect(md).toContain('> Quote')
    expect(md).toContain('```\na\nb\n```')
    expect(md).toMatch(/1\. x\n2\. y/)
    expect(md).toContain('| A | B |\n| --- | --- |\n| 1 | 2 |')
  })
})

describe('extractImages (attributes only: jsdom has no layout; the browser test covers rendered sizes)', () => {
  const r = extractImages(page())
  const urls = r.images.map(i => i.url)
  it('returns the story images first, hero first, with their captions', () => {
    expect(urls[0]).toBe('http://news.test/img/1200x630.png')
    expect(urls[0]).toBeDefined()
    expect(r.images[0].hero).toBe(true)
    expect(urls).toContain('http://news.test/img/700x400.png')
    const chart = r.images.find(i => i.url.endsWith('700x400.png'))!
    expect(chart).toMatchObject({ caption: 'Tide heights over a week.', alt: 'Chart of tide heights over a week', inArticle: true })
  })
  it('picks the widest file of a srcset', () => {
    expect(urls.filter(u => u.includes('600x315'))).toEqual([])
  })
  it('leaves out logos, ads, pixels, avatars, thumbnails of other stories and footer icons', () => {
    for (const bad of ['200x60', '728x90', '1x1', '80x80', '300x200', '32x32']) expect(urls.join(' '), bad).not.toContain(bad)
    expect(r.images).toHaveLength(2)
  })
  it('explains what it skipped', () => {
    expect(Object.keys(r.skipped).length).toBeGreaterThanOrEqual(2)
    expect(JSON.stringify(r.skipped)).toContain('too small')
  })
  it('handles lazy loading, relative urls and svg', () => {
    const doc = page('<article><p>' + 'x '.repeat(200) + '</p><img data-src="/lazy.jpg" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="500" height="300" alt="Lazy loaded photo"><img src="/logo.svg" width="300" height="300"></article>')
    const out = extractImages(doc)
    expect(out.images.map(i => i.url)).toEqual(['http://news.test/lazy.jpg'])
  })
  it('respects the limit', () => {
    const many = Array.from({ length: 8 }, (_, i) => `<img src="/p${i}.jpg" width="400" height="300" alt="Photo ${i} of the series">`).join('')
    expect(extractImages(page(`<article><p>${'x '.repeat(100)}</p>${many}</article>`), { limit: 3 }).images).toHaveLength(3)
  })
})

describe('snapshotPage', () => {
  const html = `<html lang="en"><head><title>Sign in · Acme</title><meta name="description" content="Log in to Acme"></head><body>
    <header><nav><a href="/home">Home</a><a href="/pricing">Pricing</a></nav></header>
    <main>
      <h1>Welcome back</h1><h2>Sign in</h2><h2 hidden>Secret heading</h2>
      <form id="login" method="POST" action="/session?token=abc123">
        <input type="hidden" name="csrf" value="TOKEN-SHOULD-NOT-APPEAR">
        <label for="email">Email address</label><input id="email" name="email" type="email" value="me@secret.test" required placeholder="you@example.com">
        <label>Password <input name="pw" type="password" value="hunter2"></label>
        <label><input type="checkbox" name="remember" checked> Remember me</label>
        <select name="lang" aria-label="Language"><option>English</option><option>Português</option></select>
        <button type="submit">Sign in</button><input type="submit" value="Sign in with SSO">
      </form>
      <input type="search" name="q" aria-label="Search the site"><button>Go</button>
      <button style="display:none">Invisible</button>
      <a href="https://other.test/x?y=1">Elsewhere</a><a href="/home">Home again</a><a href="mailto:a@b.c">Mail</a>
      <table></table><img src="/a.png"><iframe src="/f"></iframe>
    </main><footer>© Acme</footer></body></html>`
  const r = snapshotPage(page(html, 'http://acme.test/login?next=%2Fprivate'))

  it('outlines the page: title, language, description, headings, landmarks', () => {
    expect(r).toMatchObject({ title: 'Sign in · Acme', lang: 'en', description: 'Log in to Acme', url: 'http://acme.test/login?next=%2Fprivate' })
    expect(r.headings).toEqual([{ level: 1, text: 'Welcome back' }, { level: 2, text: 'Sign in' }])
    expect(r.landmarks).toEqual(expect.arrayContaining(['banner', 'navigation', 'main', 'contentinfo']))
  })
  it('lists the form with its labelled fields and buttons', () => {
    expect(r.forms).toHaveLength(1)
    const [form] = r.forms
    expect(form).toMatchObject({ method: 'post', action: 'http://acme.test/session', buttons: ['Sign in', 'Sign in with SSO'] })
    expect(form.fields).toEqual([
      { type: 'email', name: 'email', label: 'Email address', placeholder: 'you@example.com', required: true },
      { type: 'password', name: 'pw', label: 'Password' },
      { type: 'checkbox', name: 'remember', label: 'Remember me', checked: true },
      { type: 'select', name: 'lang', label: 'Language', options: ['English', 'Português'] },
    ])
  })
  it('never reports what is typed into a field, hidden fields, or the query of a form address', () => {
    const text = JSON.stringify(r)
    for (const secret of ['hunter2', 'me@secret.test', 'TOKEN-SHOULD-NOT-APPEAR', 'csrf', 'abc123', 'Secret heading']) expect(text).not.toContain(secret)
  })
  it('does not let a field\'s content into its label, when the label wraps the field or points at one', () => {
    const doc = page(`<body><label>Notes <textarea name="n">PREFILLED-SECRET</textarea></label>
      <label>Pick <select name="s"><option>OPTION-SECRET</option></select></label>
      <span id="l">Describe <input value="TYPED-SECRET"></span><input name="d" aria-labelledby="l"></body>`)
    const snap = snapshotPage(doc)
    expect(snap.fields.find(f => f.name === 'n')).toMatchObject({ type: 'textarea', label: 'Notes' })
    expect(snap.fields.find(f => f.name === 's')).toMatchObject({ label: 'Pick', options: ['OPTION-SECRET'] })
    expect(snap.fields.find(f => f.name === 'd')?.label).toBe('Describe')
    const text = JSON.stringify(snap.fields.map(({ options: _o, ...f }) => f))
    for (const secret of ['PREFILLED-SECRET', 'TYPED-SECRET']) expect(text).not.toContain(secret)
  })
  it('lists fields and buttons outside forms, and leaves out what is not shown', () => {
    expect(r.fields).toEqual([{ type: 'search', name: 'q', label: 'Search the site' }])
    expect(r.buttons).toEqual(['Go'])
  })
  it('lists web links once each, with counts of the rest', () => {
    expect(r.links.items.map(l => l.href)).toEqual(['http://acme.test/home', 'http://acme.test/pricing', 'https://other.test/x?y=1'])
    expect(r.counts).toMatchObject({ images: 1, tables: 1, iframes: 1 })
  })
  it('says what it cut', () => {
    const many = `<body>${Array.from({ length: 70 }, (_, i) => `<h2>Heading ${i}</h2><a href="/p${i}">Link ${i}</a>`).join('')}</body>`
    const small = snapshotPage(page(many), { maxHeadings: 5, maxLinks: 3 })
    expect(small.headings).toHaveLength(5)
    expect(small.links.items).toHaveLength(3)
    expect(small.truncated).toMatchObject({ headings: 65, links: 67 })
    expect(small.links.total).toBe(70)
  })
})
