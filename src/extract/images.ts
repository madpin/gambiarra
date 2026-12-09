/**
 * Relevant images of a page: the ones that belong to the content, not the logos, icons,
 * avatars, ads, tracking pixels and thumbnails of other stories around it.
 *
 * Runs in the page and needs real layout for best results (rendered sizes), but degrades
 * to width/height attributes without it, so the rules are unit tested with jsdom.
 */
export type ImageOptions = { limit?: number; minSize?: number }
export type PageImage = {
  url: string
  alt: string
  caption: string
  width: number
  height: number
  /** Inside the page's main article area */
  inArticle: boolean
  hero: boolean
  score: number
}
export type ImagesResult = {
  title: string
  url: string
  images: PageImage[]
  /** What was left out, and why: so a surprising result can be understood */
  skipped: Record<string, number>
}

const CHROME_TAGS = 'header,nav,footer,aside,[role="navigation"],[role="banner"],[role="complementary"],[role="contentinfo"],[role="dialog"],dialog'
const JUNK_NAME = /(^|[^a-z])(ads?|advert\w*|sponsor\w*|promo\w*|banner|cookie\w*|consent|popup|modal|newsletter|social|share|avatar\w*|gravatar|logo\w*|icons?|sprite\w*|emoji\w*|badge\w*|pixel|spacer|tracking|beacon|doubleclick|adservice|related|recommend\w*|comment\w*|widget|thumb(nail)?s?-?(small|mini)?)([^a-z]|$)/i
const JUNK_SRC = /(1x1|pixel|spacer|blank|transparent|placeholder|loading|spinner|doubleclick|googlesyndication|adservice|\/ads?\/|gravatar|\/emoji\/|\/icons?\/|sprite|logo)/i
const ARTICLE_ROOTS = 'article,main,[role="main"],#content,#main-content,.post-content,.entry-content,.article-body,.article-content,.story-body'

const pixel = (img: Element, attr: string) => {
  const v = Number.parseInt(img.getAttribute(attr) ?? '', 10)
  return Number.isFinite(v) ? v : 0
}

/** The widest candidate of a srcset */
function bestOfSrcset(srcset: string | null): string | undefined {
  if (!srcset) return undefined
  let best: { url: string; w: number } | undefined
  for (const part of srcset.split(/,\s+(?=\S)/)) {
    const [url, descriptor = '1x'] = part.trim().split(/\s+/)
    const w = descriptor.endsWith('w') ? Number.parseFloat(descriptor) : Number.parseFloat(descriptor) * 1000
    if (url && (!best || w > best.w)) best = { url, w: Number.isFinite(w) ? w : 0 }
  }
  return best?.url
}

function sourceOf(img: HTMLImageElement): string | undefined {
  const picture = img.closest('picture')
  const fromPicture = picture ? [...picture.querySelectorAll('source')].map(s => bestOfSrcset(s.getAttribute('srcset'))).find(Boolean) : undefined
  return (
    bestOfSrcset(img.getAttribute('srcset')) ||
    fromPicture ||
    // Lazy loaders keep the real address elsewhere until you scroll
    img.getAttribute('data-src') || img.getAttribute('data-lazy-src') || img.getAttribute('data-original') ||
    bestOfSrcset(img.getAttribute('data-srcset')) ||
    img.currentSrc ||
    img.getAttribute('src') ||
    undefined
  )
}

function visible(el: Element) {
  const view = el.ownerDocument.defaultView
  for (let node: Element | null = el, i = 0; node && i < 6; node = node.parentElement, i++) {
    const style = view?.getComputedStyle(node)
    if (style && (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0)) return false
  }
  return true
}

export function extractImages(doc: Document, options: ImageOptions = {}): ImagesResult {
  const limit = Math.max(1, Math.min(options.limit ?? 10, 50))
  const minSize = Math.max(16, options.minSize ?? 150)
  const base = doc.baseURI
  const skipped: Record<string, number> = {}
  const skip = (why: string) => void (skipped[why] = (skipped[why] ?? 0) + 1)

  const root = [...doc.querySelectorAll(ARTICLE_ROOTS)].sort((a, b) => (b.textContent?.length ?? 0) - (a.textContent?.length ?? 0))[0]
  const og = doc.querySelector('meta[property="og:image"],meta[name="twitter:image"]')?.getAttribute('content')
  const ogUrl = og ? new URL(og, base).href : undefined
  const found = new Map<string, PageImage>()

  for (const img of doc.querySelectorAll('img')) {
    const raw = sourceOf(img)
    if (!raw) { skip('no address'); continue }
    let url: string
    try { url = new URL(raw, base).href } catch { skip('no address'); continue }
    if (url.startsWith('data:')) { if (url.length < 5000) { skip('inline placeholder'); continue } }
    else if (!/^https?:/.test(url)) { skip('not a web image'); continue }
    if (/\.svg(\?|$)/i.test(url)) { skip('svg (icons and logos)'); continue }

    // Rendered size says what the reader sees; fall back to attributes, then the file's own size
    const rect = img.getBoundingClientRect()
    const width = Math.round(rect.width) || pixel(img, 'width') || img.naturalWidth || 0
    const height = Math.round(rect.height) || pixel(img, 'height') || img.naturalHeight || 0
    const knownSize = width > 0 && height > 0
    if (knownSize && Math.min(width, height) < minSize) { skip('too small'); continue }
    if (knownSize && (width / height > 4.5 || height / width > 4.5)) { skip('banner shape'); continue }
    if (!visible(img)) { skip('hidden'); continue }

    const alt = (img.getAttribute('alt') ?? '').trim()
    const named = `${img.className} ${img.id} ${alt}`
    let junk = JUNK_NAME.test(named) || JUNK_SRC.test(url)
    for (let n: Element | null = img.parentElement, i = 0; n && i < 3 && !junk; n = n.parentElement, i++) junk = JUNK_NAME.test(`${n.className} ${n.id}`)
    const figure = img.closest('figure')
    const inArticle = !!root && root !== doc.body && root.contains(img)
    // Inside a figure with a caption it is part of the story whatever its class says
    if (junk && !(figure?.querySelector('figcaption') && inArticle)) { skip('logo, icon, avatar or ad'); continue }
    if (img.closest(CHROME_TAGS) && !inArticle) { skip('page chrome (header, menu, sidebar, footer)'); continue }

    const caption = (figure?.querySelector('figcaption')?.textContent ?? '').replace(/\s+/g, ' ').trim()
    const hero = !!ogUrl && url.split('?')[0] === ogUrl.split('?')[0]
    let score = Math.log2(Math.max(1, width * height) / 10_000)
    if (!knownSize) score -= 1
    if (inArticle) score += 3
    if (figure) score += 1
    if (caption) score += 2
    if (alt.length > 8) score += 1
    if (hero) score += 3
    const key = url.split('?')[0]
    const existing = found.get(key)
    if (!existing || existing.score < score) found.set(key, { url, alt, caption, width, height, inArticle, hero, score: Math.round(score * 10) / 10 })
  }

  // The page's declared main image, even if it is not shown in the text (many news sites)
  if (ogUrl && ![...found.keys()].includes(ogUrl.split('?')[0]) && !JUNK_SRC.test(ogUrl)) {
    found.set(ogUrl.split('?')[0], { url: ogUrl, alt: '', caption: '', width: 0, height: 0, inArticle: false, hero: true, score: 4 })
  }

  const images = [...found.values()].sort((a, b) => b.score - a.score).slice(0, limit)
  if (found.size > limit) skipped['over the limit'] = found.size - limit
  return { title: doc.title, url: doc.location?.href ?? doc.URL, images, skipped }
}
