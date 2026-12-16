/**
 * Feature settings: plain data plus hand-written normalization.
 *
 * This module is imported by the background worker as well as by the UI, so it
 * must stay free of browser APIs and heavy dependencies.
 */
import { type GestureActions, defaultGestureActions, normalizeGestureActions } from '../lib/gestures'
import { type PageRule, type PreventScope, type SameTabChoice, type SiteRuleId, defaultDuplicateOptions, normalizePageRules, preventScopes, sameTabChoices, siteRuleIds } from '../lib/duplicates'
import { type LinkFormat, normalizeLinkFormat } from '../lib/links'
import { DEFAULT_STALE_DAYS, clampStaleDays } from '../lib/stale'
import { normalizeHosts } from '../lib/closing'
import { type TabRule, normalizeTabRules } from '../lib/tab-rules'
import { tabCountStyles, type TabCountStyle } from '../lib/tab-count'

export type CloseRule = {
  id: string
  name: string
  enabled: boolean
  /** Host suffixes, e.g. "zoom.us" matches zoom.us and *.zoom.us */
  hosts: string[]
  /** Only close when the URL path matches this regular expression (empty: any) */
  pathRegex: string
  /** Seconds to wait after the page finished loading */
  delaySeconds: number
}

/** How far back the command center searches history, in days */
export const historyDayChoices = [7, 30, 90, 365]

export const MIN_COLLAPSE_DELAY_SECONDS = 30
export const MAX_COLLAPSE_DELAY_SECONDS = 24 * 60 * 60

export type FeatureSettings = {
  /** Put tabs into groups by URL pattern (the groups themselves are stored separately) */
  autoGroup: { enabled: boolean }
  /** Keep every tab group in front of all ungrouped tabs */
  groupsFirst: { enabled: boolean }
  collapse: {
    enabled: boolean
    afterDelay: boolean
    delaySeconds: number
    onNewTab: boolean
    onTabClose: boolean
    othersOnSwitch: boolean
  }
  /** Keep the tabs of a group sorted, as configured on each group */
  tabSort: { enabled: boolean }
  tabCount: { enabled: boolean; style: TabCountStyle }
  /** Close pages that have served their purpose (e.g. the Zoom "launching" tab) */
  autoClose: { enabled: boolean; rules: CloseRule[] }
  /** When a page of a site opens: pin it, mute it, or move it to a window of its own */
  tabRules: { enabled: boolean; rules: TabRule[] }
  /** Keyboard shortcut that copies a clean link to the current page */
  share: { enabled: boolean; stripTracking: boolean; format: LinkFormat }
  /** Share a tab group with other people: a link (and a plain list of links) by email or the clipboard, and opening the links others send */
  groupShare: { enabled: boolean }
  /** Double-click an empty part of a page: a compass whose eight directions run actions (needs access to all sites) */
  gestures: { enabled: boolean; actions: GestureActions }
  /** Save a window or a group of tabs under a name and open it again later (the sessions are stored on this computer) */
  sessions: { enabled: boolean }
  /** Find tabs that show the same page and close the extras, when asked */
  duplicates: {
    enabled: boolean
    ignoreHash: boolean
    allWindows: boolean
    /** Built-in "same page" rules that are on (a Google Doc under any of its addresses is one page) */
    sites: SiteRuleId[]
    /** The user's own "same page" rules */
    rules: PageRule[]
    /** Opening a page that is already open switches to that tab instead (listens to navigations while on) */
    prevent: boolean
    /** Which pages prevention looks at: the sites with a rule plus `hosts`, or every site but `exceptHosts` */
    scope: PreventScope
    hosts: string[]
    exceptHosts: string[]
    /** A tab that already showed something and arrives at an open page: sent back, left alone, or closed */
    sameTab: SameTabChoice
  }
  /** Put tabs you have not used for a while away into a session */
  staleTabs: { enabled: boolean; days: number; skipGrouped: boolean; autoClose: boolean }
  /** Bookmarks organizer: duplicates, empty folders, dead links, sorting by your groups; only when you ask (needs the bookmarks permission) */
  bookmarks: { enabled: boolean }
  /** Once a day, asks GitHub for the latest release and tells you when there is a newer version (needs the notifications permission) */
  updateCheck: { enabled: boolean }
  /** Once a day (when something changed), a copy of everything outside the browser, which survives removing the extension */
  backup: {
    enabled: boolean
    /** A file in Downloads/Gambiarra (needs the downloads permission) */
    toDownloads: boolean
    /** A folder on this computer, through the backup helper (`make install-host`; needs the nativeMessaging permission) */
    toHelper: boolean
  }
  /** A search box on a shortcut: Gambiarra's tools and apps, open tabs, bookmarks and history (needs the bookmarks and history permissions) */
  commandCenter: {
    enabled: boolean
    /** Over the page you are on (an overlay), instead of a small window of its own */
    inPage: boolean
    /** What it searches */
    tools: boolean
    tabs: boolean
    bookmarks: boolean
    history: boolean
    /** Offer to send what was typed to the default search engine */
    web: boolean
    /** How far back history goes */
    historyDays: number
  }
  /** Type the keyword (`g`) and a space in the address bar: open tabs, bookmarks and history as you type (bookmarks and history need their permissions) */
  addressBar: { enabled: boolean; tabs: boolean; bookmarks: boolean; history: boolean; web: boolean }
  /**
   * Lets a local code assistant drive the browser. Only the on/off switch is a
   * synced setting; the capabilities are per device (storage.local),
   * so switching it on here never makes another computer start listening.
   */
  bridge: { enabled: boolean }
}

export type FeatureId = keyof FeatureSettings

export const featureIds = [
  'autoGroup',
  'groupsFirst',
  'collapse',
  'tabSort',
  'tabCount',
  'autoClose',
  'tabRules',
  'share',
  'groupShare',
  'gestures',
  'sessions',
  'duplicates',
  'staleTabs',
  'bookmarks',
  'updateCheck',
  'backup',
  'commandCenter',
  'addressBar',
  'bridge',
] as const satisfies readonly FeatureId[]

export const defaultCloseRules = (): CloseRule[] => [
  {
    id: 'zoom',
    name: 'Zoom launcher',
    enabled: true,
    hosts: ['zoom.us'],
    pathRegex: '^/(j|s|wc/join)/',
    delaySeconds: 10,
  },
]

export const defaultSettings = (): FeatureSettings => ({
  autoGroup: { enabled: false },
  groupsFirst: { enabled: false },
  collapse: {
    enabled: false,
    afterDelay: true,
    delaySeconds: 120,
    onNewTab: false,
    onTabClose: false,
    othersOnSwitch: false,
  },
  tabSort: { enabled: false },
  tabCount: { enabled: false, style: 'parentheses' },
  autoClose: { enabled: false, rules: defaultCloseRules() },
  tabRules: { enabled: false, rules: [] },
  share: { enabled: false, stripTracking: true, format: 'url' },
  groupShare: { enabled: false },
  gestures: { enabled: false, actions: defaultGestureActions() },
  sessions: { enabled: false },
  duplicates: { enabled: false, ...defaultDuplicateOptions(), sites: [...siteRuleIds], prevent: false, scope: 'sites', hosts: [], exceptHosts: [], sameTab: 'back' },
  staleTabs: { enabled: false, days: DEFAULT_STALE_DAYS, skipGrouped: true, autoClose: false },
  bookmarks: { enabled: false },
  updateCheck: { enabled: false },
  backup: { enabled: false, toDownloads: true, toHelper: false },
  commandCenter: { enabled: false, inPage: true, tools: true, tabs: true, bookmarks: true, history: true, web: true, historyDays: 90 },
  addressBar: { enabled: false, tabs: true, bookmarks: true, history: true, web: true },
  bridge: { enabled: false },
})

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

export function clampCollapseDelay(value: unknown) {
  const n = Math.round(Number(value))
  if (!Number.isFinite(n)) return defaultSettings().collapse.delaySeconds
  return Math.min(
    MAX_COLLAPSE_DELAY_SECONDS,
    Math.max(MIN_COLLAPSE_DELAY_SECONDS, n),
  )
}

function normalizeRule(raw: unknown): CloseRule | undefined {
  if (!isObject(raw)) return undefined
  const hosts = Array.isArray(raw.hosts) ? normalizeHosts(raw.hosts) : []
  if (!hosts.length) return undefined
  // An invalid expression is kept as typed: it matches nothing (see ruleFor), which is
  // the safe reading. Widening it to "match everything" would close pages by accident.
  const pathRegex = typeof raw.pathRegex === 'string' ? raw.pathRegex : ''
  const delay = Math.round(Number(raw.delaySeconds))
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : crypto.randomUUID(),
    name: typeof raw.name === 'string' ? raw.name : hosts[0],
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : true,
    hosts,
    pathRegex,
    delaySeconds: Number.isFinite(delay) ? Math.min(3600, Math.max(0, delay)) : 10,
  }
}

/** Fill in missing or invalid values, so that stored settings can evolve */
export function normalizeSettings(raw: unknown): FeatureSettings {
  const d = defaultSettings()
  const stored = isObject(raw) ? raw : {}
  const section = (key: FeatureId): Record<string, unknown> =>
    isObject(stored[key]) ? stored[key] : {}
  const bool = (s: Record<string, unknown>, k: string, fallback: boolean) =>
    typeof s[k] === 'boolean' ? s[k] : fallback

  const collapse = section('collapse')
  const tabCount = section('tabCount')
  const autoClose = section('autoClose')
  const share = section('share')
  const duplicates = section('duplicates')
  const staleTabs = section('staleTabs')
  const tabRules = section('tabRules')
  const commandCenter = section('commandCenter')

  return {
    autoGroup: { enabled: bool(section('autoGroup'), 'enabled', d.autoGroup.enabled) },
    groupsFirst: { enabled: bool(section('groupsFirst'), 'enabled', d.groupsFirst.enabled) },
    collapse: {
      enabled: bool(collapse, 'enabled', d.collapse.enabled),
      afterDelay: bool(collapse, 'afterDelay', d.collapse.afterDelay),
      delaySeconds: clampCollapseDelay(collapse.delaySeconds ?? d.collapse.delaySeconds),
      onNewTab: bool(collapse, 'onNewTab', d.collapse.onNewTab),
      onTabClose: bool(collapse, 'onTabClose', d.collapse.onTabClose),
      othersOnSwitch: bool(collapse, 'othersOnSwitch', d.collapse.othersOnSwitch),
    },
    tabSort: { enabled: bool(section('tabSort'), 'enabled', d.tabSort.enabled) },
    tabCount: {
      enabled: bool(tabCount, 'enabled', d.tabCount.enabled),
      style: tabCountStyles.includes(tabCount.style as TabCountStyle)
        ? (tabCount.style as TabCountStyle)
        : d.tabCount.style,
    },
    autoClose: {
      enabled: bool(autoClose, 'enabled', d.autoClose.enabled),
      rules: Array.isArray(autoClose.rules)
        ? autoClose.rules.flatMap(r => normalizeRule(r) ?? [])
        : d.autoClose.rules,
    },
    tabRules: {
      enabled: bool(tabRules, 'enabled', d.tabRules.enabled),
      rules: normalizeTabRules(tabRules.rules),
    },
    share: {
      enabled: bool(share, 'enabled', d.share.enabled),
      stripTracking: bool(share, 'stripTracking', d.share.stripTracking),
      format: normalizeLinkFormat(share.format),
    },
    groupShare: { enabled: bool(section('groupShare'), 'enabled', d.groupShare.enabled) },
    gestures: { enabled: bool(section('gestures'), 'enabled', d.gestures.enabled), actions: normalizeGestureActions(section('gestures').actions) },
    sessions: { enabled: bool(section('sessions'), 'enabled', d.sessions.enabled) },
    duplicates: {
      enabled: bool(duplicates, 'enabled', d.duplicates.enabled),
      ignoreHash: bool(duplicates, 'ignoreHash', d.duplicates.ignoreHash),
      allWindows: bool(duplicates, 'allWindows', d.duplicates.allWindows),
      sites: Array.isArray(duplicates.sites) ? siteRuleIds.filter(id => (duplicates.sites as unknown[]).includes(id)) : d.duplicates.sites,
      rules: normalizePageRules(duplicates.rules),
      prevent: bool(duplicates, 'prevent', d.duplicates.prevent),
      scope: preventScopes.includes(duplicates.scope as PreventScope) ? (duplicates.scope as PreventScope) : d.duplicates.scope,
      hosts: normalizeHosts(duplicates.hosts),
      exceptHosts: normalizeHosts(duplicates.exceptHosts),
      sameTab: sameTabChoices.includes(duplicates.sameTab as SameTabChoice) ? (duplicates.sameTab as SameTabChoice) : d.duplicates.sameTab,
    },
    staleTabs: {
      enabled: bool(staleTabs, 'enabled', d.staleTabs.enabled),
      days: clampStaleDays(staleTabs.days ?? d.staleTabs.days),
      skipGrouped: bool(staleTabs, 'skipGrouped', d.staleTabs.skipGrouped),
      autoClose: bool(staleTabs, 'autoClose', d.staleTabs.autoClose),
    },
    bookmarks: { enabled: bool(section('bookmarks'), 'enabled', d.bookmarks.enabled) },
    updateCheck: { enabled: bool(section('updateCheck'), 'enabled', d.updateCheck.enabled) },
    backup: {
      enabled: bool(section('backup'), 'enabled', d.backup.enabled),
      toDownloads: bool(section('backup'), 'toDownloads', d.backup.toDownloads),
      toHelper: bool(section('backup'), 'toHelper', d.backup.toHelper),
    },
    commandCenter: {
      enabled: bool(commandCenter, 'enabled', d.commandCenter.enabled),
      inPage: bool(commandCenter, 'inPage', d.commandCenter.inPage),
      tools: bool(commandCenter, 'tools', d.commandCenter.tools),
      tabs: bool(commandCenter, 'tabs', d.commandCenter.tabs),
      bookmarks: bool(commandCenter, 'bookmarks', d.commandCenter.bookmarks),
      history: bool(commandCenter, 'history', d.commandCenter.history),
      web: bool(commandCenter, 'web', d.commandCenter.web),
      historyDays: historyDayChoices.includes(Number(commandCenter.historyDays)) ? Number(commandCenter.historyDays) : d.commandCenter.historyDays,
    },
    addressBar: {
      enabled: bool(section('addressBar'), 'enabled', d.addressBar.enabled),
      tabs: bool(section('addressBar'), 'tabs', d.addressBar.tabs),
      bookmarks: bool(section('addressBar'), 'bookmarks', d.addressBar.bookmarks),
      history: bool(section('addressBar'), 'history', d.addressBar.history),
      web: bool(section('addressBar'), 'web', d.addressBar.web),
    },
    bridge: { enabled: bool(section('bridge'), 'enabled', d.bridge.enabled) },
  }
}
