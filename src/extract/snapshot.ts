/**
 * A compact outline of a page for an assistant: what it is called, how it is laid out (headings, landmarks), what
 * you can fill in or press (forms, buttons) and where it links. Much smaller than the page, and far cheaper and
 * safer than a screenshot or running script in it.
 *
 * It never reads a value: what is typed into a field, and the hidden fields forms carry (tokens), stay on the page.
 * Only the kind of field, its name, its label and (for a choice) the options are reported.
 *
 * Runs in the page; unit tested with jsdom.
 */
export type SnapshotOptions = { maxHeadings?: number; maxLinks?: number; maxButtons?: number; maxFields?: number }

export type SnapshotField = {
  type: string
  name?: string
  label?: string
  placeholder?: string
  required?: boolean
  /** A checkbox or radio: whether it is ticked (a state, not typed text) */
  checked?: boolean
  /** A choice: the texts it offers */
  options?: string[]
}

export type SnapshotResult = {
  title: string
  url: string
  lang: string
  description: string
  headings: { level: number; text: string }[]
  landmarks: string[]
  forms: { name?: string; method: string; action: string; fields: SnapshotField[]; buttons: string[] }[]
  /** Fields that are not inside a form (most web apps) */
  fields: SnapshotField[]
  buttons: string[]
  links: { total: number; items: { text: string; href: string }[] }
  counts: { images: number; tables: number; iframes: number; textChars: number }
  /** What was cut to keep the outline short, so a missing item is understood */
  truncated: Record<string, number>
}

const clip = (text: string | null | undefined, max: number) => {
  const t = (text ?? '').replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

const HIDDEN = '[hidden],[aria-hidden="true"],template,noscript,script,style,[inert]'

function hidden(el: Element): boolean {
  if (el.closest(HIDDEN)) return true
  try {
    const view = el.ownerDocument.defaultView
    for (let node: Element | null = el; node; node = node.parentElement) {
      const s = view?.getComputedStyle(node)
      if (s && (s.display === 'none' || s.visibility === 'hidden')) return true
    }
  } catch {
    // no layout available: the attribute checks above are what we have
  }
  return false
}

const LANDMARKS: Record<string, string> = { header: 'banner', nav: 'navigation', main: 'main', aside: 'complementary', footer: 'contentinfo', search: 'search' }

/** The words of an element, without anything a person can have typed or chosen inside it (a label can wrap its field) */
function plainText(el: Element | null | undefined): string {
  if (!el) return ''
  const copy = el.cloneNode(true) as Element
  for (const field of copy.querySelectorAll('input,textarea,select,option,button,[contenteditable]')) field.remove()
  return copy.textContent ?? ''
}

function labelOf(el: Element, doc: Document): string | undefined {
  const aria = el.getAttribute('aria-label')
  if (aria?.trim()) return clip(aria, 80)
  const by = el.getAttribute('aria-labelledby')
  if (by) {
    const text = by.split(/\s+/).map(id => plainText(doc.getElementById(id))).join(' ')
    if (text.trim()) return clip(text, 80)
  }
  const id = el.getAttribute('id')
  const forLabel = id ? [...doc.querySelectorAll('label[for]')].find(l => l.getAttribute('for') === id) : undefined
  const wrapping = el.closest('label')
  const text = plainText(forLabel) || plainText(wrapping) || el.getAttribute('title')
  return text?.trim() ? clip(text, 80) : undefined
}

const BUTTON_INPUTS = new Set(['submit', 'button', 'reset', 'image'])

function buttonText(el: Element): string {
  if (el.tagName === 'INPUT') return clip(el.getAttribute('aria-label') || el.getAttribute('value') || el.getAttribute('alt') || (el.getAttribute('type') ?? '').toString(), 60)
  return clip(el.getAttribute('aria-label') || el.textContent || el.getAttribute('title'), 60)
}

function fieldOf(el: Element, doc: Document): SnapshotField | undefined {
  const tag = el.tagName.toLowerCase()
  const type = tag === 'input' ? (el.getAttribute('type') ?? 'text').toLowerCase() : tag
  if (tag === 'input' && (type === 'hidden' || BUTTON_INPUTS.has(type))) return undefined
  if (hidden(el)) return undefined
  const field: SnapshotField = { type }
  const name = el.getAttribute('name') || el.getAttribute('id')
  if (name) field.name = clip(name, 60)
  const label = labelOf(el, doc)
  if (label) field.label = label
  const placeholder = el.getAttribute('placeholder')
  if (placeholder?.trim() && type !== 'password') field.placeholder = clip(placeholder, 60)
  if (el.hasAttribute('required') || el.getAttribute('aria-required') === 'true') field.required = true
  if (type === 'checkbox' || type === 'radio') field.checked = (el as HTMLInputElement).checked === true
  if (tag === 'select') field.options = [...el.querySelectorAll('option')].slice(0, 20).map(o => clip(o.textContent, 60)).filter(Boolean)
  return field
}

const FIELD_SELECTOR = 'input,select,textarea'
const BUTTON_SELECTOR = 'button,input[type=submit],input[type=button],input[type=reset],input[type=image],[role=button]'

export function snapshotPage(doc: Document, options: SnapshotOptions = {}): SnapshotResult {
  const maxHeadings = options.maxHeadings ?? 60
  const maxLinks = options.maxLinks ?? 40
  const maxButtons = options.maxButtons ?? 40
  const maxFields = options.maxFields ?? 60
  const truncated: Record<string, number> = {}
  const cut = <T>(name: string, items: T[], max: number) => {
    if (items.length > max) truncated[name] = items.length - max
    return items.slice(0, max)
  }

  const headings = cut(
    'headings',
    [...doc.querySelectorAll('h1,h2,h3,h4,h5,h6,[role=heading]')]
      .filter(h => !hidden(h) && clip(h.textContent, 1))
      .map(h => ({ level: /^H[1-6]$/.test(h.tagName) ? Number(h.tagName[1]) : Number(h.getAttribute('aria-level')) || 2, text: clip(h.textContent, 120) })),
    maxHeadings,
  )

  const landmarks = new Set<string>()
  for (const el of doc.querySelectorAll('header,nav,main,aside,footer,search,[role]')) {
    if (hidden(el)) continue
    const role = el.getAttribute('role') ?? LANDMARKS[el.tagName.toLowerCase()]
    // <header> and <footer> inside an article or section are not page landmarks
    if (!el.getAttribute('role') && /^(header|footer)$/i.test(el.tagName) && el.closest('article,section,aside,main')) continue
    if (role && ['banner', 'navigation', 'main', 'complementary', 'contentinfo', 'search', 'form', 'dialog'].includes(role)) landmarks.add(role)
  }

  const inForms = new Set<Element>()
  const forms = cut(
    'forms',
    [...doc.querySelectorAll('form')]
      .filter(f => !hidden(f))
      .map(form => {
        const fields = [...form.querySelectorAll(FIELD_SELECTOR)].flatMap(el => {
          inForms.add(el)
          return fieldOf(el, doc) ?? []
        })
        const buttons = [...form.querySelectorAll(BUTTON_SELECTOR)].filter(b => !hidden(b)).map(buttonText).filter(Boolean)
        for (const b of form.querySelectorAll(BUTTON_SELECTOR)) inForms.add(b)
        let action = ''
        try {
          // The path only: a form's address can carry tokens
          const u = new URL(form.getAttribute('action') || doc.location?.href || '', doc.location?.href)
          action = `${u.origin}${u.pathname}`
        } catch {}
        const name = form.getAttribute('aria-label') || form.getAttribute('name') || form.getAttribute('id')
        return { ...(name ? { name: clip(name, 60) } : {}), method: (form.getAttribute('method') ?? 'get').toLowerCase(), action, fields: fields.slice(0, maxFields), buttons: buttons.slice(0, 10) }
      }),
    10,
  )

  const fields = cut('fields', [...doc.querySelectorAll(FIELD_SELECTOR)].filter(el => !inForms.has(el)).flatMap(el => fieldOf(el, doc) ?? []), maxFields)
  const buttons = cut('buttons', [...doc.querySelectorAll(BUTTON_SELECTOR)].filter(b => !inForms.has(b) && !hidden(b)).map(buttonText).filter(Boolean), maxButtons)

  const anchors = [...doc.querySelectorAll('a[href]')].filter(a => !hidden(a) && clip(a.textContent || a.getAttribute('aria-label'), 1))
  const seen = new Set<string>()
  const items: { text: string; href: string }[] = []
  for (const a of anchors) {
    const href = (a as HTMLAnchorElement).href
    if (!/^https?:/i.test(href) || seen.has(href)) continue
    seen.add(href)
    items.push({ text: clip(a.textContent || a.getAttribute('aria-label'), 80), href })
  }

  return {
    title: clip(doc.title, 200),
    url: doc.location?.href ?? '',
    lang: doc.documentElement.getAttribute('lang') ?? '',
    description: clip(doc.querySelector('meta[name="description"],meta[property="og:description"]')?.getAttribute('content'), 300),
    headings,
    landmarks: [...landmarks],
    forms,
    fields,
    buttons,
    links: { total: items.length, items: cut('links', items, maxLinks) },
    counts: { images: doc.images.length, tables: doc.querySelectorAll('table').length, iframes: doc.querySelectorAll('iframe').length, textChars: (doc.body?.textContent ?? '').replace(/\s+/g, ' ').trim().length },
    truncated,
  }
}
