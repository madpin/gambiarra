/**
 * Tab rules: when a page of a site opens, pin it, mute it, or move it to a window of its own. Pure (no browser
 * APIs), unit tested; the feature in `features/tab-rules` applies the plan.
 *
 * A rule acts once per tab: unpin a tab it pinned and it stays unpinned, even when you navigate within the site.
 */
import { type HostRule, normalizeHosts } from './closing'

export type TabRule = HostRule & {
  id: string
  name: string
  pin: boolean
  mute: boolean
  /** Keep the site's tabs together in one window of their own (made when the first one opens) */
  ownWindow: boolean
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

export const newTabRule = (id: string = crypto.randomUUID()): TabRule => ({
  id,
  name: 'New rule',
  enabled: true,
  hosts: ['example.com'],
  pathRegex: '',
  pin: true,
  mute: false,
  ownWindow: false,
})

/** One stored rule, or undefined when it names no site. An invalid regular expression is kept: it matches nothing. */
export function normalizeTabRule(raw: unknown): TabRule | undefined {
  if (!isObject(raw)) return undefined
  const hosts = normalizeHosts(raw.hosts)
  if (!hosts.length) return undefined
  const bool = (k: string, fallback: boolean) => (typeof raw[k] === 'boolean' ? (raw[k] as boolean) : fallback)
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : crypto.randomUUID(),
    name: typeof raw.name === 'string' ? raw.name.slice(0, 80) : hosts[0],
    enabled: bool('enabled', true),
    hosts,
    pathRegex: typeof raw.pathRegex === 'string' ? raw.pathRegex : '',
    pin: bool('pin', false),
    mute: bool('mute', false),
    ownWindow: bool('ownWindow', false),
  }
}

export function normalizeTabRules(raw: unknown): TabRule[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  return raw.flatMap(r => {
    const rule = normalizeTabRule(r)
    if (!rule || seen.has(rule.id)) return []
    seen.add(rule.id)
    return [rule]
  })
}

/** A rule that is on and would do something */
export const isActive = (rule: TabRule) => rule.enabled && (rule.pin || rule.mute || rule.ownWindow)

export function describeTabRule(rule: TabRule): string {
  const parts = [rule.pin && 'pin it', rule.mute && 'mute it', rule.ownWindow && 'move it to its own window'].filter(Boolean)
  return parts.length ? parts.join(', ') : 'does nothing yet'
}

/**
 * Where a tab goes for a rule with `ownWindow`:
 * - `stay`: it already is in the rule's window (or the rule does not move tabs)
 * - `existing`: move it to the rule's window, which is open
 * - `adopt`: it is alone in its window, so that window becomes the rule's
 * - `new`: open a window for it
 */
export type WindowPlan = 'stay' | 'existing' | 'adopt' | 'new'

export function planWindow(rule: Pick<TabRule, 'ownWindow'>, tabWindowId: number, ruleWindowId: number | undefined, tabsInTabWindow: number): WindowPlan {
  if (!rule.ownWindow) return 'stay'
  if (ruleWindowId === tabWindowId) return 'stay'
  if (ruleWindowId !== undefined) return 'existing'
  return tabsInTabWindow <= 1 ? 'adopt' : 'new'
}

/** The navigation filter for `webNavigation`: only sites some active rule names (undefined: nothing to watch) */
export function navigationFilter(rules: readonly TabRule[]): { url: { hostSuffix: string }[] } | undefined {
  const hosts = [...new Set(rules.filter(isActive).flatMap(r => r.hosts))]
  return hosts.length ? { url: hosts.map(hostSuffix => ({ hostSuffix })) } : undefined
}

/** The match patterns for `tabs.query` that find the open tabs of those sites */
export const tabQueryUrls = (rules: readonly TabRule[]) =>
  [...new Set(rules.filter(isActive).flatMap(r => r.hosts))].flatMap(h => [`*://*.${h}/*`, `*://${h}/*`])
