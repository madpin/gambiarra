/**
 * Main-content extraction: the article, without ads, navigation, cookie banners or comments.
 * Mozilla's Readability finds the content; this turns it into Markdown or plain text.
 *
 * Runs inside the page (bundled into extract.js and injected on demand), but takes a
 * Document, so it is unit tested with jsdom.
 */
import { Readability } from '@mozilla/readability'

export type ContentOptions = {
  format?: 'markdown' | 'text'
  maxChars?: number
  images?: boolean
  /** Only the part under the first heading whose text contains this (any case), up to the next heading of the same or a higher level */
  section?: string
  /** Start at this character of the text (with `maxChars`, to read a long page in parts) */
  offset?: number
}
export type Heading = { level: number; text: string }
export type ContentResult = {
  title: string
  url: string
  byline: string | null
  siteName: string | null
  lang: string | null
  publishedTime: string | null
  excerpt: string | null
  /** false: no clear article was found, this is the best guess from the page's main area */
  article: boolean
  format: 'markdown' | 'text'
  words: number
  chars: number
  truncated: boolean
  /** Where this part starts and ends in the whole text (or the section), and how long that is; `next` is the offset of the rest */
  offset: number
  end: number
  total: number
  next: number | null
  /** The headings of what was read (of the whole article, also when a section was asked for), to pick a section from */
  outline: Heading[]
  /** The section asked for: the heading that matched, or found: false (then content is empty) */
  section?: { query: string; found: boolean; heading?: string }
  content: string
}

const OUTLINE_LIMIT = 150
const HEADING = 'h1,h2,h3,h4,h5,h6'
const headingText = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim()

/** The headings of a content root, in order */
export function outlineOf(root: Element): Heading[] {
  return [...root.querySelectorAll(HEADING)]
    .map(h => ({ level: Number(h.tagName[1]), text: headingText(h).slice(0, 200) }))
    .filter(h => h.text)
    .slice(0, OUTLINE_LIMIT)
}

/**
 * The part of a root under the first heading that contains `query` (any case), up to the next heading of the same or a
 * higher level, wherever the headings sit in the tree (Readability wraps them in divs). The heading itself is kept.
 */
export function sectionOf(root: Element, query: string): { root: Element; heading: string } | undefined {
  const needle = query.trim().toLowerCase()
  if (!needle) return undefined
  const headings = [...root.querySelectorAll(HEADING)]
  const start = headings.findIndex(h => headingText(h).toLowerCase().includes(needle))
  if (start < 0) return undefined
  const heading = headings[start]
  const level = Number(heading.tagName[1])
  const stop = headings.slice(start + 1).find(h => Number(h.tagName[1]) <= level)
  const doc = root.ownerDocument
  const range = doc.createRange()
  range.setStartBefore(heading)
  if (stop) range.setEndBefore(stop)
  else range.setEndAfter(root.lastChild ?? heading)
  const holder = doc.createElement('div')
  holder.append(range.cloneContents())
  return { root: holder, heading: headingText(heading) }
}

/** Things that are never content, even on a page Readability gives up on */
const NOISE =
  'script,style,noscript,template,iframe,object,embed,svg,canvas,form,button,select,input,textarea,nav,aside,footer,header,dialog,' +
  '[aria-hidden="true"],[hidden],[role="navigation"],[role="banner"],[role="complementary"],[role="contentinfo"],[role="dialog"],' +
  'ins.adsbygoogle,[data-ad],[data-ad-slot],[id*="google_ads"],[class~="ad"],[class~="ads"],[class*="advert"],[id*="advert"],[class*="sponsor"],' +
  '[class*="cookie"],[id*="cookie"],[class*="consent"],[id*="consent"],[class*="newsletter"],[class*="paywall-overlay"],[class*="share-"],[class*="social"]'

const BLOCK = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'FIGURE', 'FIGCAPTION', 'DETAILS', 'SUMMARY'])
const squeeze = (s: string) => s.replace(/[ \t\r\f\v]+/g, ' ').replace(/ ?\n ?/g, '\n')

function absolute(href: string | null, base: string) {
  if (!href) return ''
  try {
    return new URL(href, base).href
  } catch {
    return ''
  }
}

/** DOM → Markdown (or, with `plain`, text without any markup). Deliberately small. */
export function toMarkdown(root: Node, base: string, { plain = false, images = false } = {}): string {
  const out: string[] = []
  const push = (s: string) => out.push(s)
  const blockBreak = () => {
    const last = out.at(-1) ?? ''
    if (out.length && !last.endsWith('\n\n')) push(last.endsWith('\n') ? '\n' : '\n\n')
  }

  const lineBreak = () => {
    if (out.length && !(out.at(-1) ?? '').endsWith('\n')) push('\n')
  }

  const walk = (node: Node, ctx: { list?: 'ul' | 'ol'; index?: number; depth: number; pre?: boolean }) => {
    if (node.nodeType === 3) {
      const text = node.textContent ?? ''
      push(ctx.pre ? text : squeeze(text.replace(/\n+/g, ' ')))
      return
    }
    if (node.nodeType !== 1) return
    const el = node as Element
    const tag = el.tagName
    const kids = (c = ctx) => el.childNodes.forEach(n => walk(n, c))

    switch (tag) {
      case 'H1': case 'H2': case 'H3': case 'H4': case 'H5': case 'H6':
        blockBreak()
        if (!plain) push('#'.repeat(Number(tag[1])) + ' ')
        kids()
        blockBreak()
        return
      case 'BR':
        push('\n')
        return
      case 'HR':
        blockBreak()
        if (!plain) push('---')
        blockBreak()
        return
      case 'UL': case 'OL': {
        if (ctx.depth > 0) lineBreak()
        else blockBreak()
        let i = 0
        el.childNodes.forEach(n => {
          if ((n as Element).tagName === 'LI') walk(n, { list: tag === 'OL' ? 'ol' : 'ul', index: ++i, depth: ctx.depth + 1 })
        })
        if (ctx.depth === 0) blockBreak()
        return
      }
      case 'LI': {
        const indent = '  '.repeat(Math.max(0, ctx.depth - 1))
        lineBreak()
        push(`${indent}${plain ? '- ' : ctx.list === 'ol' ? `${ctx.index}. ` : '- '}`)
        kids({ ...ctx })
        lineBreak()
        return
      }
      case 'A': {
        const href = absolute(el.getAttribute('href'), base)
        if (plain || !href || href.startsWith('javascript:') || href.endsWith('#')) return kids()
        push('[')
        kids()
        push(`](${href})`)
        return
      }
      case 'STRONG': case 'B':
        if (!plain) push('**')
        kids()
        if (!plain) push('**')
        return
      case 'EM': case 'I':
        if (!plain) push('_')
        kids()
        if (!plain) push('_')
        return
      case 'CODE':
        if (ctx.pre || plain) return kids()
        push('`')
        kids()
        push('`')
        return
      case 'PRE':
        blockBreak()
        if (!plain) push('```\n')
        kids({ ...ctx, pre: true })
        if (!plain) push('\n```')
        blockBreak()
        return
      case 'BLOCKQUOTE': {
        const inner = toMarkdown(el, base, { plain, images })
        blockBreak()
        push(plain ? inner : inner.split('\n').map(l => `> ${l}`).join('\n'))
        blockBreak()
        return
      }
      case 'IMG': {
        if (!images || plain) return
        const src = absolute(el.getAttribute('src') || el.getAttribute('data-src'), base)
        if (src.startsWith('http')) push(`![${(el.getAttribute('alt') ?? '').replace(/[[\]]/g, '')}](${src})`)
        return
      }
      case 'TABLE': {
        blockBreak()
        const rows = [...el.querySelectorAll('tr')].map(tr => [...tr.children].map(c => squeeze((c.textContent ?? '').trim().replace(/\s+/g, ' ')).replace(/\|/g, '\\|')))
        rows.forEach((cells, i) => {
          push(plain ? cells.join('\t') : `| ${cells.join(' | ')} |`)
          push('\n')
          if (!plain && i === 0 && rows.length > 1) push(`| ${cells.map(() => '---').join(' | ')} |\n`)
        })
        blockBreak()
        return
      }
      default:
        if (BLOCK.has(tag)) {
          blockBreak()
          kids()
          blockBreak()
        } else kids()
    }
  }

  // The root is a container (body, main, a blockquote): its children are the content
  root.childNodes.forEach(n => walk(n, { depth: 0 }))
  return out
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const meta = (doc: Document, ...names: string[]) => {
  for (const name of names) {
    const v = doc.querySelector(`meta[property="${name}"],meta[name="${name}"]`)?.getAttribute('content')?.trim()
    if (v) return v
  }
  return null
}

/** The best guess when Readability finds no article: the page's main area, minus noise */
function fallbackRoot(doc: Document): Element {
  const clone = doc.body.cloneNode(true) as HTMLElement
  const main = clone.querySelector('main,[role="main"],article') ?? clone
  main.querySelectorAll(NOISE).forEach(n => n.remove())
  return main
}

export function extractContent(doc: Document, options: ContentOptions = {}): ContentResult {
  const format = options.format === 'text' ? 'text' : 'markdown'
  const maxChars = Math.max(500, Math.min(options.maxChars ?? 20_000, 200_000))
  const url = doc.location?.href ?? doc.URL

  // Readability edits the document it is given
  const copy = doc.cloneNode(true) as Document
  copy.querySelectorAll('script,style,noscript,iframe,ins.adsbygoogle,[data-ad],[data-ad-slot]').forEach(n => n.remove())
  const parsed = new Readability(copy, { keepClasses: false, charThreshold: 200 }).parse()

  let root: Element
  let article = false
  if (parsed?.content && (parsed.textContent ?? '').trim().length > 200) {
    article = true
    const holder = doc.implementation.createHTMLDocument('')
    holder.body.innerHTML = parsed.content
    holder.body.querySelectorAll(NOISE).forEach(n => n.remove())
    root = holder.body
  } else {
    root = fallbackRoot(doc)
  }

  const outline = outlineOf(root)
  let section: ContentResult['section']
  if (typeof options.section === 'string' && options.section.trim()) {
    const query = options.section.trim().slice(0, 200)
    const part = sectionOf(root, query)
    section = part ? { query, found: true, heading: part.heading } : { query, found: false }
    if (part) root = part.root
  }
  const whole = section && !section.found ? '' : toMarkdown(root, url, { plain: format === 'text', images: !!options.images })

  // One part of the text: from `offset`, at most maxChars, cut at a space when there is one in its last fifth. `end` is
  // exactly where the part stops in the whole, so the next part (from `end`) neither skips nor repeats anything.
  const total = whole.length
  const offset = Math.min(total, Math.max(0, Math.floor(Number(options.offset) || 0)))
  let end = Math.min(total, offset + maxChars)
  if (end < total) {
    const space = whole.lastIndexOf(' ', end)
    const newline = whole.lastIndexOf('\n', end)
    const at = Math.max(space, newline)
    if (at > offset + maxChars * 0.8) end = at
  }
  let body = whole.slice(offset, end)
  const truncated = end < total
  if (truncated) body = body.replace(/\s+$/, '') + '…'
  if (offset > 0 && body) body = '…' + body.replace(/^\s+/, '')

  return {
    title: (parsed?.title || doc.title || '').trim(),
    url,
    byline: parsed?.byline?.trim() || meta(doc, 'author', 'article:author'),
    siteName: parsed?.siteName || meta(doc, 'og:site_name'),
    lang: parsed?.lang || doc.documentElement.lang || null,
    publishedTime: parsed?.publishedTime || meta(doc, 'article:published_time', 'date'),
    excerpt: parsed?.excerpt?.trim() || meta(doc, 'og:description', 'description'),
    article,
    format,
    words: whole.split(/\s+/).filter(Boolean).length,
    chars: body.length,
    truncated,
    offset,
    end,
    total,
    next: truncated ? end : null,
    outline,
    ...(section ? { section } : {}),
    content: body,
  }
}
