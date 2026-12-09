/**
 * Browser bridge: which calls a code assistant may make, and how they are logged.
 *
 * Pure logic, no browser APIs, so it is unit tested and importable from the UI.
 * The bridge is deny-by-default: a call is allowed only when the capability that
 * owns its API was switched on by the user.
 */

import { type Recipe, normalizeRecipes } from './recipes'

export type CapabilityId =
  | 'tabs'
  | 'read'
  | 'page'
  | 'bookmarks'
  | 'history'
  | 'cookies'
  | 'downloads'
  | 'system'
  | 'extensions'
  | 'browsingData'
  | 'settings'
  | 'misc'
  | 'config'
  | 'recipes'
  | 'ask'
  | 'inbox'

export type Capability = {
  id: CapabilityId
  title: string
  description: string
  /** Wording for the permission prompt: what an assistant could do with it */
  risk: 'low' | 'medium' | 'high'
  /** `chrome.<namespace>` APIs it unlocks (matched on the first path segment, or `system.x`) */
  namespaces: string[]
  /** Extension helpers (`ext.<name>`) it unlocks */
  helpers?: string[]
  /** Optional permissions requested when it is switched on (none: already granted) */
  permissions: string[]
  /**
   * Permissions Chromium does not allow to be optional (`debugger`, `proxy`): they
   * must be in the manifest at install time, which only the "full" build does
   * (`make build-full`). Without them the capability is unavailable.
   */
  requires?: string[]
  /** Optional host permissions requested when it is switched on */
  origins?: string[]
}

export const capabilities: readonly Capability[] = [
  {
    id: 'tabs',
    title: 'Tabs and windows',
    description: 'List, open, move, group and navigate tabs, windows and tab groups, and wait until a tab you sign in to moves on. No page content.',
    risk: 'low',
    namespaces: ['tabs', 'windows', 'tabGroups', 'webNavigation'],
    // waitSignin only watches a tab's address until it leaves a sign-in page (what tabs.get already shows)
    helpers: ['waitSignin'],
    permissions: [],
  },
  {
    id: 'read',
    title: 'Read page content',
    description:
      'Get the text of a page without ads and menus, the text you have selected on it, its relevant images, an outline of it (headings, forms, buttons, links; never what is typed into a field) and its data (tables, JSON-LD, microdata, meta tags), from tabs you have open, or from an address it opens in a background tab and closes again (when tabs are allowed too). Also page APIs: named lists of what to read from a kind of page, which assistants may save and run. Reaches everything you are logged in to, but cannot click or type.',
    risk: 'high',
    namespaces: [],
    // Page APIs only name selectors to read from pages this capability reaches anyway: saving or deleting one changes no access
    helpers: ['content', 'images', 'snapshot', 'visit', 'selection', 'data', 'pageApis', 'pageApi', 'pageApiTry', 'pageApiSave', 'pageApiDelete'],
    permissions: [],
    origins: ['<all_urls>'],
  },
  {
    id: 'page',
    title: 'Read and drive pages',
    description:
      'Run JavaScript in a tab, take screenshots, click and type through the DevTools protocol, see which JSON a page loads from its own site and fetch from that site with your session. Reaches everything you are logged in to. Chrome shows a “debugging this browser” banner while it is in use.',
    risk: 'high',
    // Not the raw `debugger` API: it can attach to the extension's own worker and pages
    namespaces: [],
    // apiDiscover records the JSON a tab loads (shapes, not bodies); pageFetch GETs from the tab's own origin only
    helpers: ['eval', 'screenshot', 'cdp', 'apiDiscover', 'pageFetch'],
    permissions: [],
    requires: ['debugger'],
  },
  {
    id: 'bookmarks',
    title: 'Bookmarks and reading list',
    description:
      'Read, add, move and edit bookmarks and the reading list. Also the bookmarks organizer: find duplicates, empty folders and links that are gone, sort loose bookmarks into folders by your tab groups, and remove bookmarks so that you can put them back.',
    risk: 'medium',
    namespaces: ['bookmarks', 'readingList'],
    // The organizer's work (features/bookmarks/store.ts): removals go through its list of removed bookmarks, so they can be undone
    helpers: ['bookmarksReport', 'bookmarksRemoved', 'bookmarksRemove', 'bookmarksRemoveEmptyFolders', 'bookmarksRestore', 'bookmarksSort'],
    permissions: ['bookmarks', 'readingList'],
  },
  {
    id: 'history',
    title: 'History and recent tabs',
    description: 'Search browsing history, most visited sites and recently closed tabs and windows.',
    risk: 'medium',
    namespaces: ['history', 'topSites', 'sessions'],
    permissions: ['history', 'topSites', 'sessions'],
  },
  {
    id: 'cookies',
    title: 'Cookies',
    description: 'Read and change cookies for every site. Cookies can hold login sessions.',
    risk: 'high',
    namespaces: ['cookies'],
    permissions: ['cookies'],
    origins: ['<all_urls>'],
  },
  {
    id: 'downloads',
    title: 'Downloads',
    description: 'Start, list, pause and cancel downloads.',
    risk: 'medium',
    namespaces: ['downloads'],
    permissions: ['downloads'],
  },
  {
    id: 'system',
    title: 'System information',
    description: 'CPU, memory, displays, storage devices, power and idle state.',
    risk: 'low',
    namespaces: ['system', 'power', 'idle'],
    permissions: ['system.cpu', 'system.display', 'system.memory', 'system.storage', 'power', 'idle'],
  },
  {
    id: 'extensions',
    title: 'Manage extensions',
    description: 'List installed extensions, and enable or disable them.',
    risk: 'high',
    namespaces: ['management'],
    permissions: ['management'],
  },
  {
    id: 'browsingData',
    title: 'Clear browsing data',
    description: 'Delete history, cache, cookies and other site data.',
    risk: 'high',
    namespaces: ['browsingData'],
    permissions: ['browsingData'],
  },
  {
    id: 'settings',
    title: 'Browser settings',
    description: 'Privacy, proxy and per-site content settings.',
    risk: 'high',
    namespaces: ['privacy', 'proxy', 'contentSettings'],
    // proxy can't be optional: it works in the full build only
    permissions: ['privacy', 'contentSettings'],
  },
  {
    id: 'misc',
    title: 'Search, notifications, favicons',
    description: 'Run a search with the default search engine, show notifications, fetch favicons.',
    risk: 'low',
    namespaces: ['search', 'notifications', 'favicon'],
    helpers: ['favicon'],
    permissions: ['search', 'notifications', 'favicon'],
  },
  {
    id: 'config',
    title: 'Gambiarra settings',
    description:
      'Read Gambiarra’s own configuration, and change its groups and feature settings. Cannot touch the browser bridge itself or switch on a feature that needs a permission you have not given.',
    risk: 'medium',
    namespaces: [],
    helpers: ['configGet', 'configSet', 'groupsUpsert', 'groupsSet'],
    permissions: [],
  },
  {
    id: 'recipes',
    title: 'Run your recipes',
    description:
      'Run the named tidy-up recipes you wrote below (for example “close duplicates, then save and close tabs unused for two weeks”). It can only list and run them, not make or change them. Whatever they close is saved to a session first.',
    risk: 'medium',
    namespaces: [],
    helpers: ['recipes', 'recipeRun', 'recipePlan'],
    permissions: [],
  },
  {
    id: 'ask',
    title: 'Ask you in the browser',
    description:
      'Show you a question in a small window of Gambiarra’s, with a few answers to pick from, and get your choice back. One question at a time; it sees nothing else, and closing the window is a no.',
    risk: 'low',
    namespaces: [],
    helpers: ['ask'],
    permissions: [],
  },
  {
    id: 'inbox',
    title: 'Things you send to assistants',
    description:
      'Read the pages, the selected text and the notes you send to assistants yourself (from the popup, a compass gesture or a shortcut), and remove them once read. Nothing you did not send.',
    risk: 'low',
    namespaces: [],
    // `inbox` with take removes what it returns: the assistant consumes its queue (logged like every call, not confirmed)
    helpers: ['inbox', 'inboxDone'],
    permissions: [],
  },
]

export const capabilityIds = capabilities.map(c => c.id)
export const capabilityById = (id: string) => capabilities.find(c => c.id === id)

/** Helpers that need no capability: they don't touch any browsing data */
const FREE_HELPERS = ['ping', 'reload', 'capabilities']

/** Calls that destroy something. Refused unless the caller passes `confirm`, after asking the user. */
const NEEDS_CONFIRM = [
  /^bookmarks\.(remove|removeTree)$/,
  // Can be put back (bookmarksRestore), but still deletes: the same yes as bookmarks.remove
  /^ext\.(bookmarksRemove|bookmarksRemoveEmptyFolders)$/,
  /^tabs\.remove$/,
  /^windows\.remove$/,
  /^history\.(deleteAll|deleteRange|deleteUrl)$/,
  /^browsingData\./,
  /^cookies\.remove$/,
  /^management\.(setEnabled|uninstall|uninstallSelf)$/,
  /^downloads\.(erase|removeFile)$/,
  /^readingList\.removeEntry$/,
  // Replaces the whole list of groups, so it can delete some
  /^ext\.groupsSet$/,
  /^(privacy|proxy|contentSettings)\..*\.(set|clear)$/,
]

/**
 * Calls that need one of several capabilities on top of their own. `captureVisibleTab` works on
 * any page once a capability grants site access, which would include the extension's own settings
 * page, so it is only for those who may read pages.
 */
const NEEDS_ANY: Record<string, CapabilityId[]> = {
  'tabs.captureVisibleTab': ['read', 'page'],
  // Opens a tab of its own and closes it again: reading pages is not enough, it acts on the tab strip too
  'ext.visit': ['tabs'],
  // A page API is read like a visit: in a tab of its own
  'ext.pageApi': ['tabs'],
  // Tries a definition on a tab id, or on an address in a tab of its own: tabs either way (finding the tab id needs them too)
  'ext.pageApiTry': ['tabs'],
}

export const needsConfirm = (path: string) => NEEDS_CONFIRM.some(re => re.test(path))

export type Verdict =
  | { ok: true; capability?: CapabilityId }
  | { ok: false; reason: 'capability-off' | 'unknown-api' | 'needs-confirm'; capability?: CapabilityId; message: string }

const PATH_RE = /^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z][A-Za-z0-9]*)+$/

/** The capability that owns a call path (`tabs.query`, `system.cpu.getInfo`, `ext.eval`) */
export function capabilityFor(path: string): Capability | 'free' | undefined {
  if (!PATH_RE.test(path)) return undefined
  const [first, second] = path.split('.')
  if (first === 'ext') {
    if (FREE_HELPERS.includes(second)) return 'free'
    return capabilities.find(c => c.helpers?.includes(second))
  }
  return capabilities.find(c => c.namespaces.includes(first))
}

export function checkCall(path: string, enabled: readonly string[], confirm: boolean): Verdict {
  const owner = capabilityFor(path)
  if (owner === undefined)
    return { ok: false, reason: 'unknown-api', message: `${path} is not an API the bridge can call` }
  if (owner !== 'free' && !enabled.includes(owner.id)) {
    return {
      ok: false,
      reason: 'capability-off',
      capability: owner.id,
      message: `The "${owner.title}" capability is off. Ask the user to enable it in Gambiarra, Browser bridge.`,
    }
  }
  const alternatives = NEEDS_ANY[path]
  if (alternatives && !alternatives.some(id => enabled.includes(id))) {
    const first = capabilityById(alternatives[0])!
    return {
      ok: false,
      reason: 'capability-off',
      capability: first.id,
      message: `${path} needs the "${first.title}" capability. Ask the user to enable it in Gambiarra, Browser bridge.`,
    }
  }
  if (!confirm && needsConfirm(path)) {
    return {
      ok: false,
      reason: 'needs-confirm',
      capability: owner === 'free' ? undefined : owner.id,
      message: `${path} is destructive: ask the user, then repeat the call with confirm=true (or with ask=true, --ask, to have the user confirm it in the browser)`,
    }
  }
  return { ok: true, capability: owner === 'free' ? undefined : owner.id }
}

/** The capabilities this build of the extension can offer (see `requires`) */
export const availableCapabilities = (manifestPermissions: readonly string[]) =>
  capabilities.filter(c => (c.requires ?? []).every(p => manifestPermissions.includes(p)))

/**
 * Pages the page helpers must never touch: the extension's own pages (they hold the
 * token and the capability list) and the browser's internal ones. Checked on every call,
 * so navigating a tab there (`Page.navigate`, `tabs.update`) does not get around it.
 */
export const isProtectedUrl = (url: string | undefined) =>
  !url || /^(chrome|chrome-extension|moz-extension|chrome-untrusted|chrome-search|devtools|edge|about|view-source|file):/i.test(url) && !/^about:blank$/i.test(url)

/**
 * A tab the page helpers must not touch: what it shows, or what it is navigating to, is protected. Both are checked,
 * because while a navigation is pending `url` is still the old page and only `pendingUrl` has the new one.
 */
export const isProtectedTab = (tab: { url?: string; pendingUrl?: string }) => isProtectedUrl(tab.url) || (!!tab.pendingUrl && isProtectedUrl(tab.pendingUrl))

/**
 * Put in front of an expression run in a page (ext.eval, Runtime.evaluate through ext.cdp). It runs in the same context
 * and the same turn as the expression, so it cannot be raced the way a check of the tab's address can: the tab may
 * have committed a navigation to a protected page between that check and the call.
 */
export const PAGE_GUARD =
  "{ const p = location.protocol; if (!(p === 'http:' || p === 'https:' || (/^(about|data|blob):$/.test(p) && !/^(chrome|moz|edge|devtools|file)/.test(String(self.origin))))) throw new Error('Refused: extension pages, browser pages and local files are off limits') }\n"

/**
 * DevTools protocol methods `ext.cdp` refuses, because they reach past the page shown now: code set up to run in the next
 * documents (which would include the extension's own pages, where a navigation can take the tab), breakpoint conditions,
 * rewriting what the browser loads, other targets, and other sites' or the extension's stored data.
 */
const CDP_REFUSED_DOMAINS = ['Debugger', 'Fetch', 'Target', 'Browser', 'Storage', 'DOMStorage', 'IndexedDB', 'CacheStorage', 'ServiceWorker', 'BackgroundService', 'Extensions']
const CDP_REFUSED_METHODS = ['Page.addScriptToEvaluateOnNewDocument', 'Page.addScriptToEvaluateOnLoad', 'Runtime.compileScript', 'Runtime.runScript', 'Network.setRequestInterception', 'Network.continueInterceptedRequest']

/**
 * Whether `cdp()` may send this method, and the params to send: an expression or a function sent to run in the page
 * starts with PAGE_GUARD. Null when it is refused.
 */
export function guardCdp(method: string, params: Record<string, unknown>): Record<string, unknown> | null {
  if (CDP_REFUSED_METHODS.includes(method) || CDP_REFUSED_DOMAINS.includes(method.split('.')[0])) return null
  if (method === 'Runtime.evaluate' && typeof params.expression === 'string') return { ...params, expression: PAGE_GUARD + params.expression }
  if (method === 'Runtime.callFunctionOn' && typeof params.functionDeclaration === 'string') {
    return { ...params, functionDeclaration: `function (...args) {\n${PAGE_GUARD}return (${params.functionDeclaration}\n).apply(this, args)\n}` }
  }
  return params
}

/** Where a page tool acted, for the log: origin and path, never the query or fragment (they hold tokens) */
export function describeTarget(url: string | undefined) {
  if (!url) return undefined
  try {
    const u = new URL(url)
    return /^https?:$/.test(u.protocol) ? `${u.origin}${u.pathname}` : `${u.protocol}//${u.host}`
  } catch {
    return undefined
  }
}

/** Permissions needed for a set of capabilities, without those another one still needs */
export function permissionsFor(ids: readonly string[]) {
  const permissions = new Set<string>()
  const origins = new Set<string>()
  for (const id of ids) {
    const c = capabilityById(id)
    c?.permissions.forEach(p => permissions.add(p))
    c?.origins?.forEach(o => origins.add(o))
  }
  return { permissions: [...permissions], origins: [...origins] }
}

// --- Configuration (stored per device, in storage.local) --------------------

/** The native messaging host's name: the browser starts it when the bridge is on (see bridge/host.mjs) */
export const HOST_NAME = 'dev.madpin.gambiarra'

/** Needed to start the helper. Optional: asked for when the bridge is set up. */
export const NATIVE_PERMISSION = 'nativeMessaging'

export type BridgeConfig = {
  /** The set-up wizard was completed on this device */
  setUp: boolean
  capabilities: CapabilityId[]
  /** The recipes the user wrote (see lib/recipes). Kept here, with the capabilities, so assistants cannot change them. */
  recipes: Recipe[]
  /**
   * Destructive calls (and recipes that need a yes) are confirmed by the user in a window of the browser, never by
   * the assistant's `confirm` (see lib/ask). Here, with the capabilities, so an assistant cannot switch it off.
   */
  confirmInBrowser: boolean
  /**
   * Tabs an assistant opens go into a tab group called "Assistant" in their window (see lib/own-tabs). On unless the
   * user switched it off; here, with the capabilities, so an assistant cannot change it.
   */
  groupAssistantTabs: boolean
  /**
   * Per assistant limits: client name (see clientKey) to the capabilities that client may use. Never wider than the
   * global ticks (see effectiveCapabilities). Names are chosen by the programs themselves, so these guard against
   * mistakes; the global ticks are the lock.
   */
  clients: Record<string, CapabilityId[]>
  /** What a client without a rule of its own gets: 'all' (everything ticked above) or only these */
  otherClients: 'all' | CapabilityId[]
}

export const defaultBridgeConfig = (): BridgeConfig => ({ setUp: false, capabilities: ['tabs'], recipes: [], confirmInBrowser: false, groupAssistantTabs: true, clients: {}, otherClients: 'all' })

/** At most this many per assistant rules are kept */
export const MAX_CLIENT_RULES = 50

const pickIds = (value: unknown): CapabilityId[] => (Array.isArray(value) ? capabilityIds.filter(id => value.includes(id)) : [])

function normalizeClients(raw: unknown): Record<string, CapabilityId[]> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {}
  // No prototype: a client may call itself "constructor" or "__proto__"
  const out: Record<string, CapabilityId[]> = Object.create(null)
  for (const [name, ids] of Object.entries(raw)) {
    const key = clientKey(name)
    if (!ruleName(key) || !Array.isArray(ids) || hasRule(out, key)) continue
    out[key] = pickIds(ids)
    if (Object.keys(out).length >= MAX_CLIENT_RULES) break
  }
  return { ...out }
}

/** A name a rule can be kept under: not "unknown" (no name sent) and not "__proto__", which an object cannot hold safely */
export const ruleName = (key: string) => key !== 'unknown' && key !== '__proto__'

/** Whether a client has a rule of its own: never an inherited property (a client may be called "constructor") */
export const hasRule = (clients: Record<string, CapabilityId[]>, key: string) => Object.prototype.hasOwnProperty.call(clients, key)

/** The client's own rule, or undefined */
export const ownRule = (clients: Record<string, CapabilityId[]>, key: string) => (hasRule(clients, key) && Array.isArray(clients[key]) ? clients[key] : undefined)

export function normalizeBridgeConfig(raw: unknown): BridgeConfig {
  const d = defaultBridgeConfig()
  if (typeof raw !== 'object' || raw === null) return d
  const r = raw as Record<string, unknown>
  return {
    setUp: r.setUp === true,
    capabilities: Array.isArray(r.capabilities) ? capabilityIds.filter(id => (r.capabilities as unknown[]).includes(id)) : d.capabilities,
    recipes: normalizeRecipes(r.recipes),
    confirmInBrowser: r.confirmInBrowser === true,
    groupAssistantTabs: r.groupAssistantTabs !== false,
    clients: normalizeClients(r.clients),
    otherClients: Array.isArray(r.otherClients) ? pickIds(r.otherClients) : 'all',
  }
}

// --- Per assistant limits ---------------------------------------------------

/** How a client name is compared with the rules: cleaned like the log does it, and lowercase */
export const clientKey = (value: unknown) => cleanClient(value).toLowerCase()

/** The rule that applies to a client: its own, or the one for other clients ('all': none) */
export function clientRule(config: Pick<BridgeConfig, 'clients' | 'otherClients'>, client: unknown): { own: boolean; rule: 'all' | CapabilityId[] } {
  const rule = ownRule(config.clients, clientKey(client))
  return { own: rule !== undefined, rule: rule ?? config.otherClients }
}

/**
 * What a client may use now: the global ticks, narrowed by the rule that applies to it (never wider). `limitedByRule`
 * says a rule applies (its own, or a list for other clients), whether or not it removes anything from today's ticks.
 */
export function effectiveCapabilities(config: Pick<BridgeConfig, 'capabilities' | 'clients' | 'otherClients'>, client: unknown) {
  const { own, rule } = clientRule(config, client)
  const capabilities = rule === 'all' ? [...config.capabilities] : config.capabilities.filter(id => rule.includes(id))
  return { capabilities, limitedByRule: rule !== 'all', ownRule: own }
}

const titles = (ids: readonly string[]) => (ids.length ? ids.map(id => `"${capabilityById(id)?.title ?? id}"`).join(', ') : 'nothing')

/**
 * checkCall for one client: on its effective capabilities. A refusal that only the client's rule causes says so, with
 * the same code (`capability-off`): ticking the capability globally would not help, the user has to widen the rule.
 */
export function checkCallFor(path: string, config: Pick<BridgeConfig, 'capabilities' | 'clients' | 'otherClients'>, client: unknown, confirm: boolean): Verdict {
  const { capabilities: effective, ownRule } = effectiveCapabilities(config, client)
  const verdict = checkCall(path, effective, confirm)
  if (verdict.ok || verdict.reason !== 'capability-off' || !checkCall(path, config.capabilities, true).ok) return verdict
  const name = cleanClient(client)
  const who = ownRule ? name : `assistants without a rule of their own (like ${name})`
  return {
    ...verdict,
    message: `The user limited ${who} to ${titles(effective)}; ${path} needs ${titles(verdict.capability ? [verdict.capability] : [])}. Ask them to allow it for ${name} in Gambiarra, Browser bridge, Per assistant (ticking it globally is not enough).`,
  }
}

/** The client names the settings offer rules for: those with a rule, and those seen in the activity log */
export function knownClients(config: Pick<BridgeConfig, 'clients'>, log: readonly Pick<LogEntry, 'client'>[]) {
  const names = new Set(Object.keys(config.clients))
  for (const e of log) {
    const key = clientKey(e.client)
    if (ruleName(key)) names.add(key)
  }
  return [...names].sort()
}

/** `ext.capabilities`: what this client may do now, as an assistant needs to plan (nothing about other clients) */
export function describeAccess(config: BridgeConfig, client: unknown, available: readonly Capability[] = capabilities) {
  const { capabilities: on, limitedByRule } = effectiveCapabilities(config, client)
  return {
    client: cleanClient(client),
    capabilities: available.map(c => ({ id: c.id, title: c.title, on: on.includes(c.id) })),
    limitedByRule,
    ...(config.confirmInBrowser ? { confirmInBrowser: true } : {}),
    ...(on.includes('recipes') ? { recipes: config.recipes.length } : {}),
  }
}

/** Live state of the link to the helper, kept in storage.session so the settings can show it */
export type BridgeLink = { state: 'connected' | 'down'; error?: string; at: number }

/** What a failed start of the helper means for the user, in plain words */
export function explainLinkError(error: string | undefined) {
  if (!error) return 'The helper stopped.'
  if (/not found/i.test(error)) return 'The browser cannot find the helper. Install it once with: make install-host'
  if (/forbidden/i.test(error)) return 'The helper does not allow this extension. Run make install-host again.'
  if (/exited|Native host has exited/i.test(error)) return 'The helper started and stopped. Check ~/.local/state/gambiarra/host.log'
  return error
}

// --- Activity log -----------------------------------------------------------

export type LogEntry = {
  time: number
  client: string
  path: string
  /** Truncated JSON of the arguments */
  args: string
  /** `browser`: the user said yes in the browser's ask window (not the assistant's `confirm`) */
  confirm: boolean | 'browser'
  outcome: 'ok' | 'error' | 'refused'
  /** The page a page tool acted on (origin and path) */
  target?: string
  error?: string
  ms: number
}

export const LOG_LIMIT = 300
const ARG_LIMIT = 300

/** Arguments for the log, shortened so `eval` sources and payloads stay small */
export function summarizeArgs(args: unknown): string {
  let text: string
  try {
    text = JSON.stringify(args) ?? ''
  } catch {
    text = '[unserializable]'
  }
  return text.length > ARG_LIMIT ? `${text.slice(0, ARG_LIMIT)}… (${text.length} chars)` : text
}

export const appendLog = (log: readonly LogEntry[], entry: LogEntry): LogEntry[] =>
  [...log, entry].slice(-LOG_LIMIT)

/** What an agent sends in `client`: a short label, nothing that could break a log line */
export const cleanClient = (value: unknown) =>
  typeof value === 'string' ? value.replace(/[^\w .:@/-]/g, '').slice(0, 40) || 'unknown' : 'unknown'
