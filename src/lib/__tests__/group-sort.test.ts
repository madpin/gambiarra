import { describe, expect, test } from 'vitest'
import { planGroupSort, SortOptions } from '../group-sort'

const opts = (o: Partial<SortOptions>): SortOptions => ({
  sort: 'title',
  sortDirection: 'asc',
  sortRegex: '',
  ...o,
})
const tab = (id: number, title: string, url = `https://x.com/${id}`) => ({
  id,
  title,
  url,
})

describe('planGroupSort', () => {
  test('none and already sorted need nothing', () => {
    expect(
      planGroupSort([tab(1, 'b'), tab(2, 'a')], opts({ sort: 'none' })),
    ).toBe(undefined)
    expect(planGroupSort([tab(1, 'a'), tab(2, 'b')], opts({}))).toBe(undefined)
  })
  test('title, numeric aware, both directions', () => {
    const tabs = [tab(1, 'Item 10'), tab(2, 'item 2'), tab(3, 'Alpha')]
    expect(planGroupSort(tabs, opts({}))).toEqual([3, 2, 1])
    expect(planGroupSort(tabs, opts({ sortDirection: 'desc' }))).toBe(undefined)
  })
  test('domain ignores www and groups by host', () => {
    const tabs = [
      tab(1, '', 'https://www.b.com/1'),
      tab(2, '', 'https://a.com/2'),
      tab(3, '', 'https://b.com/0'),
    ]
    expect(planGroupSort(tabs, opts({ sort: 'domain' }))).toEqual([2, 3, 1])
  })
  test('regex uses first capture group, non-matches go last', () => {
    const tabs = [
      tab(1, '', 'https://x.com/p/9'),
      tab(2, '', 'https://x.com/other'),
      tab(3, '', 'https://x.com/p/1'),
    ]
    const o = opts({ sort: 'regex', sortRegex: '/p/(\\d+)' })
    expect(planGroupSort(tabs, o)).toEqual([3, 1, 2])
    expect(planGroupSort(tabs, { ...o, sortDirection: 'desc' })).toEqual([
      1, 3, 2,
    ])
  })
  test('invalid regex is ignored', () => {
    expect(
      planGroupSort(
        [tab(1, 'b'), tab(2, 'a')],
        opts({ sort: 'regex', sortRegex: '(' }),
      ),
    ).toBe(undefined)
  })
})
