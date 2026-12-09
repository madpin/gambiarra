import { describe, expect, test } from 'vitest'
import { OrderedTab, planGroupsFirst } from '../group-order'

/** "p" = pinned, "." = ungrouped, a digit = tab of that group */
function parse(layout: string): OrderedTab[] {
  return layout
    .split('')
    .map(char =>
      char === 'p'
        ? { pinned: true, groupId: -1 }
        : { pinned: false, groupId: char === '.' ? -1 : Number(char) },
    )
}

/** Apply the planned moves to a layout the way the browser would */
function apply(layout: string, moves: ReturnType<typeof planGroupsFirst>) {
  let chars = layout.split('')
  for (const { groupId, index } of moves) {
    const id = String(groupId)
    const block = chars.filter(char => char === id)
    const others = chars.filter(char => char !== id)
    chars = [...others.slice(0, index), ...block, ...others.slice(index)]
  }
  return chars.join('')
}

describe('planGroupsFirst', () => {
  test.each([
    ['', ''],
    ['...', '...'],
    ['112233', '112233'],
    ['11..', '11..'],
    ['.11', '11.'],
    ['.1.1', '11..'],
    ['..11.22', '1122...'],
    ['2.11.3.3', '21133...'],
    ['pp.1.2', 'pp12..'],
    ['pp.1', 'pp1.'],
  ])('%s -> %s', (input, expected) => {
    const moves = planGroupsFirst(parse(input))
    expect(apply(input, moves)).toBe(expected)
  })

  test('already ordered layouts need no moves', () => {
    expect(planGroupsFirst(parse('pp1122..'))).toEqual([])
  })

  test('keeps the order of the groups', () => {
    const input = '.3.1.2.'
    expect(apply(input, planGroupsFirst(parse(input)))).toBe('312....')
  })
})
