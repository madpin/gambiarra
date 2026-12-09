import { describe, expect, it } from 'vitest'
import { defaultCloseRules } from '../../core/settings'
import { cleanUrl, hostMatches, ruleFor } from '../closing'

describe('ruleFor', () => {
  const rules = defaultCloseRules()
  it('matches the zoom launcher page, not the rest of zoom', () => {
    expect(ruleFor(rules, 'https://us02web.zoom.us/j/123456?pwd=x')).toBeDefined()
    expect(ruleFor(rules, 'https://zoom.us/j/1')).toBeDefined()
    expect(ruleFor(rules, 'https://zoom.us/profile')).toBeUndefined()
  })
  it('does not match look-alike hosts or other schemes', () => {
    expect(hostMatches('notzoom.us', 'zoom.us')).toBe(false)
    expect(ruleFor(rules, 'https://zoom.us.evil.com/j/1')).toBeUndefined()
    expect(ruleFor(rules, 'chrome://zoom.us/j/1')).toBeUndefined()
  })
  it('an invalid or empty-looking regex matches nothing rather than everything', () => {
    const [rule] = rules
    expect(ruleFor([{ ...rule, pathRegex: '(' }], 'https://zoom.us/j/1')).toBeUndefined()
  })
  it('ignores disabled rules and missing URLs', () => {
    expect(ruleFor(rules.map(r => ({ ...r, enabled: false })), 'https://zoom.us/j/1')).toBeUndefined()
    expect(ruleFor(rules, undefined)).toBeUndefined()
  })
})

describe('cleanUrl', () => {
  it('removes tracking parameters only', () => {
    expect(cleanUrl('https://a.com/p?utm_source=x&id=3&fbclid=y')).toBe('https://a.com/p?id=3')
  })
  it('leaves unparseable input alone', () => {
    expect(cleanUrl('nope')).toBe('nope')
  })
})
