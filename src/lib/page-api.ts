/**
 * Page APIs: named, reusable definitions that turn a kind of page into JSON (`gambiarra api NAME key=value`).
 *
 *   { name: 'jira-issue', url: 'https://jira.example.com/browse/{key}', wait: '#summary-val',
 *     fields: { title: '#summary-val', status: '#status-val', links: 'all:.links a@href' },
 *     list: { item: '.comment', fields: { author: '.author', body: '.body' } } }
 *
 * A field is 'css' (the first match's text), 'css@attr' (an attribute of it), 'all:css' (every match's text) or
 * 'all:css@attr'. They are read-only extractors that run the definition's selectors in a page the `read` capability
 * could read anyway, so assistants may save them; they live in storage.local under `pageApis` (not in the bridge
 * config: they decide nothing about access). Pure, unit tested. The definitions run in the page through
 * src/extract/page-api.ts.
 *
 * Also here: the pure part of finding a page's own API (`ext.apiDiscover`): redacting secrets in the addresses it
 * saw, and listing each endpoint once.
 */
import { visitableUrl } from './visit'

export const PAGE_APIS_KEY = 'pageApis'
export const MAX_PAGE_APIS = 50
export const MAX_FIELDS = 40
export const MAX_SELECTOR = 500
export const MAX_DESCRIPTION = 300
export const MAX_URL = 2000
/** How long a definition's `wait` selector is waited for, at most */
export const MAX_WAIT_MS = 15_000
/** Items a list returns, at most */
export const MAX_LIST_ITEMS = 500
/** Names the command line uses for its own subcommands (`gambiarra api list` must list, not run an API called "list") */
export const RESERVED_NAMES = ['list', 'try', 'save', 'delete', 'discover', 'fetch', 'help']

export type Selector = { all: boolean; css: string; attr?: string }
export type FieldMap = Record<string, string>
export type PageApi = {
  name: string
  description?: string
  url: string
  wait?: string
  fields: FieldMap
  list?: { item: string; fields: FieldMap }
}
/** What the runner needs: a definition without its address (a try on an open tab needs none) */
export type PageApiDefinition = Omit<PageApi, 'name' | 'url'> & { name?: string; url?: string }

const NAME_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/i
const FIELD_RE = /^[A-Za-z_][\w-]{0,59}$/
const PARAM_RE = /\{([A-Za-z_]\w{0,39})\}/g
const ATTR_RE = /^(.*\S)\s*@([A-Za-z_][\w:-]*)$/s

/** 'all:css@attr' → its parts, or an error. The `@attr` is split off only when the end looks like one, so `a[href*="@x"]` stays CSS. */
export function parseSelector(raw: unknown): Selector | { error: string } {
  if (typeof raw !== 'string' || !raw.trim()) return { error: 'is empty' }
  if (raw.length > MAX_SELECTOR) return { error: `is longer than ${MAX_SELECTOR} characters` }
  let text = raw.trim()
  const all = /^all:/i.test(text)
  if (all) text = text.slice(4).trim()
  if (text.startsWith('@')) return { error: 'has no CSS selector before the @attribute' }
  const m = ATTR_RE.exec(text)
  const css = (m ? m[1] : text).trim()
  if (!css) return { error: 'has no CSS selector' }
  return { all, css, ...(m ? { attr: m[2].toLowerCase() } : {}) }
}

/** The parameter names of an address template, once each, in order */
export function templateParams(template: string): string[] {
  return [...new Set([...template.matchAll(PARAM_RE)].map(m => m[1]))]
}

/**
 * The address for these parameters: each `{name}` replaced by its value, URL-encoded. Every parameter of the template
 * is needed (a non-empty string or number), no other is accepted, and the result must be a web address (http or https).
 */
export function fillTemplate(template: string, params: unknown): { url: string } | { error: string } {
  const p = (typeof params === 'object' && params !== null && !Array.isArray(params) ? params : {}) as Record<string, unknown>
  const wanted = templateParams(template)
  const unknown = Object.keys(p).filter(k => !wanted.includes(k))
  if (unknown.length) return { error: `unknown parameter${unknown.length > 1 ? 's' : ''} ${unknown.join(', ')}: this API takes ${wanted.length ? wanted.join(', ') : 'none'}` }
  const values: Record<string, string> = {}
  const missing: string[] = []
  for (const name of wanted) {
    const v = Object.prototype.hasOwnProperty.call(p, name) ? p[name] : undefined
    const text = typeof v === 'number' && Number.isFinite(v) ? String(v) : typeof v === 'string' ? v.trim() : ''
    if (!text) missing.push(name)
    else values[name] = text
  }
  if (missing.length) return { error: `missing parameter${missing.length > 1 ? 's' : ''} ${missing.join(', ')} (give each as name=value)` }
  const filled = template.replace(PARAM_RE, (_, name: string) => encodeURIComponent(values[name]))
  const url = visitableUrl(filled)
  return url ? { url } : { error: 'the address is not a web address (http or https) once filled in' }
}

function checkFields(raw: unknown, where: string, errors: string[]): FieldMap {
  const out: FieldMap = {}
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    errors.push(`${where} must be an object of name: "selector"`)
    return out
  }
  const entries = Object.entries(raw)
  if (entries.length > MAX_FIELDS) errors.push(`${where} has ${entries.length} fields; at most ${MAX_FIELDS}`)
  for (const [name, selector] of entries.slice(0, MAX_FIELDS)) {
    if (!FIELD_RE.test(name)) {
      errors.push(`${where}: "${name.slice(0, 60)}" is not a field name (letters, digits, _ and -, starting with a letter)`)
      continue
    }
    const parsed = parseSelector(selector)
    if ('error' in parsed) errors.push(`${where}.${name} ${parsed.error}`)
    else out[name] = String(selector).trim()
  }
  return out
}

const optionalText = (value: unknown, max: number, label: string, errors: string[]) => {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string') return void errors.push(`${label} must be text`)
  if (value.length > max) return void errors.push(`${label} is longer than ${max} characters`)
  return value.trim() || undefined
}

/**
 * The definition without its name and address checked: what a try needs. Every problem in words, so the settings and
 * the command line can show them all at once.
 */
export function checkDefinition(raw: unknown): { ok: true; definition: PageApiDefinition } | { ok: false; errors: string[] } {
  const errors: string[] = []
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, errors: ['a page API is a JSON object'] }
  const r = raw as Record<string, unknown>
  const description = optionalText(r.description, MAX_DESCRIPTION, 'description', errors)
  const wait = optionalText(r.wait, MAX_SELECTOR, 'wait', errors)
  if (wait && 'error' in parseSelector(wait)) errors.push('wait must be a CSS selector')
  const hasFields = r.fields !== undefined
  const fields = hasFields ? checkFields(r.fields, 'fields', errors) : {}
  let list: PageApi['list']
  if (r.list !== undefined && r.list !== null) {
    const l = r.list as Record<string, unknown>
    if (typeof l !== 'object' || Array.isArray(l)) errors.push('list must be {"item": "css", "fields": {…}}')
    else {
      const item = parseSelector(l.item)
      if ('error' in item) errors.push(`list.item ${item.error}`)
      else if (item.all || item.attr) errors.push('list.item is a plain CSS selector (no all: and no @attribute)')
      const itemFields = checkFields(l.fields, 'list.fields', errors)
      if (!Object.keys(itemFields).length && !errors.some(e => e.startsWith('list.fields'))) errors.push('list.fields needs at least one field')
      list = { item: String(l.item ?? '').trim(), fields: itemFields }
    }
  }
  if (!Object.keys(fields).length && !list && !errors.length) errors.push('a page API needs fields, a list, or both')
  if (errors.length) return { ok: false, errors }
  return { ok: true, definition: { ...(description ? { description } : {}), ...(wait ? { wait } : {}), fields, ...(list ? { list } : {}) } }
}

/** A whole page API, as saved: a name the command line can call and an address template on top of the definition */
export function checkPageApi(raw: unknown): { ok: true; api: PageApi } | { ok: false; errors: string[] } {
  const errors: string[] = []
  const r = (typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>
  const name = typeof r.name === 'string' ? r.name.trim() : ''
  if (!NAME_RE.test(name)) errors.push('name: letters, digits, _ and - (at most 40), starting with a letter or digit')
  else if (RESERVED_NAMES.includes(name.toLowerCase())) errors.push(`name: "${name}" is a word of the command line (${RESERVED_NAMES.join(', ')}); choose another`)
  const url = typeof r.url === 'string' ? r.url.trim() : ''
  if (!url) errors.push('url: the address of the page, with {parameters}, like https://jira.example.com/browse/{key}')
  else if (url.length > MAX_URL) errors.push(`url is longer than ${MAX_URL} characters`)
  else {
    // Any value must give a web address: try it with a harmless one
    const sample = Object.fromEntries(templateParams(url).map(p => [p, 'x']))
    if ('error' in fillTemplate(url, sample)) errors.push('url must be a web address (http or https), with {parameters} where values go')
  }
  const def = checkDefinition(raw)
  if (!def.ok) errors.push(...def.errors)
  if (errors.length || !def.ok) return { ok: false, errors }
  return { ok: true, api: { name, url, ...def.definition } as PageApi }
}

/** The stored list, cleaned: invalid entries dropped, one per name (any case), at most MAX_PAGE_APIS */
export function normalizePageApis(raw: unknown): PageApi[] {
  if (!Array.isArray(raw)) return []
  const out: PageApi[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    const r = checkPageApi(item)
    if (!r.ok || seen.has(r.api.name.toLowerCase())) continue
    seen.add(r.api.name.toLowerCase())
    out.push(r.api)
    if (out.length >= MAX_PAGE_APIS) break
  }
  return out
}

export const findPageApi = (apis: readonly PageApi[], name: unknown) => (typeof name === 'string' ? apis.find(a => a.name.toLowerCase() === name.trim().toLowerCase()) : undefined)

/** Adds or replaces (by name, any case) one page API; refuses a new one past the limit */
export function upsertPageApi(apis: readonly PageApi[], raw: unknown): { apis: PageApi[]; api: PageApi; replaced: boolean } | { errors: string[] } {
  const r = checkPageApi(raw)
  if (!r.ok) return { errors: r.errors }
  const at = apis.findIndex(a => a.name.toLowerCase() === r.api.name.toLowerCase())
  if (at < 0 && apis.length >= MAX_PAGE_APIS) return { errors: [`there are already ${MAX_PAGE_APIS} page APIs: delete one first`] }
  const next = [...apis]
  if (at < 0) next.push(r.api)
  else next[at] = r.api
  return { apis: next, api: r.api, replaced: at >= 0 }
}

/** `key=value` pairs from the command line → params (a value may hold `=`) */
export function parseParamArgs(args: readonly string[]): { params: Record<string, string> } | { error: string } {
  const params: Record<string, string> = {}
  for (const a of args) {
    const at = a.indexOf('=')
    if (at < 1) return { error: `"${a}" is not name=value` }
    params[a.slice(0, at)] = a.slice(at + 1)
  }
  return { params }
}

/** What a page API is, in one line: its parameters and fields */
export const describePageApi = (api: PageApi) => ({
  name: api.name,
  ...(api.description ? { description: api.description } : {}),
  url: api.url,
  params: templateParams(api.url),
  fields: Object.keys(api.fields),
  ...(api.list ? { listFields: Object.keys(api.list.fields) } : {}),
})

// --- Finding a page's own API (ext.apiDiscover) -------------------------------

/** Query keys whose values are secrets: they are replaced in what discover reports */
const SECRET_KEY = /token|secret|auth|session|sess|sid|key|sig|signature|password|passwd|pwd|credential|code|nonce|jwt|bearer|csrf|xsrf|otp/i

export const REDACTED = '[redacted]'

/** An address with the values of secret-looking query keys replaced (the keys stay, so the shape is known); the fragment dropped */
export function redactUrl(raw: string): string {
  try {
    const u = new URL(raw)
    const pairs = [...u.searchParams].map(([k, v]) => [k, SECRET_KEY.test(k) ? REDACTED : v])
    u.search = new URLSearchParams(pairs).toString()
    u.hash = ''
    // Credentials in the address itself
    u.username = ''
    u.password = ''
    return u.toString().replace(/%5Bredacted%5D/g, REDACTED)
  } catch {
    return raw.slice(0, 200)
  }
}

/** The shape of a JSON body, without its values: top-level keys, or how many items and the first one's keys */
export type JsonShape = { kind: 'object'; keys: string[]; arrays?: Record<string, { length: number; itemKeys?: string[] }> } | { kind: 'array'; length: number; itemKeys?: string[] } | { kind: 'scalar' }

const KEY_LIMIT = 60
const keysOf = (v: unknown) => (typeof v === 'object' && v !== null && !Array.isArray(v) ? Object.keys(v).slice(0, KEY_LIMIT) : undefined)

export function jsonShape(value: unknown): JsonShape {
  if (Array.isArray(value)) return { kind: 'array', length: value.length, ...(keysOf(value[0]) ? { itemKeys: keysOf(value[0]) } : {}) }
  if (typeof value === 'object' && value !== null) {
    const keys = Object.keys(value).slice(0, KEY_LIMIT)
    // A list inside the answer ({"items": [...]}) is usually what the page shows: its length and first item's keys
    const arrays: Record<string, { length: number; itemKeys?: string[] }> = {}
    for (const k of keys) {
      const v = (value as Record<string, unknown>)[k]
      if (Array.isArray(v) && Object.keys(arrays).length < 10) arrays[k] = { length: v.length, ...(keysOf(v[0]) ? { itemKeys: keysOf(v[0]) } : {}) }
    }
    return { kind: 'object', keys, ...(Object.keys(arrays).length ? { arrays } : {}) }
  }
  return { kind: 'scalar' }
}

export type DiscoveredCall = { method: string; url: string; status: number; size: number; contentType: string; shape?: JsonShape; count: number }

/** Is this a JSON answer? */
export const isJsonType = (mime: string | undefined) => !!mime && /(^|\/|\+)json\b|^application\/(x-)?javascript-?json/i.test(mime.split(';')[0].trim())

/** The key an endpoint is listed under: method, origin and path (not the query) */
export function endpointKey(method: string, url: string) {
  try {
    const u = new URL(url)
    return `${method.toUpperCase()} ${u.origin}${u.pathname}`
  } catch {
    return `${method.toUpperCase()} ${url}`
  }
}

/** Each endpoint once (by method and path): the first one seen keeps its details, later ones count */
export function dedupeCalls(calls: readonly Omit<DiscoveredCall, 'count'>[], limit = 100): { calls: DiscoveredCall[]; more: number } {
  const byKey = new Map<string, DiscoveredCall>()
  for (const c of calls) {
    const key = endpointKey(c.method, c.url)
    const found = byKey.get(key)
    if (found) {
      found.count++
      if (!found.shape && c.shape) found.shape = c.shape
    } else byKey.set(key, { ...c, method: c.method.toUpperCase(), url: redactUrl(c.url), count: 1 })
  }
  const all = [...byKey.values()]
  return { calls: all.slice(0, limit), more: Math.max(0, all.length - limit) }
}

export const DISCOVER_DEFAULT_S = 8
export const DISCOVER_MAX_S = 30
export const clampDiscoverSeconds = (s: unknown) => {
  const n = Math.round(Number(s))
  return Number.isFinite(n) && n > 0 ? Math.min(DISCOVER_MAX_S, Math.max(1, n)) : DISCOVER_DEFAULT_S
}

/** At most this much of a body `ext.pageFetch` returns */
export const FETCH_MAX_BYTES = 1_000_000

/** The address `ext.pageFetch` may fetch from a tab: http(s), and the tab's own origin (relative addresses resolve against the tab) */
export function sameOriginUrl(raw: unknown, tabUrl: string | undefined): { url: string } | { error: string } {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 4096) return { error: 'pageFetch needs an address' }
  let tab: URL
  let u: URL
  try {
    tab = new URL(tabUrl ?? '')
    u = new URL(raw.trim(), tab)
  } catch {
    return { error: 'not an address' }
  }
  if (!/^https?:$/.test(tab.protocol)) return { error: 'the tab does not show a web page' }
  if (u.origin !== tab.origin) return { error: `only addresses of the tab's own site (${tab.origin}) can be fetched from it; ${u.origin} is another` }
  return { url: u.toString() }
}
