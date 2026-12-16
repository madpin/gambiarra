/**
 * Runs one command from the helper against the chrome.* APIs, after the policy
 * in lib/bridge has allowed it. Everything is logged, refused calls included.
 */
import { CONFIRM_CHOICES, RECIPE_RUN_S, TOO_SHORT, callSecondsLeft, type Targets, clampAskSeconds, cleanDetails, cleanQuestion, confirmRoute, describeConfirm, normalizeChoices } from '../../lib/ask'
import { type BridgeConfig, availableCapabilities, checkCallFor, cleanClient, describeAccess, describeTarget, effectiveCapabilities, guardCdp, isProtectedTab, isProtectedUrl, needsConfirm, summarizeArgs } from '../../lib/bridge'
import { featureNeeds, planSettingsPatch, snapshot, upsertGroups } from '../../lib/config'
import { parseGroups } from '../../lib/groups'
import { type Recipe, checkRecipeRun, listRecipes, recipeNeedsConfirm } from '../../lib/recipes'
import { normalizeAppearance } from '../../lib/themes'
import { VISIT_SETTLE_MS, clampSigninChunk, clampWait, isSignInUrl, looksLikeLogin, visitableUrl } from '../../lib/visit'
import { loadGroups, loadSettings, saveGroups, saveSettings } from '../../core/store'
import { capText } from '../../lib/inbox'
import { AskError, askUser } from './ask'
import { listInbox, removeFromInbox } from './inbox'
import { planRecipe, runRecipe } from './recipes'
import { readSelection } from './selection'
import { overlayTab } from '../command-center'
import { recordBridgeCall } from './store'
import { closesOnlyOwnTabs, forgetTabs, recordOwnTabs } from './own-tabs'
import { assistantWork } from '../shared/assistant-activity'
import { loadRemoved, moveToFolders, removeBookmarks, removeEmptyFolders, report as bookmarksReport, restore as restoreBookmarks, strings } from '../bookmarks/store'
import { removedKey } from '../../lib/bookmarks'
import { openedTabIds, tabIdsOf } from '../../lib/own-tabs'
import { checkDefinition, describePageApi, fillTemplate, findPageApi, upsertPageApi } from '../../lib/page-api'
import type { ExtractKind } from '../../extract/entry'
import { apiDiscover, pageFetch } from './discover'
import { deletePageApi, loadPageApis, savePageApi } from './page-apis'

/** `ask`: confirm a destructive call in the browser. `timeout`: the seconds the helper waits for the answer. */
export type Command = { id: string; path: string; args?: unknown[]; confirm?: boolean; ask?: boolean; timeout?: number; client?: string }
/** `confirmed: 'browser'`: the user said yes in the browser, for the helper's log */
export type Reply = { id: string; ok: boolean; result?: unknown; error?: string; code?: string; target?: string; confirmed?: 'browser' }

const CDP_IDLE_MS = 30_000
const cdpTimers = new Map<number, ReturnType<typeof setTimeout>>()

async function cdp(tabId: number, method: string, params: Record<string, unknown> = {}): Promise<any> {
  if (!chrome.debugger) throw new Error('Page access needs the full build of Gambiarra (make build-full)')
  // Re-checked on every call: a tab can be navigated to a protected page after it was attached
  const tab = await chrome.tabs.get(tabId)
  if (isProtectedTab(tab)) {
    const shown = isProtectedUrl(tab.url) ? tab.url : tab.pendingUrl
    throw new Error('Page access is refused for extension pages, browser pages and local files (the tab shows ' + (shown ? new URL(shown).protocol : 'no URL') + ')')
  }
  await refuseOverlay(tabId)
  // Code sent to the page checks again inside it, where a navigation cannot race the check; methods that reach past
  // the page shown now (scripts for the next documents, breakpoints, other targets) are refused (lib/bridge guardCdp)
  const guarded = guardCdp(String(method), params ?? {})
  if (!guarded) throw new Error(`Refused: ${String(method).slice(0, 80)} can reach past the page shown now (the extension's own pages included), so it is not allowed`)
  params = guarded
  if (!cdpTimers.has(tabId)) await chrome.debugger.attach({ tabId }, '1.3')
  clearTimeout(cdpTimers.get(tabId))
  cdpTimers.set(tabId, setTimeout(() => chrome.debugger.detach({ tabId }).catch(() => {}), CDP_IDLE_MS))
  return await chrome.debugger.sendCommand({ tabId }, method, params)
}

export function detachAll() {
  if (!chrome.debugger) return
  for (const [tabId, timer] of cdpTimers) {
    clearTimeout(timer)
    chrome.debugger.detach({ tabId }).catch(() => {})
  }
  cdpTimers.clear()
}

/** Chrome drops a session on its own (tab closed, DevTools opened): forget it so the next call re-attaches */
export function watchDetach() {
  if (!chrome.debugger) return
  chrome.debugger.onDetach.addListener(source => {
    if (source.tabId === undefined) return
    clearTimeout(cdpTimers.get(source.tabId))
    cdpTimers.delete(source.tabId)
  })
}

/** While the command center is drawn over a tab, that tab shows one of Gambiarra's own pages (in a frame): off limits too */
async function refuseOverlay(tabId: number | undefined) {
  if (tabId !== undefined && tabId === (await overlayTab())) throw new Error('Refused: Gambiarra\'s command center is open over that page; try again once the user closed it')
}

const refuseProtected = (url: string | undefined) => {
  if (isProtectedUrl(url)) throw new Error('Refused: extension pages, browser pages and local files are off limits (the tab shows ' + (url ? new URL(url).protocol : 'no URL') + ')')
}
/** Both the address the tab shows and the one it is navigating to */
const refuseProtectedTab = (tab: chrome.tabs.Tab) => refuseProtected(isProtectedUrl(tab.url) ? tab.url : tab.pendingUrl || tab.url)

/** The tab to read: the one asked for, or the active one in the window you are looking at */
async function pageTab(tabId?: number | null) {
  let tab: chrome.tabs.Tab | undefined = tabId == null ? (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0] : ((await chrome.tabs.get(tabId)) as chrome.tabs.Tab)
  if (!tab?.id) throw new Error('No tab to read')
  const id = tab.id
  refuseProtectedTab(tab)
  // A page that is still loading has no content yet
  for (let i = 0; i < 40 && tab.status === 'loading'; i++) {
    await new Promise(r => setTimeout(r, 200))
    tab = (await chrome.tabs.get(id)) as chrome.tabs.Tab
  }
  refuseProtectedTab(tab)
  return tab
}

/** The page readers need site access, which the "read" capability asks for */
async function requireSiteAccess(tab: chrome.tabs.Tab) {
  const origin = new URL(tab.url!).origin
  if (!(await chrome.permissions.contains({ origins: [`${origin}/*`] }))) {
    throw new Error(`The browser has not given Gambiarra access to ${origin}. Ask the user to tick "Read page content" in Gambiarra, Browser bridge, and allow it.`)
  }
}

/** Injects extract.js (once per page load) and calls it. Needs site access, which the "read" capability asks for. */
async function extract(what: ExtractKind, tabId: number | null | undefined, options: unknown) {
  const tab = await pageTab(tabId)
  await requireSiteAccess(tab)
  const o = typeof options === 'object' && options !== null ? options : {}
  await chrome.scripting.executeScript({ target: { tabId: tab.id! }, files: ['extract.js'] })
  const [injected] = await chrome.scripting.executeScript({
    target: { tabId: tab.id! },
    func: (w: string, opts: object) => (globalThis as any).__gambiarraExtract(w, opts),
    args: [what, o],
  })
  if (injected?.result === undefined) throw new Error('The page returned nothing (it may have navigated away)')
  return injected.result
}

/** `ext.selection`: the text the user has selected in a tab (default: the active one), "" when there is none */
async function selection(tabId?: number | null) {
  const tab = await pageTab(tabId)
  await requireSiteAccess(tab)
  const raw = await readSelection(tab.id!)
  const { text, truncated } = capText(raw)
  return { tabId: tab.id, title: tab.title ?? '', url: tab.url, selection: text, chars: raw.length, ...(truncated ? { truncated: true } : {}) }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

async function waitForLoad(tabId: number, deadline: number) {
  let tab = await chrome.tabs.get(tabId)
  while (tab.status !== 'complete' && Date.now() < deadline) {
    await sleep(250)
    tab = await chrome.tabs.get(tabId)
  }
  return tab
}

/**
 * Reads an address in the user's browser: opened in a background tab (with their logins), read, closed. If it lands
 * on a sign-in page instead, the tab stays open for the user to sign in, and the answer says so (`loginWall`): the
 * page they sign in to usually sends that same tab on to the page that was asked for, which can then be read by id.
 */
async function visit(rawUrl: unknown, what: unknown, options?: unknown, visitOptions?: unknown) {
  const url = visitableUrl(rawUrl)
  if (!url) throw new Error('Only web addresses (http or https) can be visited')
  const kind: ExtractKind = what === 'images' || what === 'snapshot' || what === 'data' || what === 'api' ? what : 'content'
  const o = (typeof visitOptions === 'object' && visitOptions !== null ? visitOptions : {}) as { keep?: unknown; waitMs?: unknown }
  const keep = o.keep === true
  const deadline = Date.now() + clampWait(o.waitMs)
  const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => undefined)
  const created = await chrome.tabs.create({ url, active: false, ...(win?.id !== undefined ? { windowId: win.id } : {}) })
  const tabId = created.id!
  let leaveOpen = keep
  try {
    let tab = await waitForLoad(tabId, deadline)
    // Pages that render with scripts, and sign-in redirects that happen after the load
    await sleep(VISIT_SETTLE_MS)
    tab = await waitForLoad(tabId, deadline)
    const landed = tab.url ?? tab.pendingUrl
    refuseProtectedTab(tab)
    if (looksLikeLogin(url, landed)) {
      leaveOpen = true
      return { loginWall: true, tabId, requested: describeTarget(url), landed: describeTarget(landed) }
    }
    const result = (await extract(kind, tabId, options)) as Record<string, unknown>
    return { ...result, ...(tab.status !== 'complete' ? { stillLoading: true } : {}), ...(keep ? { tabId } : {}) }
  } finally {
    if (!leaveOpen) await chrome.tabs.remove(tabId).catch(() => {})
  }
}

/** A definition from an assistant or the settings, checked; every problem in one message */
function definitionOf(raw: unknown) {
  const r = checkDefinition(raw)
  if (!r.ok) throw new Error(`The page API is not valid: ${r.errors.join('; ')}`)
  return r.definition
}

/**
 * `ext.pageApi`: a saved page API by name. Its address is filled in with the parameters and read like `ext.visit` (a
 * background tab with the user's logins, closed again; a sign-in page is left open and answered with `loginWall`).
 */
async function pageApi(name: unknown, params?: unknown, options?: unknown) {
  const api = findPageApi(await loadPageApis(), name)
  if (!api) {
    const names = (await loadPageApis()).map(a => a.name)
    throw new Error(`No page API is called "${String(name).slice(0, 60)}". ${names.length ? `There are: ${names.join(', ')}` : 'None are saved yet (gambiarra api save).'}`)
  }
  const filled = fillTemplate(api.url, params)
  if ('error' in filled) throw new Error(`${api.name}: ${filled.error}`)
  const o = (typeof options === 'object' && options !== null ? options : {}) as { keep?: unknown; waitMs?: unknown }
  const r = (await visit(filled.url, 'api', { definition: definitionOf(api) }, { keep: o.keep === true, waitMs: o.waitMs })) as Record<string, unknown>
  if (r.loginWall) return r
  const { data, missing, title, url: _landed, ...rest } = r
  return { api: api.name, url: filled.url, title, data, missing, ...rest }
}

/** `ext.pageApiTry`: a definition (not saved) on a tab that is open, or on an address read like a visit, to see what it gives before saving it */
async function pageApiTry(target: unknown, definition: unknown, options?: unknown) {
  const def = definitionOf(definition)
  if (typeof target === 'string') return visit(target, 'api', { definition: def }, options)
  if (!Number.isInteger(target)) throw new Error('pageApiTry needs a tab id or an address')
  return extract('api', target as number, { definition: def })
}

/**
 * Waits, for at most one chunk (the helper gives a call 120 s; the command line asks again), until a tab that is on a
 * sign-in page has left it and finished loading. Only looks at the tab's address, as tabs.get does. The listeners only
 * wake the wait early; they exist during this call and are removed whichever way it ends.
 */
async function waitSignin(rawTabId: unknown, chunkMs?: unknown) {
  const tabId = Number(rawTabId)
  if (!Number.isInteger(tabId)) throw new Error('waitSignin needs a tab id')
  const deadline = Date.now() + clampSigninChunk(chunkMs)
  let wake = () => {}
  const nudge = (id: number) => id === tabId && wake()
  const onUpdated = (id: number) => nudge(id)
  const onRemoved = (id: number) => nudge(id)
  let timer: ReturnType<typeof setTimeout> | undefined
  chrome.tabs.onUpdated.addListener(onUpdated)
  chrome.tabs.onRemoved.addListener(onRemoved)
  const get = () => chrome.tabs.get(tabId).catch(() => undefined)
  try {
    let wasSignIn = false
    for (;;) {
      let tab = await get()
      if (!tab) throw new Error(`Tab ${tabId} was closed`)
      if (isSignInUrl(tab.url || tab.pendingUrl)) wasSignIn = true
      else if (tab.status === 'complete') {
        // Sign-in flows bounce through pages of their own: look again once it has settled
        await sleep(VISIT_SETTLE_MS)
        tab = await get()
        if (!tab) throw new Error(`Tab ${tabId} was closed`)
        const url = tab.url || tab.pendingUrl
        if (tab.status === 'complete' && !isSignInUrl(url)) return { done: true, tabId, url, title: tab.title ?? '', wasSignIn }
        if (isSignInUrl(url)) wasSignIn = true
      }
      const left = deadline - Date.now()
      if (left <= 0) return { done: false, tabId, url: tab.url || tab.pendingUrl, wasSignIn }
      await new Promise<void>(resolve => {
        wake = resolve
        timer = setTimeout(resolve, Math.min(left, 2000))
      })
      clearTimeout(timer)
      wake = () => {}
    }
  } finally {
    clearTimeout(timer)
    chrome.tabs.onUpdated.removeListener(onUpdated)
    chrome.tabs.onRemoved.removeListener(onRemoved)
  }
}

/** Which page a call acts on, for the log */
async function targetOf(path: string, args: unknown[]) {
  try {
    if (['ext.eval', 'ext.screenshot', 'ext.cdp'].includes(path) && typeof args[0] === 'number') return describeTarget((await chrome.tabs.get(args[0])).url)
    if (path === 'ext.visit') return describeTarget(visitableUrl(args[0]))
    if (path === 'ext.pageApi') {
      const api = findPageApi(await loadPageApis(), args[0])
      const filled = api && fillTemplate(api.url, args[1])
      return filled && 'url' in filled ? describeTarget(filled.url) : undefined
    }
    if (path === 'ext.pageApiTry' && typeof args[0] === 'string') return describeTarget(visitableUrl(args[0]))
    if (['ext.apiDiscover', 'ext.pageFetch', 'ext.pageApiTry'].includes(path) && typeof args[0] === 'number') return describeTarget((await chrome.tabs.get(args[0])).url)
    if (path === 'ext.waitSignin' && typeof args[0] === 'number') return describeTarget((await chrome.tabs.get(args[0])).url)
    if (['ext.content', 'ext.images', 'ext.snapshot', 'ext.selection', 'ext.data'].includes(path)) {
      const tab = typeof args[0] === 'number' ? await chrome.tabs.get(args[0]) : (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]
      return describeTarget(tab?.url)
    }
    if (path === 'tabs.captureVisibleTab') return describeTarget((await chrome.tabs.query({ active: true, windowId: typeof args[0] === 'number' ? args[0] : chrome.windows.WINDOW_ID_CURRENT }))[0]?.url)
  } catch {}
  return undefined
}

/** What an assistant sees of the configuration: all of it but the bridge, which is the user's alone */
async function configGet() {
  const [settings, groups, stored] = await Promise.all([loadSettings(), loadGroups(), chrome.storage.local.get('appearance')])
  const { bridge: _hidden, ...visible } = settings
  return { ...snapshot(chrome.runtime.getManifest().version, settings, groups, normalizeAppearance(stored.appearance)), settings: visible }
}

async function configSet(patch: unknown) {
  const plan = planSettingsPatch(await loadSettings(), patch)
  if (!plan.ok) throw new Error(plan.error)
  // The browser only grants permissions on a click by the user: do not switch on what could not work
  const lacking: string[] = []
  for (const id of plan.turnedOn) {
    const needs = featureNeeds[id]
    if (needs && !(await chrome.permissions.contains(needs as chrome.permissions.Permissions))) lacking.push(id)
  }
  if (lacking.length) throw new Error(`"${lacking.join('", "')}" needs a permission only the user can give. Ask the user to switch it on in Gambiarra.`)
  await saveSettings(plan.settings)
  return { turnedOn: plan.turnedOn }
}

async function groupsUpsert(groups: unknown) {
  const result = upsertGroups(await loadGroups(), groups)
  if ('error' in result) throw new Error(result.error)
  await saveGroups(result.groups)
  return { groups: result.groups.length, changed: result.changed }
}

async function groupsSet(groups: unknown) {
  if (!Array.isArray(groups)) throw new Error('groups must be a list')
  const parsed = parseGroups(groups)
  if (parsed.length !== groups.length) throw new Error('some groups are not valid: each needs a title, a tab group color and a list of matchers')
  await saveGroups(parsed)
  return { groups: parsed.length }
}

/** What a destructive call acts on, looked up so the question in the browser can name it (titles, not ids) */
async function targetsOf(path: string, args: unknown[], recipe?: Recipe): Promise<Targets> {
  try {
    if (recipe) {
      const plan = await planRecipe(recipe)
      return { recipe: { name: plan.recipe, steps: plan.steps } }
    }
    const ids = (Array.isArray(args[0]) ? args[0] : [args[0]]).slice(0, 200)
    // Ids that do not resolve are counted: tab and bookmark ids are sequential, so an assistant could name ids that do
    // not exist yet and have them closed too if the user opened them while the question was up
    const missing = (found: unknown[], asked: unknown[]) => asked.length - found.filter(Boolean).length
    if (path === 'tabs.remove') {
      const all = Array.isArray(args[0]) ? args[0] : [args[0]]
      const tabs = await Promise.all(ids.map(id => chrome.tabs.get(Number(id)).catch(() => undefined)))
      return { tabs: tabs.flatMap(t => (t ? [{ title: t.title, url: t.url ?? t.pendingUrl }] : [])), missing: missing(tabs, all) }
    }
    if (path === 'windows.remove') {
      if (!(await chrome.windows.get(Number(args[0])).catch(() => undefined))) return { missing: 1 }
      return { tabs: (await chrome.tabs.query({ windowId: Number(args[0]) })).map(t => ({ title: t.title, url: t.url ?? t.pendingUrl })) }
    }
    if (path === 'ext.bookmarksRemove' || path === 'ext.bookmarksRemoveEmptyFolders') {
      const all = Array.isArray(args[0]) ? args[0] : []
      const list = all.slice(0, 200)
      const nodes = await Promise.all(list.map(id => chrome.bookmarks.get(String(id)).then(([n]) => n, () => undefined)))
      return { bookmarks: nodes.flatMap(n => (n ? [{ title: n.title, url: n.url, ...(n.url ? {} : { inside: 0 }) }] : [])), missing: missing(nodes, all) }
    }
    if (path === 'bookmarks.remove' || path === 'bookmarks.removeTree') {
      const count = (n: chrome.bookmarks.BookmarkTreeNode): number => (n.children ?? []).reduce((sum, c) => sum + (c.url ? 1 : count(c)), 0)
      const nodes = await Promise.all(ids.map(id => chrome.bookmarks.getSubTree(String(id)).then(([n]) => n, () => undefined)))
      return { bookmarks: nodes.flatMap(n => (n ? [{ title: n.title, url: n.url, ...(n.url ? {} : { inside: count(n) }) }] : [])), missing: missing(nodes, ids) }
    }
  } catch {}
  return {}
}

/** `ext.ask`: a question of the assistant's own, with its choices (Yes/No by default) */
async function askQuestion(args: unknown[], client: string, callTimeout: unknown) {
  const question = cleanQuestion(args[0])
  if (!question) throw new Error('ext.ask needs a question: ["Which one?", {"choices": ["A", "B"]}]')
  const o = (typeof args[1] === 'object' && args[1] !== null ? args[1] : {}) as { choices?: unknown; details?: unknown; timeout?: unknown }
  const seconds = clampAskSeconds(o.timeout, callTimeout)
  if (seconds === null) throw new Error(TOO_SHORT)
  const answer = await askUser({ kind: 'question', client, question, details: cleanDetails(o.details), choices: normalizeChoices(o.choices) }, seconds)
  return { answer }
}

const helpers: Record<string, (...args: any[]) => unknown> = {
  configGet,
  configSet,
  groupsUpsert,
  groupsSet,
  content: (tabId?: number | null, options?: unknown) => extract('content', tabId, options),
  images: (tabId?: number | null, options?: unknown) => extract('images', tabId, options),
  snapshot: (tabId?: number | null, options?: unknown) => extract('snapshot', tabId, options),
  data: (tabId?: number | null, options?: unknown) => extract('data', tabId, options),
  visit,
  waitSignin,
  // Page APIs (capability "read"): read-only extractors, so assistants may save and delete them too (each call is logged)
  pageApis: async () => (await loadPageApis()).map(describePageApi),
  pageApi,
  pageApiTry,
  pageApiSave: (raw: unknown) => savePageApi(raw),
  pageApiDelete: (name: unknown) => deletePageApi(name),
  selection,
  inbox: (options?: unknown) => listInbox(typeof options === 'object' && options !== null ? (options as { take?: unknown; limit?: unknown }) : {}),
  inboxDone: (ids: unknown) => removeFromInbox(ids),
  // The bookmarks organizer (capability "bookmarks"): removals go through its list of removed bookmarks, so they can be undone
  bookmarksReport,
  bookmarksRemove: (ids: unknown) => removeBookmarks(strings(ids)),
  bookmarksRemoveEmptyFolders: (ids: unknown) => removeEmptyFolders(strings(ids)),
  bookmarksRestore: (keys: unknown) => restoreBookmarks(strings(keys)),
  bookmarksRemoved: async () => (await loadRemoved()).map(r => ({ key: removedKey(r), title: r.title, url: r.url, path: r.path.join(' / '), removedAt: r.removedAt })),
  bookmarksSort: (moves: unknown) => moveToFolders({ moves }),
  ping: async () => 'pong',
  reload: async () => setTimeout(() => chrome.runtime.reload(), 100),
  cdp,
  apiDiscover: (tabId: unknown, options?: unknown) => apiDiscover(cdp, tabId, options),
  pageFetch: (tabId: unknown, url: unknown) => pageFetch(cdp, tabId, url),
  async eval(tabId: number, expression: string) {
    const r = await cdp(tabId, 'Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  },
  async screenshot(tabId: number) {
    return (await cdp(tabId, 'Page.captureScreenshot', { format: 'png' })).data
  },
  async favicon(pageUrl: string, size = 32) {
    const r = await fetch(chrome.runtime.getURL(`/_favicon/?pageUrl=${encodeURIComponent(pageUrl)}&size=${size}`))
    const bytes = new Uint8Array(await r.arrayBuffer())
    let hash = 0
    for (const b of bytes) hash = (hash * 31 + b) >>> 0
    return { status: r.status, bytes: bytes.length, hash }
  },
}

/** Calls that open or navigate tabs: duplicate prevention stays out of their way while they run (shared/assistant-activity.ts) */
const OPENS_TABS = new Set(['tabs.create', 'tabs.duplicate', 'tabs.update', 'tabs.reload', 'tabs.goBack', 'tabs.goForward', 'windows.create', 'ext.visit'])

/** `chrome.<path>(...args)`, or the `ext.<name>` helper. Callers must have checked the path. */
async function run(path: string, args: unknown[]) {
  const parts = path.split('.')
  if (parts[0] === 'ext') {
    const helper = helpers[parts[1]]
    if (!helper) throw new Error(`no such helper: ${path}`)
    return helper(...args)
  }
  if (path === 'tabs.captureVisibleTab') {
    // Granted site access makes this work on any page, the extension's own settings page included
    const [shown] = await chrome.tabs.query({ active: true, windowId: typeof args[0] === 'number' ? args[0] : chrome.windows.WINDOW_ID_CURRENT })
    refuseProtected(shown?.url)
    await refuseOverlay(shown?.id)
  }
  let target: any = chrome
  for (const part of parts.slice(0, -1)) target = target?.[part]
  const fn = target?.[parts.at(-1)!]
  if (typeof fn !== 'function') throw new Error(`no such API: chrome.${path} (is this browser too old, or the permission missing?)`)
  return fn.apply(target, args)
}

/** Remembers the tabs a call opened (and groups them), forgets the ones it closed. Never fails the call. */
async function afterRun(path: string, args: unknown[], result: unknown, client: string, config: BridgeConfig) {
  try {
    if (path === 'tabs.remove') await forgetTabs(tabIdsOf(args[0]) ?? [])
    else await recordOwnTabs(openedTabIds(path, args, result), client, config.groupAssistantTabs)
  } catch (error) {
    console.debug('gambiarra: could not record assistant tabs', error)
  }
}

export async function execute(command: Command, config: BridgeConfig): Promise<Reply> {
  const started = Date.now()
  const path = String(command.path)
  const args = Array.isArray(command.args) ? command.args : []
  const confirm = command.confirm === true
  const ask = command.ask === true
  let target: string | undefined
  const entry = { time: started, client: cleanClient(command.client), path: path.slice(0, 120), args: summarizeArgs(args), confirm: confirm as boolean | 'browser' }
  const refuse = (code: string, message: string, where?: string): Reply => {
    recordBridgeCall({ ...entry, target: where, outcome: 'refused', error: code, ms: Date.now() - started })
    return { id: command.id, ok: false, error: message, code, target: where }
  }

  // What this client may use: the global ticks, narrowed by its per assistant rule. Every gate below uses this.
  const effective = effectiveCapabilities(config, command.client).capabilities
  // The capability first: a call that would be refused anyway is never asked about
  const verdict = checkCallFor(path, config, command.client, true)
  if (!verdict.ok) return refuse(verdict.reason, verdict.message, await targetOf(path, args))

  // Recipes have a policy of their own on top of the capability: the recipe has to exist, and a destructive one needs a yes
  let recipeRun: Recipe | undefined
  let recipePlan: Recipe | undefined
  if (path === 'ext.recipeRun' || path === 'ext.recipePlan') {
    const found = checkRecipeRun(config.recipes, args[0], true)
    if (!found.ok) return refuse(found.reason, found.message)
    if (path === 'ext.recipeRun') recipeRun = found.recipe
    else recipePlan = found.recipe
  }
  // An assistant closing only tabs it opened itself, under the same client name, needs no yes (lib/own-tabs)
  const ownTabs = path === 'tabs.remove' && (await closesOnlyOwnTabs(args[0], entry.client))
  // A plan only looks, so it needs no yes
  const needs = recipeRun ? recipeNeedsConfirm(recipeRun) : !recipePlan && !ownTabs && needsConfirm(path)
  const route = confirmRoute(needs, { confirm, ask, confirmInBrowser: config.confirmInBrowser })
  if (route === 'refuse') {
    const why = recipeRun ? checkRecipeRun(config.recipes, args[0], false) : checkCallFor(path, config, command.client, false)
    return refuse('needs-confirm', why.ok ? `${path} is destructive: ask the user first` : why.message, await targetOf(path, args))
  }
  target = await targetOf(path, args)
  if (route === 'ask') {
    // The user says yes or no in a window of the extension; the assistant's own `confirm` does not count here
    const tooShort = () => {
      recordBridgeCall({ ...entry, target, outcome: 'error', error: 'timeout too short for a question', ms: Date.now() - started })
      const error = recipeRun ? TOO_SHORT.replace(/\d+ s: use --timeout \d+/, `${10 + RECIPE_RUN_S} s for a recipe: use --timeout ${10 + RECIPE_RUN_S}`) : TOO_SHORT
      return { id: command.id, ok: false, error, target }
    }
    if (clampAskSeconds(undefined, command.timeout) === null) return tooShort()
    const targets = await targetsOf(path, args, recipeRun)
    if (targets.missing) {
      return refuse('not-found', `${targets.missing} of the ids given to ${path} ${targets.missing === 1 ? 'does' : 'do'} not exist (or there are more than 200): the user was not asked and nothing was run. Look the ids up again and pass only those.`, target)
    }
    // Measured from when the helper started its timer, with time kept for a recipe to run after the yes
    const seconds = clampAskSeconds(undefined, callSecondsLeft(command.timeout, Date.now() - started, recipeRun ? RECIPE_RUN_S : 0))
    if (seconds === null) return tooShort()
    const { question, details } = describeConfirm(path, entry.args, targets)
    try {
      const answer = await askUser({ kind: 'confirm', client: entry.client, question, details, choices: [...CONFIRM_CHOICES], call: `${path.slice(0, 120)} ${entry.args}` }, seconds)
      if (answer !== CONFIRM_CHOICES[0]) return refuse('declined', `The user said no in the browser: ${path} was not run. Do not repeat it unless the user asks again.`, target)
    } catch (error) {
      if (error instanceof AskError) return refuse(error.code, `${error.message} ${error.code === 'declined' ? `${path} was not run.` : ''}`.trim(), target)
      throw error
    }
    entry.confirm = 'browser'
  }
  const confirmed = entry.confirm === 'browser' ? ({ confirmed: 'browser' } as const) : {}
  try {
    const result = recipeRun
      ? await runRecipe(recipeRun, (step, ms) => recordBridgeCall({ time: Date.now(), client: entry.client, path: `recipe.${step.kind}`, args: summarizeArgs([recipeRun!.name, step.step]), confirm: entry.confirm, outcome: step.ok ? 'ok' : 'error', error: step.error?.slice(0, 200), ms }))
      : recipePlan
        ? await planRecipe(recipePlan)
        : path === 'ext.recipes'
          ? listRecipes(config.recipes)
          : path === 'ext.ask'
            ? await askQuestion(args, entry.client, callSecondsLeft(command.timeout, Date.now() - started))
            : path === 'ext.capabilities'
              ? describeAccess(config, command.client, availableCapabilities(chrome.runtime.getManifest().permissions ?? []))
              : path === 'ext.bookmarksReport'
                ? // Checking links reads pages only for a client that may read them
                  await bookmarksReport(args[0], { mayRead: effective.includes('read') })
                : OPENS_TABS.has(path) ? await assistantWork(() => run(path, args)) : await run(path, args)
    await afterRun(path, args, result, entry.client, config)
    recordBridgeCall({ ...entry, ...(ownTabs ? { args: `${entry.args} (its own tabs)` } : {}), target, outcome: 'ok', ms: Date.now() - started })
    return { id: command.id, ok: true, result: result === undefined ? null : result, target, ...confirmed }
  } catch (error) {
    const message = String((error as Error)?.message ?? error)
    if (error instanceof AskError) return refuse(error.code, message, target)
    recordBridgeCall({ ...entry, target, outcome: 'error', error: message.slice(0, 200), ms: Date.now() - started })
    return { id: command.id, ok: false, error: message, target, ...confirmed }
  }
}
