// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'
import { extractData, flattenJsonLd } from '../data'
import { runPageApi, runPageApiWhenReady } from '../page-api'

const read = (name: string) => readFileSync(join(process.cwd(), 'test/e2e/pages', name), 'utf8')
const page = (html: string, url = 'http://data.test/pages/x.html') => new JSDOM(html, { url }).window.document

describe('extractData', () => {
  const r = extractData(page(read('data-table.html')))
  it('reads data tables as rows of header: value, and skips layout tables and empty rows', () => {
    expect(r.tables.map(t => t.caption)).toEqual(['Sales by region', null])
    expect(r.tables[0]).toMatchObject({ headers: ['Region', 'Q1', 'Q2'], rows: [{ Region: 'North', Q1: '10', Q2: '12' }, { Region: 'South', Q1: '7', Q2: '9' }], totalRows: 2 })
    // No thead: a first row of <th> is the header
    expect(r.tables[1]).toMatchObject({ headers: ['Name', 'Role'], rows: [{ Name: 'Ada', Role: 'Engineer' }] })
    expect(r.counts).toMatchObject({ tables: 2, layoutTables: 2 })
  })
  it('reads JSON-LD (a @graph flattened) and reports a block that does not parse', () => {
    expect(r.jsonLd).toEqual([
      { '@context': 'https://schema.org', '@type': 'Organization', name: 'Acme Ltd' },
      { '@context': 'https://schema.org', '@type': 'Dataset', name: 'Quarterly sales', license: 'CC-BY' },
    ])
    expect(r.errors?.[0]).toContain('JSON-LD')
  })
  it('reads microdata as nested objects, never a form field value', () => {
    expect(r.microdata).toEqual([{ '@type': 'Product', name: 'Widget', url: 'http://data.test/widget', offers: { '@type': 'Offer', priceCurrency: 'EUR', price: '9.99' }, secret: '' }])
    expect(JSON.stringify(r)).not.toContain('typed')
  })
  it('reads the meta tags and definition lists', () => {
    expect(r.meta).toMatchObject({ title: 'Quarterly figures', description: 'Sales by region, per quarter.', canonical: 'http://data.test/pages/data-table.html', lang: 'en', og: { title: 'Quarterly figures (OG)', type: 'article' }, twitter: { card: 'summary' } })
    expect(r.lists).toEqual([{ heading: 'Facts', items: { Founded: '1999', Offices: ['Lisbon', 'Porto'] } }])
  })
  it('takes a first row of bold cells as the header, and names columns when there is none', () => {
    const d = extractData(page('<table><tr><td><b>A</b></td><td><strong>B</strong></td></tr><tr><td>1</td><td>2</td></tr></table><table><tr><td>x</td><td>y</td><td colspan="2">z</td></tr></table>'))
    expect(d.tables[0]).toMatchObject({ headers: ['A', 'B'], rows: [{ A: '1', B: '2' }] })
    expect(d.tables[1]).toMatchObject({ headers: ['Column 1', 'Column 2', 'Column 3', 'Column 4'], rows: [{ 'Column 1': 'x', 'Column 2': 'y', 'Column 3': 'z', 'Column 4': 'z' }] })
  })
  it('caps rows and tables, and says what it cut', () => {
    const rows = Array.from({ length: 30 }, (_, i) => `<tr><td>${i}</td><td>v</td></tr>`).join('')
    const html = Array.from({ length: 4 }, () => `<table><tr><th>n</th><th>v</th></tr>${rows}</table>`).join('')
    const d = extractData(page(html), { maxTables: 2, maxRows: 10 })
    expect(d.tables).toHaveLength(2)
    expect(d.tables[0].rows).toHaveLength(10)
    expect(d.tables[0].totalRows).toBe(30)
    expect(d.truncated).toEqual({ rows: 40, tables: 2 })
  })
  it('flattens JSON-LD arrays and graphs', () => {
    expect(flattenJsonLd([{ a: 1 }, { '@graph': [{ b: 2 }] }])).toEqual([{ a: 1 }, { b: 2 }])
    expect(flattenJsonLd('x')).toEqual([])
  })
})

describe('runPageApi', () => {
  const doc = page(read('api-item.html'), 'http://data.test/pages/api-item.html?id=7')
  it('reads text (trimmed, whitespace collapsed), attributes as absolute addresses, all: lists and repeated items', () => {
    const r = runPageApi(doc, {
      fields: { title: 'h1', status: '.status', links: 'all:.links a@href', first: '.links a', nothing: '.missing' },
      list: { item: '.comment', fields: { author: '.author', body: '.body', none: '.x' } },
    })
    expect(r.data).toEqual({
      title: 'Loading…',
      status: 'Open',
      links: ['http://data.test/pages/one.html', 'https://example.org/two'],
      first: 'One',
      nothing: null,
      list: [{ author: 'Ada', body: 'First comment', none: null }, { author: 'Bob', body: 'Second', none: null }],
    })
    expect(r.missing).toEqual(['nothing', 'list.none'])
  })
  it('never reads form fields, and reports selectors that are not CSS', () => {
    const r = runPageApi(doc, { fields: { token: 'input[name=csrf]@value', field: 'input', bad: 'a[[' } })
    expect(r.data).toEqual({ token: null, field: null, bad: null })
    expect(r.refused).toEqual(['token', 'field'])
    expect(r.invalid).toEqual(['bad'])
    expect(JSON.stringify(r)).not.toContain('tok-123')
  })
  it('says when the list matched nothing', () => {
    expect(runPageApi(doc, { fields: {}, list: { item: '.nope', fields: { a: 'b' } } })).toMatchObject({ data: { list: [] }, missing: ['list'] })
  })
  it('waits for the wait selector, and gives up after the limit', async () => {
    const d = page('<div id="root"></div>')
    setTimeout(() => d.getElementById('root')!.insertAdjacentHTML('beforeend', '<h1 id="t">Late</h1>'), 300)
    expect(await runPageApiWhenReady(d, { wait: '#t', fields: { t: '#t' } })).toMatchObject({ data: { t: 'Late' } })
    expect(await runPageApiWhenReady(d, { wait: '#never', fields: { t: '#t' } }, 300)).toMatchObject({ waitTimedOut: true, data: { t: 'Late' } })
  })
})
