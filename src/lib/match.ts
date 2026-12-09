import { inputPattern, isRegexPattern } from './helpers'
import { generateMatcherRegex } from './matcher-regex'
import type { GroupConfiguration } from './types'

export type CompiledGroup = {
  group: GroupConfiguration
  matchers: { pattern: string; regex: RegExp }[]
}

/**
 * Compile all patterns of all groups to regular expressions once,
 * skipping invalid ones
 */
export function compileGroups(groups: GroupConfiguration[]): CompiledGroup[] {
  return groups.map(group => ({
    group,
    matchers: group.matchers.flatMap(pattern => {
      try {
        return [{ pattern, regex: generateMatcherRegex(pattern) }]
      } catch {
        return []
      }
    }),
  }))
}

export type MatchResult = {
  index: number
  group: GroupConfiguration
  pattern: string
}

/**
 * Find the first group (in priority order) a URL belongs to,
 * mirroring the background worker's behavior
 */
export function findMatch(
  compiled: CompiledGroup[],
  url: string,
): MatchResult | undefined {
  for (let index = 0; index < compiled.length; index++) {
    for (const { pattern, regex } of compiled[index].matchers) {
      if (regex.test(url)) {
        return { index, group: compiled[index].group, pattern }
      }
    }
  }
  return undefined
}

/**
 * Derive a sensible pattern from a URL, used when dragging a tab onto a group
 */
export function patternFromUrl(rawUrl: string | undefined): string | undefined {
  const pattern = derivePattern(rawUrl)
  return pattern && isValidPattern(pattern) ? pattern : undefined
}

const inputPatternRegex = new RegExp(inputPattern)

/**
 * Check whether a string is a valid URL pattern or regular expression
 */
export function isValidPattern(pattern: string): boolean {
  if (!inputPatternRegex.test(pattern)) return false

  try {
    generateMatcherRegex(pattern)
    return true
  } catch {
    return false
  }
}

function derivePattern(rawUrl: string | undefined): string | undefined {
  if (!rawUrl) return undefined

  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return undefined
  }

  if (/^https?:$/.test(url.protocol)) return url.host
  if (/^(chrome|edge|brave|vivaldi):$/.test(url.protocol)) {
    return `${url.protocol}//${url.host || url.pathname.split('/')[0]}/*`
  }
  if (/^(chrome-|moz-)?extension:$/.test(url.protocol)) {
    return `${url.protocol}//${url.host}/*`
  }

  return rawUrl
}

export type PatternKind = 'regex' | 'wildcard' | 'scheme' | 'host'

/**
 * Categorize a pattern for display purposes
 */
export function getPatternKind(pattern: string): PatternKind {
  if (isRegexPattern(pattern)) return 'regex'
  if (pattern.includes('*')) return 'wildcard'
  if (pattern.includes('://')) return 'scheme'
  return 'host'
}

/**
 * Split pasted text into individual patterns
 */
export function splitPatterns(input: string): string[] {
  const trimmed = input.trim()
  // Regular expressions may contain commas and spaces, keep them intact
  if (isRegexPattern(trimmed)) return [trimmed]

  return trimmed
    .split(/[\s,]+/)
    .map(part => part.trim())
    .filter(Boolean)
}
