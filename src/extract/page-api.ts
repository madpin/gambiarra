/**
 * Runs a page API's selectors in the page (see lib/page-api for the syntax). Text is trimmed with its whitespace
 * collapsed; `@href`, `@src` and the like are made absolute. Form fields are never read (what is typed into them, and the
 * hidden fields that carry tokens, stay on the page): a selector that lands on one is reported in `refused`.
 *
 * Runs inside the page (bundled into extract.js); `runPageApi` takes a Document, so it is unit tested with jsdom.
 */
import { MAX_LIST_ITEMS, MAX_WAIT_MS, type FieldMap, type PageApiDefinition, parseSelector } from '../lib/page-api'

export type PageApiOptions = { definition?: PageApiDefinition }
export type PageApiResult = {
  title: string
  url: string
  data: Record<string, unknown>
  /** Fields that matched nothing (`list` when no item matched; `list.<field>` when it matched in no item) */
  missing: string[]
  /** Selectors the page does not accept as CSS */
  invalid?: string[]
  /** Fields that landed on a form field, which is never read */
  refused?: string[]
  /** The `wait` selector did not show up in time (the rest was read anyway) */
  waitTimedOut?: boolean
  listTruncated?: number
}

const MAX_TEXT = 20_000
const URL_ATTRS = ['href', 'src', 'action', 'poster', 'cite', 'data', 'srcset']
const FORM_FIELD = 'input,textarea,select,option'

const text = (el: Element) => {
  const t = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
  return t.length > MAX_TEXT ? `${t.slice(0, MAX_TEXT)}…` : t
}

function attrValue(el: Element, attr: string, base: string): string | null {
  const v = el.getAttribute(attr)
  if (v === null) return null
  if (!URL_ATTRS.includes(attr)) return v.trim()
  if (attr === 'srcset') return v.split(',').map(part => part.trim().split(/\s+/)[0]).filter(Boolean).map(u => absolute(u, base)).join(', ')
  return absolute(v.trim(), base)
}

const absolute = (value: string, base: string) => {
  try {
    return new URL(value, base).toString()
  } catch {
    return value
  }
}

type Ctx = { base: string; invalid: Set<string>; refused: Set<string> }

/** One field in one root: its value, or undefined when nothing matched */
function readField(root: ParentNode, name: string, raw: string, ctx: Ctx): unknown {
  const sel = parseSelector(raw)
  if ('error' in sel) {
    ctx.invalid.add(name)
    return undefined
  }
  let found: Element[]
  try {
    found = sel.all ? [...root.querySelectorAll(sel.css)] : [root.querySelector(sel.css)].filter((e): e is Element => !!e)
  } catch {
    ctx.invalid.add(name)
    return undefined
  }
  const readable = found.filter(el => !el.matches(FORM_FIELD))
  if (readable.length < found.length) ctx.refused.add(name)
  const values = readable.map(el => (sel.attr ? attrValue(el, sel.attr, ctx.base) : text(el))).filter((v): v is string => v !== null && v !== '')
  if (sel.all) return values.length ? values : undefined
  return values[0]
}

function readFields(root: ParentNode, fields: FieldMap, ctx: Ctx, prefix = '') {
  const data: Record<string, unknown> = {}
  const missing: string[] = []
  for (const [name, raw] of Object.entries(fields)) {
    const v = readField(root, `${prefix}${name}`, raw, ctx)
    data[name] = v ?? null
    if (v === undefined) missing.push(name)
  }
  return { data, missing }
}

/** Runs a definition on a document as it is now */
export function runPageApi(doc: Document, definition: PageApiDefinition): PageApiResult {
  const ctx: Ctx = { base: doc.baseURI || doc.URL, invalid: new Set(), refused: new Set() }
  const { data, missing } = readFields(doc, definition.fields ?? {}, ctx)
  let listTruncated: number | undefined
  if (definition.list) {
    let items: Element[] = []
    try {
      items = [...doc.querySelectorAll(definition.list.item)]
    } catch {
      ctx.invalid.add('list')
    }
    if (items.length > MAX_LIST_ITEMS) listTruncated = items.length - MAX_LIST_ITEMS
    const rows = items.slice(0, MAX_LIST_ITEMS).map(item => readFields(item, definition.list!.fields, ctx, 'list.'))
    data.list = rows.map(r => r.data)
    if (!rows.length) missing.push('list')
    else for (const f of Object.keys(definition.list.fields)) if (rows.every(r => r.missing.includes(f))) missing.push(`list.${f}`)
  }
  return {
    title: doc.title,
    url: doc.URL,
    data,
    missing: missing.filter(m => !ctx.invalid.has(m)),
    ...(ctx.invalid.size ? { invalid: [...ctx.invalid] } : {}),
    ...(ctx.refused.size ? { refused: [...ctx.refused] } : {}),
    ...(listTruncated ? { listTruncated } : {}),
  }
}

/** Waits (at most 15 s) for the definition's `wait` selector, then runs it */
export async function runPageApiWhenReady(doc: Document, definition: PageApiDefinition, maxMs = MAX_WAIT_MS): Promise<PageApiResult> {
  let waitTimedOut = false
  if (definition.wait) {
    const deadline = Date.now() + maxMs
    const present = () => {
      try {
        return !!doc.querySelector(definition.wait!)
      } catch {
        return true // not CSS: do not wait for it
      }
    }
    while (!present()) {
      if (Date.now() >= deadline) {
        waitTimedOut = true
        break
      }
      await new Promise(r => setTimeout(r, 200))
    }
  }
  const result = runPageApi(doc, definition)
  return waitTimedOut ? { ...result, waitTimedOut } : result
}
