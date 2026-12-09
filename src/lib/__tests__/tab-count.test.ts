import { describe, expect, it } from 'vitest'
import { sameGroup } from '../groups'
import { stripTabCount, withTabCount } from '../tab-count'

describe('tab count suffix', () => {
  it('adds and replaces the count', () => {
    expect(withTabCount('News', 3)).toBe('News (3)')
    expect(withTabCount('News (3)', 4)).toBe('News (4)')
    expect(withTabCount('', 2)).toBe('(2)')
  })

  it('supports other styles and switching between them', () => {
    expect(withTabCount('News', 3, 'brackets')).toBe('News [3]')
    expect(withTabCount('News', 3, 'dot')).toBe('News · 3')
    expect(withTabCount('News [3]', 4, 'dot')).toBe('News · 4')
    expect(stripTabCount('News · 3')).toBe('News')
  })

  it('strips only a trailing count', () => {
    expect(stripTabCount('News (3)')).toBe('News')
    expect(stripTabCount('(2)')).toBe('')
    expect(stripTabCount('News (a)')).toBe('News (a)')
    expect(stripTabCount('Top(5)')).toBe('Top(5)')
  })

  it('matches groups regardless of the suffix', () => {
    const matches = sameGroup({
      title: 'News',
      color: 'blue',
    })
    expect(matches({ title: 'News (3)', color: 'blue' })).toBe(true)
    expect(matches({ title: 'News', color: 'blue' })).toBe(true)
    expect(matches({ title: 'News (3)', color: 'red' })).toBe(false)
    expect(matches({ title: 'Other (3)', color: 'blue' })).toBe(false)
  })
})

describe('sameGroup with counts', () => {
  const config = { title: 'News', color: 'blue' as const }
  const live = { title: 'News (3)', color: 'blue' as const }

  it('matches in both argument orders', () => {
    expect(sameGroup(live)(config)).toBe(true)
    expect(sameGroup(config)(live)).toBe(true)
  })
  it('still requires the same color and base title', () => {
    expect(
      sameGroup(config)({ ...live, color: 'red' }),
    ).toBe(false)
    expect(
      sameGroup(config)({ ...live, title: 'Other (3)' }),
    ).toBe(false)
  })
})
