import { defaultGroupOptions } from '../groups'
import { describe, expect, it } from 'vitest'
import {
  compileGroups,
  findMatch,
  getPatternKind,
  isValidPattern,
  patternFromUrl,
  splitPatterns,
} from '../match'
import type { GroupConfiguration } from '../types'

const group = (title: string, matchers: string[]): GroupConfiguration => ({
  id: crypto.randomUUID(),
  title,
  color: 'blue',
  matchers,
  options: defaultGroupOptions(),
})

describe('findMatch', () => {
  it('returns the first matching group in priority order', () => {
    const compiled = compileGroups([
      group('Router', ['192.168.1.1']),
      group('LAN', ['192.*']),
      group('Work', ['*.example.com']),
    ])

    expect(findMatch(compiled, 'http://192.168.1.1/')?.group.title).toBe(
      'Router',
    )
    expect(findMatch(compiled, 'http://192.168.1.20/')?.group.title).toBe('LAN')
    expect(findMatch(compiled, 'http://192.168.1.20/')?.pattern).toBe('192.*')
    expect(findMatch(compiled, 'https://docs.example.com/')?.index).toBe(2)
    expect(findMatch(compiled, 'https://other.org/')).toBeUndefined()
  })

  it('ignores invalid patterns instead of throwing', () => {
    const compiled = compileGroups([group('Broken', ['/(unclosed/', '10.*'])])
    expect(findMatch(compiled, 'http://10.0.0.1/')?.pattern).toBe('10.*')
  })
})

describe('patternFromUrl', () => {
  it('derives host patterns from web URLs', () => {
    expect(patternFromUrl('https://github.com/foo/bar')).toBe('github.com')
    expect(patternFromUrl('http://192.168.1.1:8080/admin')).toBe(
      '192.168.1.1:8080',
    )
  })

  it('derives section patterns from browser pages', () => {
    expect(patternFromUrl('chrome://settings/privacy')).toBe(
      'chrome://settings/*',
    )
  })

  it('returns undefined for URLs that cannot be expressed', () => {
    expect(patternFromUrl('about:blank')).toBeUndefined()
    expect(patternFromUrl('not a url')).toBeUndefined()
    expect(patternFromUrl(undefined)).toBeUndefined()
  })
})

it('validates patterns', () => {
  expect(isValidPattern('192.*')).toBe(true)
  expect(isValidPattern('/^https?:\\/\\/172\\./')).toBe(true)
  expect(isValidPattern('/(unclosed/')).toBe(false)
  expect(isValidPattern('example.com:*')).toBe(false)
})

it('categorizes patterns', () => {
  expect(getPatternKind('/foo/')).toBe('regex')
  expect(getPatternKind('192.*')).toBe('wildcard')
  expect(getPatternKind('https://example.com')).toBe('scheme')
  expect(getPatternKind('example.com')).toBe('host')
})

it('splits pasted pattern lists', () => {
  expect(splitPatterns(' a.com, b.com\n192.*  ')).toEqual([
    'a.com',
    'b.com',
    '192.*',
  ])
  expect(splitPatterns('/a, b/')).toEqual(['/a, b/'])
})
