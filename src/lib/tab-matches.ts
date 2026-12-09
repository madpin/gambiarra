/** How many open tabs each group and pattern catches right now, the way the background worker decides it. */
import { type CompiledGroup, findMatch } from './match'

export type TabMatches = {
  /** Tabs that end up in the group (first matching group wins) */
  byGroup: Map<string, number>
  /** Tabs caught by this pattern of this group, keyed `groupId\n pattern` */
  byPattern: Map<string, number>
  /** Tabs that match some group */
  matched: number
}

export const patternKey = (groupId: string, pattern: string) => `${groupId}\n${pattern}`

export function countMatches(compiled: CompiledGroup[], urls: readonly string[]): TabMatches {
  const result: TabMatches = { byGroup: new Map(), byPattern: new Map(), matched: 0 }
  for (const url of urls) {
    const hit = findMatch(compiled, url)
    if (!hit) continue
    result.matched++
    result.byGroup.set(hit.group.id, (result.byGroup.get(hit.group.id) ?? 0) + 1)
    const key = patternKey(hit.group.id, hit.pattern)
    result.byPattern.set(key, (result.byPattern.get(key) ?? 0) + 1)
  }
  return result
}
