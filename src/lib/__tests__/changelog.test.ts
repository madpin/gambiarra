import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { inlineTokens, parseChangelog, publishedReleases } from '../changelog'

const sample = `# Changelog

Intro text.

## [Unreleased]

## [0.2.0] - 2026-12-04

### Added
- **Themes**: six of them, with \`code\` and
  a wrapped line.
- Second item.

### Upgrading
1. First step
2. Second step

## [0.1.0] - 2026-11-01

First version.

### Added
- Something.
`

describe('parseChangelog', () => {
  const r = parseChangelog(sample)
  it('reads versions, dates and the unreleased block', () => {
    expect(r.map(x => [x.version, x.date, x.unreleased])).toEqual([['Unreleased', undefined, true], ['0.2.0', '2026-12-04', false], ['0.1.0', '2026-11-01', false]])
  })
  it('reads sections, items (wrapped lines joined) and numbered steps', () => {
    expect(r[1].sections.map(s => s.title)).toEqual(['Added', 'Upgrading'])
    expect(r[1].sections[0].items).toEqual(['**Themes**: six of them, with `code` and a wrapped line.', 'Second item.'])
    expect(r[1].sections[1].items).toEqual(['First step', 'Second step'])
  })
  it('keeps text under a version heading as its intro', () => {
    expect(r[2].intro).toEqual(['First version.'])
  })
  it('shows released versions only', () => {
    expect(publishedReleases(sample).map(x => x.version)).toEqual(['0.2.0', '0.1.0'])
  })
  it('reads the real CHANGELOG.md: at least one release, each with something to say, and no empty items', () => {
    const real = publishedReleases(readFileSync(join(process.cwd(), 'CHANGELOG.md'), 'utf8'))
    expect(real.length).toBeGreaterThan(0)
    for (const rel of real) {
      expect(rel.version).toMatch(/^\d+\.\d+\.\d+$/)
      expect(rel.sections.length + rel.intro.length).toBeGreaterThan(0)
      for (const s of rel.sections) for (const i of s.items) expect(i.length).toBeGreaterThan(0)
    }
  })
})

describe('inlineTokens', () => {
  it('splits bold, code and links, and leaves the rest as text', () => {
    expect(inlineTokens('a **b** `c` [d](https://e.test/x) f')).toEqual([
      { type: 'text', text: 'a ' }, { type: 'bold', text: 'b' }, { type: 'text', text: ' ' }, { type: 'code', text: 'c' },
      { type: 'text', text: ' ' }, { type: 'link', text: 'd', href: 'https://e.test/x' }, { type: 'text', text: ' f' },
    ])
  })
  it('shows keys written as <kbd>, and no other HTML', () => {
    expect(inlineTokens('<kbd>⌥</kbd> <kbd>K</kbd>')).toEqual([{ type: 'key', text: '⌥' }, { type: 'text', text: ' ' }, { type: 'key', text: 'K' }])
    expect(inlineTokens('<b>x</b> <kbd><i>y</i></kbd>').every(t => t.type === 'text')).toBe(true)
  })
  it('never turns a javascript: address into a link', () => {
    expect(inlineTokens('[x](javascript:alert(1))').every(t => t.type === 'text')).toBe(true)
  })
  it('marks a link to a relative .md file as local, and nothing else', () => {
    expect(inlineTokens('see [commands](reference/commands.md) or [back](../SKILL.md#rules)')).toEqual([
      { type: 'text', text: 'see ' }, { type: 'link', text: 'commands', href: 'reference/commands.md', local: true },
      { type: 'text', text: ' or ' }, { type: 'link', text: 'back', href: '../SKILL.md#rules', local: true },
    ])
    for (const bad of ['[x](notes.txt)', '[x](/etc/passwd.md)', '[x](data:text/html,a.md)', '[x](//evil.test/a.md)'])
      expect(inlineTokens(bad).every(t => t.type === 'text'), bad).toBe(true)
  })
})
