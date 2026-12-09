import { expect, it } from 'vitest'
import { defaultGroupOptions, mergeGroups, parseGroup, parseGroups } from '../groups'
import type { GroupConfiguration } from '../types'

const group = (title: string, color: GroupConfiguration['color'], matchers: string[]): GroupConfiguration => ({
  id: crypto.randomUUID(),
  title,
  color,
  matchers,
  options: defaultGroupOptions(),
})

it('unites patterns of groups with the same title & color', () => {
  const existing = [group('Work', 'blue', ['github.com'])]
  const result = mergeGroups(existing, [group('Work', 'blue', ['github.com', 'gitlab.com'])])

  expect(result.groups).toHaveLength(1)
  expect(result.groups[0].matchers).toEqual(['github.com', 'gitlab.com'])
  expect(result.groups[0].id).toBe(existing[0].id)
  expect(result).toMatchObject({ added: 0, merged: 1 })
})

it('appends other groups with fresh IDs', () => {
  const shared = group('LAN', 'cyan', ['192.*'])
  const result = mergeGroups([shared], [{ ...shared, color: 'red' }, group('Work', 'blue', [])])

  expect(result.groups.map(({ title, color }) => `${title}/${color}`)).toEqual(['LAN/cyan', 'LAN/red', 'Work/blue'])
  expect(new Set(result.groups.map(({ id }) => id)).size).toBe(3)
  expect(result).toMatchObject({ added: 2, merged: 0 })
})

it('does not mutate its inputs', () => {
  const existing = [group('Work', 'blue', ['a.com'])]
  mergeGroups(existing, [group('Work', 'blue', ['b.com'])])
  expect(existing[0].matchers).toEqual(['a.com'])
})

it('accepts export files of the original Auto-Group Tabs extension', () => {
  // Older exports lack the newer options
  const parsed = parseGroups([
    { id: crypto.randomUUID(), title: 'Docs', color: 'purple', matchers: ['*.example.com'], options: { strict: true, merge: false } },
  ])
  expect(parsed[0].options).toEqual({ ...defaultGroupOptions(), strict: true })
})

it('drops unusable entries and invalid patterns instead of failing the whole import', () => {
  expect(parseGroup('nope')).toBeUndefined()
  expect(parseGroup({ title: 'x', color: 'teal', matchers: [] })).toBeUndefined()
  expect(parseGroup({ title: 'x', color: 'red', matchers: ['example.com', '://', 3, 'example.com'] })?.matchers).toEqual([
    'example.com',
  ])
})

it('replaces duplicate IDs', () => {
  const id = crypto.randomUUID()
  const parsed = parseGroups([
    { id, title: 'a', color: 'red', matchers: [] },
    { id, title: 'b', color: 'red', matchers: [] },
  ])
  expect(new Set(parsed.map(g => g.id)).size).toBe(2)
})
