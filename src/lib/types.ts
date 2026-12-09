import type { colors } from './colors'
import type { SortDirection, SortMode } from './group-sort'

export type GroupColor = (typeof colors)[number]

export type GroupOptions = {
  /** Remove tabs from the group when they navigate to a URL that no longer matches */
  strict: boolean
  /** Keep a single instance of the group across all windows */
  merge: boolean
  /** Keep the group in a window of its own */
  dedicatedWindow: boolean
  sort: SortMode
  sortDirection: SortDirection
  /** For sort mode "regex": first capture group (or whole match) of the URL is the key */
  sortRegex: string
}

export type GroupConfiguration = {
  id: string
  title: string
  color: GroupColor
  options: GroupOptions
  matchers: string[]
}
