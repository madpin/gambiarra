/**
 * Pure helpers around group configurations (no browser APIs, safe to unit test).
 * Validation is hand-written on purpose: this file is bundled into the
 * background worker, where every KB is parsed on every worker start.
 */
import { colors } from './colors'
import * as conflict from './conflict'
import { sortDirections, sortModes } from './group-sort'
import { inputPattern } from './helpers'
import { stripTabCount } from './tab-count'
import type { GroupColor, GroupConfiguration, GroupOptions } from './types'

export function defaultGroupOptions(): GroupOptions {
  return {
    strict: false,
    merge: false,
    dedicatedWindow: false,
    sort: 'none',
    sortDirection: 'asc',
    sortRegex: '',
  }
}

/** A predicate matching live tab groups (or configs) with the same title and color */
export function sameGroup(
  group: Partial<Pick<GroupConfiguration, 'title' | 'color'>>,
) {
  return (other: Partial<Pick<GroupConfiguration, 'title' | 'color'>>) =>
    other.color === group.color &&
    (other.title === group.title ||
      // Either side may be a live tab group carrying a tab count suffix
      (other.title !== undefined &&
        group.title !== undefined &&
        (stripTabCount(other.title) === group.title ||
          stripTabCount(group.title) === other.title)))
}

const patternRegex = new RegExp(inputPattern)
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null

/**
 * Coerce untrusted input (storage, import files) into a group configuration.
 * Missing options fall back to their defaults; anything unusable yields `undefined`.
 */
export function parseGroup(raw: unknown): GroupConfiguration | undefined {
  if (!isObject(raw)) return undefined
  const { id, title, color, options, matchers } = raw
  if (typeof title !== 'string') return undefined
  if (!(colors as readonly unknown[]).includes(color)) return undefined
  if (!Array.isArray(matchers)) return undefined

  const defaults = defaultGroupOptions()
  const o = isObject(options) ? options : {}
  const bool = (k: 'strict' | 'merge' | 'dedicatedWindow') =>
    typeof o[k] === 'boolean' ? o[k] : defaults[k]

  return {
    id: typeof id === 'string' && id ? id : crypto.randomUUID(),
    title,
    color: color as GroupConfiguration['color'],
    options: {
      strict: bool('strict'),
      merge: bool('merge'),
      dedicatedWindow: bool('dedicatedWindow'),
      sort: (sortModes as readonly unknown[]).includes(o.sort)
        ? (o.sort as GroupOptions['sort'])
        : defaults.sort,
      sortDirection: (sortDirections as readonly unknown[]).includes(
        o.sortDirection,
      )
        ? (o.sortDirection as GroupOptions['sortDirection'])
        : defaults.sortDirection,
      sortRegex: typeof o.sortRegex === 'string' ? o.sortRegex : '',
    },
    matchers: [
      ...new Set(
        matchers.filter(
          (m): m is string => typeof m === 'string' && patternRegex.test(m),
        ),
      ),
    ],
  }
}

/** Parse a list of groups, dropping invalid entries and duplicate IDs */
export function parseGroups(raw: unknown): GroupConfiguration[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const groups: GroupConfiguration[] = []
  for (const item of raw) {
    const group = parseGroup(item)
    if (!group) continue
    if (seen.has(group.id)) group.id = crypto.randomUUID()
    seen.add(group.id)
    groups.push(group)
  }
  return groups
}

/**
 * Merge imported groups into existing ones. Groups with the same title and
 * color are united (their patterns are combined), all others are appended
 * with fresh IDs so they can never clash.
 */
export function mergeGroups(
  existing: GroupConfiguration[],
  incoming: GroupConfiguration[],
) {
  const groups: GroupConfiguration[] = JSON.parse(JSON.stringify(existing))
  let added = 0
  let merged = 0

  for (const group of incoming) {
    const title = conflict.withoutMarker(group.title)
    const target = groups.find(
      candidate =>
        conflict.withoutMarker(candidate.title) === title &&
        candidate.color === group.color,
    )

    if (target) {
      const before = target.matchers.length
      target.matchers = [...new Set([...target.matchers, ...group.matchers])]
      if (target.matchers.length > before) merged++
    } else {
      groups.push({
        ...JSON.parse(JSON.stringify(group)),
        title,
        id: crypto.randomUUID(),
      })
      added++
    }
  }

  return { groups, added, merged }
}

/** A new, empty group configuration */
export const newGroup = (title = 'New group', matchers: string[] = [], color: GroupColor = 'blue'): GroupConfiguration => ({
  id: crypto.randomUUID(),
  title,
  color,
  options: defaultGroupOptions(),
  matchers,
})

/**
 * Move `list[from]` next to `list[to]`: before it, or after it when `after` is set.
 * Returns the same array when nothing moves.
 */
export function moveNextTo<T>(list: T[], from: number, to: number, after: boolean): T[] {
  let at = to + (after ? 1 : 0)
  if (from < at) at--
  if (at === from || from < 0 || from >= list.length || to < 0 || to >= list.length) return list
  const next = [...list]
  next.splice(at, 0, next.splice(from, 1)[0])
  return next
}
