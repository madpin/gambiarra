/**
 * Matching URLs against the configured groups. This is the hottest path of the
 * extension (it runs for every changed tab), so results are memoized per URL
 * and the cache is dropped whenever the configuration changes.
 */
import { loadGroups } from '../../core/store'
import { compileGroups, findMatch, type CompiledGroup } from '../../lib/match'
import type { GroupConfiguration } from '../../lib/types'

const MATCH_CACHE_LIMIT = 5_000

let loaded: Promise<CompiledGroup[]> | undefined
const matchCache = new Map<string, number>()

export function invalidateGroups() {
  loaded = undefined
  matchCache.clear()
}

export function getCompiledGroups() {
  loaded ??= loadGroups().then(compileGroups)
  return loaded
}

export async function getGroups(): Promise<GroupConfiguration[]> {
  return (await getCompiledGroups()).map(c => c.group)
}

/** The group a URL belongs to, or `undefined` */
export async function groupForUrl(url: string) {
  const compiled = await getCompiledGroups()
  if (matchCache.size > MATCH_CACHE_LIMIT) matchCache.clear()

  let index = matchCache.get(url)
  if (index === undefined) {
    index = findMatch(compiled, url)?.index ?? -1
    matchCache.set(url, index)
  }
  return index === -1 ? undefined : compiled[index].group
}
