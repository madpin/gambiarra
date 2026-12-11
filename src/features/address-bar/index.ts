/**
 * Address bar search: type the keyword (`g` unless the build chose another, see scripts/manifest.mjs) and a space in
 * the address bar, then a few letters: your open tabs, bookmarks and history, ranked like the command center
 * (lib/page-search). Enter on a suggestion switches to its tab, or opens the page; Enter on what was typed does the
 * first line's action (the best page, an address, or a web search).
 *
 * The keyword lives in the manifest, so the browser offers it even while this is off; but the omnibox listeners are
 * trimmed like any other, so typing it then wakes nothing and shows no suggestions. What it searches is read once per
 * use of the keyword (onInputStarted to onInputEntered/onInputCancelled) and kept in memory only meanwhile.
 */
import type { Feature, FeatureApi } from '../../core/runtime'
import { duplicateKey } from '../../lib/duplicates'
import { type PageResult, type PageSources, describeEnter, describeResult, enterAction, flattenBookmarks, searchPages } from '../../lib/page-search'

const HISTORY_DAYS = 90
const HISTORY_MAX = 5000
/** The browser shows a handful anyway */
const SUGGESTIONS = 6

type Disposition = `${chrome.omnibox.OnInputEnteredDisposition}`
type Settings = FeatureApi<'addressBar'>['settings']

declare const __TEST__: boolean

let sources: Promise<PageSources> | undefined
/** What was last suggested, so Enter on one of them knows which it was (a suggestion's content is its address) */
let shown: PageResult[] = []

function load(settings: Settings) {
  const s = settings()
  const own = chrome.runtime.getURL('')
  sources ??= Promise.all([
    s.tabs ? chrome.tabs.query({}).then(all => all.filter(t => !t.url?.startsWith(own))) : [],
    // Each is there only with its permission: without it the API itself is missing
    s.bookmarks && chrome.bookmarks ? chrome.bookmarks.getTree().then(tree => flattenBookmarks(tree), () => []) : [],
    s.history && chrome.history ? chrome.history.search({ text: '', startTime: Date.now() - HISTORY_DAYS * 864e5, maxResults: HISTORY_MAX }).catch(() => []) : [],
  ]).then(([tabs, bookmarks, history]) => ({ tabs, bookmarks, history }))
  return sources
}

const forget = () => {
  sources = undefined
  shown = []
}

async function switchTo(tabId: number, windowId: number) {
  await chrome.tabs.update(tabId, { active: true })
  await chrome.windows.update(windowId, { focused: true })
}

/** Opens an address as the browser would for this disposition, or shows its tab when it is open already */
async function open(url: string, disposition: Disposition) {
  const k = duplicateKey(url, true)
  const tabs = k ? await chrome.tabs.query({}) : []
  const existing = tabs.find(t => t.id !== undefined && duplicateKey(t.url, true) === k)
  if (existing && disposition !== 'newBackgroundTab') return switchTo(existing.id!, existing.windowId)
  if (disposition === 'currentTab') {
    const [current] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
    if (current?.id !== undefined) return void (await chrome.tabs.update(current.id, { url }))
  }
  await chrome.tabs.create({ url, active: disposition !== 'newBackgroundTab' })
}

async function openResult(r: PageResult, disposition: Disposition) {
  if (r.kind === 'tab' && disposition !== 'newBackgroundTab') {
    const tab = await chrome.tabs.get(r.tabId).catch(() => undefined)
    if (tab) return switchTo(tab.id!, tab.windowId)
  }
  return open(r.url, disposition)
}

const idle = (description: string) => chrome.omnibox.setDefaultSuggestion({ description })

async function changed(settings: Settings, text: string, suggest: (results: chrome.omnibox.SuggestResult[]) => void) {
  const results = searchPages(text, await load(settings), { limit: SUGGESTIONS + 1 })
  const action = enterAction(text, results, settings().web && !!chrome.search)
  idle(describeEnter(action, text))
  // The first line already is the best page: the rest follow it
  shown = action.kind === 'page' ? results.slice(1) : results.slice(0, SUGGESTIONS)
  suggest(shown.map(r => ({ content: r.url, description: describeResult(r, text) })))
}

async function entered(settings: Settings, text: string, disposition: Disposition) {
  try {
    const picked = shown.find(r => r.url === text)
    if (picked) return await openResult(picked, disposition)
    const results = searchPages(text, await load(settings), { limit: 1 })
    const action = enterAction(text, results, settings().web && !!chrome.search)
    if (action.kind === 'page') await openResult(action.page, disposition)
    else if (action.kind === 'address') await open(action.url, disposition)
    else if (action.kind === 'web') await chrome.search.query({ text: action.text, disposition: disposition === 'currentTab' ? 'CURRENT_TAB' : 'NEW_TAB' })
  } finally {
    forget()
  }
}

export const addressBar: Feature<'addressBar'> = {
  id: 'addressBar',
  listen({ on, settings }) {
    on(chrome.omnibox.onInputStarted, () => (forget(), idle(describeEnter({ kind: 'none' }, ''))))
    on(chrome.omnibox.onInputCancelled, forget)
    on(chrome.omnibox.onInputChanged, (text: string, suggest: (results: chrome.omnibox.SuggestResult[]) => void) => changed(settings, text, suggest))
    on(chrome.omnibox.onInputEntered, (text: string, disposition: Disposition) => entered(settings, text, disposition))
    // Playwright cannot type in the address bar: the end-to-end tests call the handlers themselves
    if (__TEST__) Object.assign(globalThis, { __addressBar: { changed: changed.bind(null, settings), entered: entered.bind(null, settings) } })
  },
  activate() {
    idle(describeEnter({ kind: 'none' }, ''))
  },
  deactivate() {
    forget()
    // The browser keeps the last line it was given, and still offers the keyword: say why nothing happens
    idle('Address bar search is off: switch it on in Gambiarra › Search')
  },
}
