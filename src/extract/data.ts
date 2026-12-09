/**
 * The structured data a page already has, as JSON (`gambiarra data`): its tables as rows of {header: value}, its
 * JSON-LD, its microdata, its meta tags (title, description, canonical, OpenGraph, Twitter) and its definition lists.
 * Sizes are capped, and `truncated` says what was cut.
 *
 * Like the snapshot, it never reads a form field's value. Runs in the page; takes a Document, so it is unit tested with jsdom.
 */
export type DataOptions = { maxTables?: number; maxRows?: number; maxItems?: number; maxLists?: number }

export type DataTable = { caption: string | null; headers: string[]; rows: Record<string, string>[]; totalRows: number }
export type DataResult = {
  title: string
  url: string
  meta: { title: string; description: string | null; canonical: string | null; lang: string | null; og: Record<string, string>; twitter: Record<string, string> }
  tables: DataTable[]
  jsonLd: unknown[]
  microdata: unknown[]
  lists: { heading: string | null; items: Record<string, string | string[]> }[]
  counts: { tables: number; layoutTables: number; jsonLd: number; microdata: number; lists: number }
  /** What was cut to keep it small (how many more of each), and JSON-LD blocks that did not parse */
  truncated: Record<string, number>
  errors?: string[]
}

const DEFAULTS = { maxTables: 20, maxRows: 200, maxItems: 50, maxLists: 20 }
const MAX_CELL = 2000
const MAX_PAIRS = 100
const MAX_JSONLD_CHARS = 100_000
const MAX_DEPTH = 6

const clean = (s: string | null | undefined, max = MAX_CELL) => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

const absolute = (value: string | null, base: string) => {
  if (!value) return null
  try {
    return new URL(value.trim(), base).toString()
  } catch {
    return value
  }
}

// --- Tables ------------------------------------------------------------------

/** Cells of a row, a colspan cell repeated so the columns line up */
function cells(row: HTMLTableRowElement): { text: string; th: boolean }[] {
  const out: { text: string; th: boolean }[] = []
  for (const c of [...row.cells]) {
    const span = Math.min(20, Math.max(1, Number(c.getAttribute('colspan')) || 1))
    const value = { text: clean(c.textContent), th: c.tagName === 'TH' }
    for (let i = 0; i < span; i++) out.push(i === 0 ? value : { text: value.text, th: value.th })
  }
  return out
}

/** A first row that is a header without <th>: every cell bold (or a <strong>/<b> only) and not empty */
const looksLikeHeader = (row: HTMLTableRowElement) =>
  [...row.cells].length > 1 &&
  [...row.cells].every(c => {
    const t = clean(c.textContent)
    if (!t) return false
    const strong = c.querySelector('b,strong')
    return !!strong && clean(strong.textContent) === t
  })

function uniqueHeaders(raw: string[], width: number) {
  const seen = new Map<string, number>()
  return Array.from({ length: width }, (_, i) => {
    let h = raw[i] || `Column ${i + 1}`
    const n = (seen.get(h) ?? 0) + 1
    seen.set(h, n)
    if (n > 1) h = `${h} (${n})`
    return h
  })
}

/** A data table as rows, or undefined for a layout table (nested tables, one column, a presentation role, no data) */
export function readTable(table: HTMLTableElement, maxRows: number): DataTable | undefined {
  if (table.querySelector('table') || /^(presentation|none)$/i.test(table.getAttribute('role') ?? '')) return undefined
  const rows = [...table.rows]
  if (!rows.length) return undefined
  const width = Math.max(...rows.map(r => cells(r).length))
  if (width < 2) return undefined
  let headerRow: HTMLTableRowElement | undefined
  const headRows = table.tHead ? [...table.tHead.rows] : []
  if (headRows.length) headerRow = headRows[headRows.length - 1]
  else if (cells(rows[0]).every(c => c.th) || looksLikeHeader(rows[0])) headerRow = rows[0]
  const headers = uniqueHeaders(headerRow ? cells(headerRow).map(c => c.text) : [], width)
  const body = rows.filter(r => r !== headerRow && !headRows.includes(r))
  const data: Record<string, string>[] = []
  let total = 0
  for (const r of body) {
    const values = cells(r)
    if (!values.some(v => v.text)) continue
    total++
    if (data.length < maxRows) data.push(Object.fromEntries(headers.map((h, i) => [h, values[i]?.text ?? ''])))
  }
  if (!total) return undefined
  const caption = clean(table.caption?.textContent) || clean(table.getAttribute('aria-label')) || null
  return { caption, headers, rows: data, totalRows: total }
}

// --- JSON-LD -----------------------------------------------------------------

/** The things a JSON-LD block describes: an array's items, or a @graph's (its @context carried down) */
export function flattenJsonLd(value: unknown): unknown[] {
  if (Array.isArray(value)) return value.flatMap(flattenJsonLd)
  if (typeof value !== 'object' || value === null) return []
  const v = value as Record<string, unknown>
  if (Array.isArray(v['@graph'])) {
    const context = v['@context']
    return (v['@graph'] as unknown[]).flatMap(flattenJsonLd).map(item => (context !== undefined && typeof item === 'object' && item !== null && !('@context' in item) ? { '@context': context, ...item } : item))
  }
  return [v]
}

// --- Microdata ---------------------------------------------------------------

function propValue(el: Element, base: string, depth: number): unknown {
  if (el.hasAttribute('itemscope')) return depth < MAX_DEPTH ? readItem(el, base, depth + 1) : clean(el.textContent)
  const tag = el.tagName.toLowerCase()
  if (tag === 'meta') return el.getAttribute('content') ?? ''
  if (['a', 'area', 'link'].includes(tag)) return absolute(el.getAttribute('href'), base) ?? ''
  if (['img', 'audio', 'video', 'source', 'iframe', 'embed', 'track'].includes(tag)) return absolute(el.getAttribute('src'), base) ?? ''
  if (tag === 'object') return absolute(el.getAttribute('data'), base) ?? ''
  if (tag === 'time') return el.getAttribute('datetime') ?? clean(el.textContent)
  if (tag === 'data' || tag === 'meter') return el.getAttribute('value') ?? clean(el.textContent)
  // Never a form field's value
  if (['input', 'textarea', 'select'].includes(tag)) return ''
  return clean(el.textContent)
}

/** The properties of an item: descendants with itemprop, not those inside a nested item (they belong to it) */
function readItem(scope: Element, base: string, depth = 0): Record<string, unknown> {
  const item: Record<string, unknown> = {}
  const type = scope.getAttribute('itemtype')
  if (type) item['@type'] = type.trim().split(/\s+/).map(t => t.replace(/^https?:\/\/schema\.org\//, '')).join(' ')
  const id = scope.getAttribute('itemid')
  if (id) item['@id'] = id
  const walk = (node: Element) => {
    for (const child of [...node.children]) {
      const props = (child.getAttribute('itemprop') ?? '').trim().split(/\s+/).filter(Boolean)
      if (props.length) {
        const value = propValue(child, base, depth)
        for (const p of props) {
          if (!(p in item)) item[p] = value
          else item[p] = Array.isArray(item[p]) ? [...(item[p] as unknown[]), value] : [item[p], value]
        }
      }
      if (!child.hasAttribute('itemscope')) walk(child)
    }
  }
  walk(scope)
  return item
}

// --- Meta --------------------------------------------------------------------

function readMeta(doc: Document) {
  const og: Record<string, string> = {}
  const twitter: Record<string, string> = {}
  let description: string | null = null
  for (const m of [...doc.querySelectorAll('meta[content]')].slice(0, 300)) {
    const key = (m.getAttribute('property') || m.getAttribute('name') || '').trim().toLowerCase()
    const content = clean(m.getAttribute('content'))
    if (!key || !content) continue
    if (key === 'description' && !description) description = content
    else if (key.startsWith('og:')) og[key.slice(3)] ??= content
    else if (key.startsWith('twitter:')) twitter[key.slice(8)] ??= content
  }
  const canonical = doc.querySelector('link[rel~="canonical"][href]')
  return {
    title: clean(doc.title, 500),
    description,
    canonical: canonical ? absolute(canonical.getAttribute('href'), doc.baseURI || doc.URL) : null,
    lang: doc.documentElement.getAttribute('lang') || null,
    og,
    twitter,
  }
}

// --- Definition lists ----------------------------------------------------------

function nearestHeading(el: Element): string | null {
  for (let node: Element | null = el; node && node !== el.ownerDocument.body; node = node.parentElement) {
    for (let prev = node.previousElementSibling; prev; prev = prev.previousElementSibling) {
      if (/^H[1-6]$/.test(prev.tagName)) return clean(prev.textContent, 200)
      const inner = prev.querySelectorAll('h1,h2,h3,h4,h5,h6')
      if (inner.length) return clean(inner[inner.length - 1].textContent, 200)
    }
  }
  return null
}

export function readDefinitionList(dl: Element): Record<string, string | string[]> {
  const items: Record<string, string | string[]> = {}
  // HTML allows a <div> around each dt/dd group
  const parts = [...dl.children].flatMap(c => (c.tagName === 'DIV' ? [...c.children] : [c]))
  let keys: string[] = []
  let lastWasDd = false
  let pairs = 0
  for (const el of parts) {
    if (el.tagName === 'DT') {
      if (lastWasDd) keys = []
      keys.push(clean(el.textContent, 200))
      lastWasDd = false
    } else if (el.tagName === 'DD') {
      lastWasDd = true
      const value = clean(el.textContent)
      for (const k of keys.filter(Boolean)) {
        if (!(k in items)) {
          if (pairs >= MAX_PAIRS) continue
          pairs++
          items[k] = value
        } else items[k] = Array.isArray(items[k]) ? [...(items[k] as string[]), value] : [items[k] as string, value]
      }
    }
  }
  return items
}

// --- All of it ---------------------------------------------------------------

export function extractData(doc: Document, options: DataOptions = {}): DataResult {
  const o = { ...DEFAULTS, ...Object.fromEntries(Object.entries(options).filter(([, v]) => Number(v) > 0).map(([k, v]) => [k, Math.min(1000, Number(v))])) }
  const base = doc.baseURI || doc.URL
  const truncated: Record<string, number> = {}
  const errors: string[] = []
  const cut = (what: string, n: number) => n > 0 && (truncated[what] = (truncated[what] ?? 0) + n)

  // Tables
  const tables: DataTable[] = []
  let dataTables = 0
  let layoutTables = 0
  for (const t of [...doc.querySelectorAll('table')]) {
    if (t.closest('[hidden],template,[aria-hidden="true"]')) continue
    const table = readTable(t as HTMLTableElement, o.maxRows)
    if (!table) {
      layoutTables++
      continue
    }
    dataTables++
    if (tables.length >= o.maxTables) continue
    cut('rows', table.totalRows - table.rows.length)
    tables.push(table)
  }
  cut('tables', dataTables - tables.length)

  // JSON-LD
  const jsonLd: unknown[] = []
  let ldTotal = 0
  for (const s of [...doc.querySelectorAll('script[type="application/ld+json" i]')]) {
    const source = s.textContent ?? ''
    if (source.length > MAX_JSONLD_CHARS) {
      cut('jsonLdTooLarge', 1)
      continue
    }
    try {
      const items = flattenJsonLd(JSON.parse(source))
      ldTotal += items.length
      for (const item of items) if (jsonLd.length < o.maxItems) jsonLd.push(item)
    } catch (error) {
      errors.push(`a JSON-LD block did not parse: ${String((error as Error)?.message ?? error).slice(0, 120)}`)
    }
  }
  cut('jsonLd', ldTotal - jsonLd.length)

  // Microdata: the top items (an item inside another one with itemprop is part of it)
  const scopes = [...doc.querySelectorAll('[itemscope]')].filter(el => !el.hasAttribute('itemprop'))
  const microdata = scopes.slice(0, o.maxItems).map(el => readItem(el, base))
  cut('microdata', scopes.length - microdata.length)

  // Definition lists
  const lists: DataResult['lists'] = []
  let listTotal = 0
  for (const dl of [...doc.querySelectorAll('dl')]) {
    const items = readDefinitionList(dl)
    if (!Object.keys(items).length) continue
    listTotal++
    if (lists.length < o.maxLists) lists.push({ heading: nearestHeading(dl), items })
  }
  cut('lists', listTotal - lists.length)

  return {
    title: clean(doc.title, 500),
    url: doc.URL,
    meta: readMeta(doc),
    tables,
    jsonLd,
    microdata,
    lists,
    counts: { tables: dataTables, layoutTables, jsonLd: ldTotal, microdata: scopes.length, lists: listTotal },
    truncated,
    ...(errors.length ? { errors } : {}),
  }
}
