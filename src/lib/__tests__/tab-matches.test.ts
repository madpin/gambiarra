import { describe, expect, it } from 'vitest'
import { defaultGroupOptions } from '../groups'
import { compileGroups } from '../match'
import { countMatches, patternKey } from '../tab-matches'

const group = (id: string, ...matchers: string[]) => ({ id, title: id, color: 'blue' as const, options: defaultGroupOptions(), matchers })

describe('countMatches', () => {
  it('counts tabs per group and per pattern, first match wins', () => {
    const compiled = compileGroups([group('a', 'github.com', '*.example.com'), group('b', 'example.com', 'localhost')])
    const m = countMatches(compiled, ['https://github.com/x', 'https://github.com/y', 'https://docs.example.com/', 'https://example.com/', 'http://localhost:3000', 'https://nothing.test'])
    expect(m.matched).toBe(5)
    expect(m.byGroup.get('a')).toBe(4) // *.example.com also catches example.com, and a is checked first
    expect(m.byGroup.get('b')).toBe(1)
    expect(m.byPattern.get(patternKey('a', 'github.com'))).toBe(2)
    expect(m.byPattern.get(patternKey('a', '*.example.com'))).toBe(2)
    expect(m.byPattern.get(patternKey('b', 'localhost'))).toBe(1)
    expect(m.byPattern.get(patternKey('b', 'example.com'))).toBeUndefined()
  })
  it('handles nothing', () => {
    expect(countMatches([], ['https://a.test']).matched).toBe(0)
  })
})
