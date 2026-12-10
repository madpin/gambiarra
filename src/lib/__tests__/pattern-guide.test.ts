import { describe, expect, it } from 'vitest'
import { generateMatcherRegex } from '../matcher-regex'
import { isValidPattern } from '../match'
import { patternGuide, patternHint } from '../pattern-guide'

describe('patternGuide', () => {
  it.each(patternGuide.map(e => [e.pattern, e]))('%s does what the guide says', (_, entry) => {
    const regex = generateMatcherRegex(entry.pattern)
    for (const url of entry.matches) expect(regex.test(url), `${entry.pattern} should match ${url}`).toBe(true)
    for (const url of entry.misses) expect(regex.test(url), `${entry.pattern} should miss ${url}`).toBe(false)
  })
})

describe('patternHint', () => {
  it('warns that a wildcard without a slash only looks at the site name', () => {
    const hint = patternHint('*eve*')!
    expect(hint.message).toMatch(/site name/)
    expect(hint.alternatives).toEqual(['*/*eve*', '/eve/i'])
    expect(patternHint('eve*')?.alternatives).toEqual(['*/*eve*', '/eve/i'])
  })
  it('warns about a bare word that is not a site name', () => {
    expect(patternHint('github')?.alternatives).toEqual(['*.github.com', '*github*', '/github/i'])
  })
  it('stays quiet for patterns that do what they look like', () => {
    for (const p of ['github.com', '*.google.com', 'dev-*.example.com', '192.168.*', '10.*.*.1', '*', 'localhost', 'localhost:3000', '*/*eve*', 'github.com/madpin/*', '/eve/i', 'chrome://*', 'not valid ://', '']) {
      expect(patternHint(p), p).toBeUndefined()
    }
  })
  it('only offers valid alternatives, escaped for regular expressions', () => {
    const hint = patternHint('*a+b*')!
    expect(hint.alternatives.every(isValidPattern)).toBe(true)
    expect(generateMatcherRegex(hint.alternatives.at(-1)!).test('https://x.com/A+B')).toBe(true)
  })
})
