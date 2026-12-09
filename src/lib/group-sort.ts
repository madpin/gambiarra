export const sortModes = ['none', 'title', 'url', 'domain', 'regex'] as const
export type SortMode = (typeof sortModes)[number]

export const sortDirections = ['asc', 'desc'] as const
export type SortDirection = (typeof sortDirections)[number]

export type SortOptions = {
  sort: SortMode
  sortDirection: SortDirection
  /** For mode "regex": matched against the URL, the first capture group (or the whole match) is the key */
  sortRegex: string
}

export type SortableTab = { id: number; title?: string; url?: string }

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
})

function domainOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** Compile the user's regex, `undefined` if it is empty or invalid */
export function compileSortRegex(source: string) {
  if (!source) return undefined
  try {
    return new RegExp(source)
  } catch {
    return undefined
  }
}

/** The key a tab is sorted by, `undefined` if it has none (sorted last) */
function sortKey(tab: SortableTab, options: SortOptions, regex?: RegExp) {
  const url = tab.url ?? ''
  switch (options.sort) {
    case 'title':
      return tab.title ?? url
    case 'url':
      return url
    case 'domain':
      return `${domainOf(url)}\u0000${url}`
    case 'regex': {
      const match = regex?.exec(url)
      return match ? (match[1] ?? match[0]) : undefined
    }
    default:
      return undefined
  }
}

/**
 * The tab IDs of one group in the order they should have, or `undefined`
 * if the group needs no sorting. The sort is stable, so tabs with equal
 * keys (and tabs without a key) keep their relative order.
 */
export function planGroupSort(
  tabs: SortableTab[],
  options: SortOptions,
): number[] | undefined {
  if (options.sort === 'none') return undefined
  const regex =
    options.sort === 'regex' ? compileSortRegex(options.sortRegex) : undefined
  if (options.sort === 'regex' && !regex) return undefined

  const direction = options.sortDirection === 'desc' ? -1 : 1
  const keyed = tabs.map(tab => ({ tab, key: sortKey(tab, options, regex) }))
  const sorted = [...keyed].sort((a, b) => {
    if (a.key === undefined || b.key === undefined) {
      return a.key === b.key ? 0 : a.key === undefined ? 1 : -1
    }
    return direction * collator.compare(a.key, b.key)
  })

  const ids = sorted.map(({ tab }) => tab.id)
  return ids.every((id, i) => id === tabs[i].id) ? undefined : ids
}
