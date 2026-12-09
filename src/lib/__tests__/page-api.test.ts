import { describe, expect, it } from 'vitest'
import {
  MAX_FIELDS,
  MAX_PAGE_APIS,
  REDACTED,
  checkDefinition,
  checkPageApi,
  clampDiscoverSeconds,
  dedupeCalls,
  fillTemplate,
  findPageApi,
  isJsonType,
  jsonShape,
  normalizePageApis,
  parseParamArgs,
  parseSelector,
  redactUrl,
  sameOriginUrl,
  templateParams,
  upsertPageApi,
} from '../page-api'

const jira = { name: 'jira-issue', url: 'https://jira.example.com/browse/{key}', fields: { title: '#summary', links: 'all:.links a@href' } }

describe('selector syntax', () => {
  it('reads css, css@attr, all:css and all:css@attr', () => {
    expect(parseSelector('h1')).toEqual({ all: false, css: 'h1' })
    expect(parseSelector('a.next@href')).toEqual({ all: false, css: 'a.next', attr: 'href' })
    expect(parseSelector('all:li')).toEqual({ all: true, css: 'li' })
    expect(parseSelector('all: .links a @ href'.replace(' @ ', ' @'))).toEqual({ all: true, css: '.links a', attr: 'href' })
    expect(parseSelector('meta[name="x"]@content')).toEqual({ all: false, css: 'meta[name="x"]', attr: 'content' })
  })
  it('keeps an @ inside the CSS as CSS', () => {
    expect(parseSelector('a[href*="@x.com"]')).toEqual({ all: false, css: 'a[href*="@x.com"]' })
    expect(parseSelector('a[href^="mailto:"]@data-mail-to')).toEqual({ all: false, css: 'a[href^="mailto:"]', attr: 'data-mail-to' })
  })
  it('refuses empty and oversized selectors', () => {
    expect(parseSelector('')).toHaveProperty('error')
    expect(parseSelector('all:')).toHaveProperty('error')
    expect(parseSelector('@href')).toHaveProperty('error')
    expect(parseSelector(42)).toHaveProperty('error')
    expect(parseSelector('a'.repeat(501))).toHaveProperty('error')
  })
})

describe('address templates', () => {
  it('lists the parameters once each', () => {
    expect(templateParams('https://x.test/{a}/{b}?q={a}')).toEqual(['a', 'b'])
  })
  it('fills and URL-encodes the values', () => {
    expect(fillTemplate(jira.url, { key: 'ABC-123' })).toEqual({ url: 'https://jira.example.com/browse/ABC-123' })
    expect(fillTemplate('https://x.test/search?q={q}', { q: 'a b&c=d/e' })).toEqual({ url: 'https://x.test/search?q=a%20b%26c%3Dd%2Fe' })
    // A value cannot climb out of its place in the path
    expect(fillTemplate('https://x.test/item/{id}', { id: '../../admin' })).toEqual({ url: 'https://x.test/item/..%2F..%2Fadmin' })
    expect(fillTemplate('https://x.test/{n}', { n: 7 })).toEqual({ url: 'https://x.test/7' })
  })
  it('needs every parameter as a non-empty value, and no others', () => {
    expect(fillTemplate(jira.url, {})).toMatchObject({ error: expect.stringContaining('missing parameter key') })
    expect(fillTemplate(jira.url, { key: '  ' })).toMatchObject({ error: expect.stringContaining('missing') })
    expect(fillTemplate(jira.url, { key: { x: 1 } })).toMatchObject({ error: expect.stringContaining('missing') })
    expect(fillTemplate(jira.url, { key: 'A', other: 'B' })).toMatchObject({ error: expect.stringContaining('unknown parameter other') })
  })
  it('only gives web addresses', () => {
    expect(fillTemplate('{u}', { u: 'javascript:alert(1)' })).toHaveProperty('error')
    expect(fillTemplate('file:///etc/{f}', { f: 'hosts' })).toHaveProperty('error')
  })
  it('reads key=value pairs from the command line', () => {
    expect(parseParamArgs(['key=ABC-1', 'q=a=b'])).toEqual({ params: { key: 'ABC-1', q: 'a=b' } })
    expect(parseParamArgs(['nope'])).toHaveProperty('error')
    expect(parseParamArgs(['=x'])).toHaveProperty('error')
  })
})

describe('checking a page API', () => {
  it('accepts a full definition', () => {
    const r = checkPageApi({ ...jira, description: 'An issue', wait: '#summary', list: { item: '.comment', fields: { author: '.author', body: '.body' } } })
    expect(r.ok).toBe(true)
  })
  it('refuses addresses that are not web addresses', () => {
    for (const url of ['chrome://settings/{x}', 'file:///{p}', 'javascript:{x}', 'chrome-extension://abc/{p}', 'not a url'])
      expect(checkPageApi({ ...jira, url }).ok, url).toBe(false)
  })
  it('refuses bad names, reserved names, bad fields and an empty definition, saying each', () => {
    const r = checkPageApi({ name: 'list', url: 'https://x.test', fields: { '1bad': 'h1', ok: '' } })
    expect(r.ok).toBe(false)
    const errors = (r as { errors: string[] }).errors.join('\n')
    expect(errors).toContain('"list" is a word of the command line')
    expect(errors).toContain('1bad')
    expect(errors).toContain('fields.ok is empty')
    expect(checkPageApi({ name: 'has space', url: 'https://x.test', fields: { a: 'h1' } }).ok).toBe(false)
    expect(checkDefinition({})).toMatchObject({ ok: false, errors: ['a page API needs fields, a list, or both'] })
    expect(checkDefinition({ list: { item: 'all:li', fields: { a: 'b' } } }).ok).toBe(false)
    expect(checkDefinition({ list: { item: 'li', fields: {} } }).ok).toBe(false)
    expect(checkDefinition([]).ok).toBe(false)
  })
  it(`allows at most ${MAX_FIELDS} fields`, () => {
    const fields = Object.fromEntries(Array.from({ length: MAX_FIELDS + 1 }, (_, i) => [`f${i}`, 'p']))
    expect(checkDefinition({ fields })).toMatchObject({ ok: false, errors: [expect.stringContaining(`at most ${MAX_FIELDS}`)] })
    expect(checkDefinition({ fields: Object.fromEntries(Object.entries(fields).slice(0, MAX_FIELDS)) }).ok).toBe(true)
  })
})

describe('the stored list', () => {
  it('drops invalid entries and repeated names, and keeps at most 50', () => {
    const many = Array.from({ length: MAX_PAGE_APIS + 5 }, (_, i) => ({ ...jira, name: `api${i}` }))
    expect(normalizePageApis(many)).toHaveLength(MAX_PAGE_APIS)
    expect(normalizePageApis([jira, { ...jira, name: 'JIRA-issue' }, { name: 'x' }, 'junk']).map(a => a.name)).toEqual(['jira-issue'])
    expect(normalizePageApis('nope')).toEqual([])
  })
  it('adds, replaces by name (any case) and refuses a new one past the limit', () => {
    const one = upsertPageApi([], jira)
    expect(one).toMatchObject({ replaced: false })
    const apis = (one as unknown as { apis: never[] }).apis
    const again = upsertPageApi(apis, { ...jira, name: 'Jira-Issue', fields: { t: 'h1' } })
    expect(again).toMatchObject({ replaced: true, apis: [{ name: 'Jira-Issue' }] })
    const full = normalizePageApis(Array.from({ length: MAX_PAGE_APIS }, (_, i) => ({ ...jira, name: `api${i}` })))
    expect(upsertPageApi(full, { ...jira, name: 'one-more' })).toHaveProperty('errors')
    expect(upsertPageApi(full, { ...jira, name: 'api3' })).toMatchObject({ replaced: true })
    expect(findPageApi(full, ' API3 ')?.name).toBe('api3')
  })
})

describe('finding a page API (discover)', () => {
  it('redacts the values of secret-looking query keys, credentials and the fragment', () => {
    const r = redactUrl('https://u:p@api.test/v1/items?page=2&access_token=abc&sig=zz&apiKey=k&q=shoes#frag')
    expect(r).toBe(`https://api.test/v1/items?page=2&access_token=${REDACTED}&sig=${REDACTED}&apiKey=${REDACTED}&q=shoes`)
    expect(redactUrl('https://a.test/x?sessionid=1&SID=2&csrf=3')).not.toMatch(/=1|=2|=3/)
  })
  it('lists each endpoint once by method and path, counting repeats', () => {
    const base = { status: 200, size: 10, contentType: 'application/json' }
    const { calls } = dedupeCalls([
      { ...base, method: 'get', url: 'https://a.test/api/items?page=1&token=x' },
      { ...base, method: 'GET', url: 'https://a.test/api/items?page=2&token=y', shape: { kind: 'scalar' } },
      { ...base, method: 'POST', url: 'https://a.test/api/items' },
    ])
    expect(calls).toHaveLength(2)
    expect(calls[0]).toMatchObject({ method: 'GET', count: 2, url: `https://a.test/api/items?page=1&token=${REDACTED}`, shape: { kind: 'scalar' } })
    expect(calls[1]).toMatchObject({ method: 'POST', count: 1 })
    expect(dedupeCalls(Array.from({ length: 5 }, (_, i) => ({ ...base, method: 'GET', url: `https://a.test/${i}` })), 3)).toMatchObject({ more: 2 })
  })
  it('describes a JSON body by its keys, never its values', () => {
    expect(jsonShape({ items: [{ id: 1, name: 'secret' }], total: 1 })).toEqual({ kind: 'object', keys: ['items', 'total'], arrays: { items: { length: 1, itemKeys: ['id', 'name'] } } })
    expect(jsonShape([{ a: 1 }, { b: 2 }])).toEqual({ kind: 'array', length: 2, itemKeys: ['a'] })
    expect(jsonShape('x')).toEqual({ kind: 'scalar' })
    expect(JSON.stringify(jsonShape({ password: 'hunter2' }))).not.toContain('hunter2')
  })
  it('knows JSON content types, and keeps the recording time in range', () => {
    expect(isJsonType('application/json; charset=utf-8')).toBe(true)
    expect(isJsonType('application/vnd.api+json')).toBe(true)
    expect(isJsonType('text/html')).toBe(false)
    expect(clampDiscoverSeconds(undefined)).toBe(8)
    expect(clampDiscoverSeconds(99)).toBe(30)
    expect(clampDiscoverSeconds(0)).toBe(8)
  })
  it('fetches from a tab only on its own site', () => {
    expect(sameOriginUrl('/api/items?x=1', 'https://a.test/page')).toEqual({ url: 'https://a.test/api/items?x=1' })
    expect(sameOriginUrl('https://a.test/x', 'https://a.test/page')).toEqual({ url: 'https://a.test/x' })
    expect(sameOriginUrl('https://evil.test/x', 'https://a.test/page')).toHaveProperty('error')
    expect(sameOriginUrl('//evil.test/x', 'https://a.test/page')).toHaveProperty('error')
    expect(sameOriginUrl('http://a.test/x', 'https://a.test/page')).toHaveProperty('error')
    expect(sameOriginUrl('/x', 'chrome://settings')).toHaveProperty('error')
    expect(sameOriginUrl('', 'https://a.test')).toHaveProperty('error')
  })
})
