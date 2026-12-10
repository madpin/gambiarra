/**
 * The command center: one search box. It reads what it searches once, when it opens (tabs, bookmarks, the last 90
 * days of history, Gambiarra's tools), and filters on every keystroke in the page (lib/fuzzy). The results come in a
 * fixed order of sections: tools and apps, open tabs, bookmarks, history. Opened by the worker in a small window of
 * its own (features/command-center), with `?from=<window id>` naming the window it acts on; it closes when it loses
 * the focus. Opened as a tab (tests) it stays.
 */
import { render } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import './styles.css'
import { loadSessions } from '../features/sessions/store'
import { duplicateKey } from '../lib/duplicates'
import { type Candidate, type SectionId, asAddress, fields, rank, urlText } from '../lib/fuzzy'
import type { Session } from '../lib/sessions'
import { useAppearance } from './appearance'
import { type Tool, buildTools, openSettings, startTools } from './commandTools'
import type { FeatureSettings } from '../core/settings'
import { EMBED_KEY, OVERLAY_TAB_KEY } from '../features/command-center'
import { useSettings } from './hooks'
import { Icon, type IconName } from './icons'
import { Shortcut } from './Keys'

const HISTORY_MAX = 5000

type Page = { url: string; title: string }
type Result =
  | { kind: 'tool'; tool: Tool }
  | { kind: 'tab'; tab: chrome.tabs.Tab }
  | { kind: 'bookmark'; page: Page; folder: string }
  | { kind: 'history'; page: Page; visits: number; last: number }
  | { kind: 'address'; url: string }
  | { kind: 'web'; text: string }

type SectionKey = SectionId | 'open' | 'go'
const sectionTitles: Record<SectionKey, string> = { open: 'Address', tools: 'Tools and apps', tabs: 'Open tabs', bookmarks: 'Bookmarks', history: 'History', go: 'Go' }

const params = new URLSearchParams(location.search)
const from = Number(params.get('from')) || undefined
const givenTab = Number(params.get('tab')) || undefined
/** Shown over a page, in a frame (features/command-center/overlay.ts), rather than in a window of its own */
const embedKey = params.get('embed')
const embedded = embedKey !== null && window.top !== window
const OWN = chrome.runtime.getURL('command.html')

/**
 * In a frame, it only shows itself with the one-time key the worker put in its address (and in storage.session, which
 * pages and content scripts cannot read): another site cannot frame it and trick clicks into it.
 */
function useEmbedAllowed() {
  const [allowed, setAllowed] = useState(!embedded)
  useEffect(() => {
    if (!embedded) return
    chrome.storage.session.get(EMBED_KEY).then(r => {
      if (r[EMBED_KEY] !== embedKey) return
      setAllowed(true)
      void chrome.storage.session.remove(EMBED_KEY)
    }, () => {})
  }, [])
  return allowed
}

/** Closes the command center: the overlay in the page, or the window */
function close() {
  if (embedded) {
    void chrome.storage.session.remove(OVERLAY_TAB_KEY)
    parent.postMessage({ gambiarraCommandCenter: 'close' }, '*')
  } else window.close()
}

// The page went away under the overlay (a navigation, a reload): the bridge may use that tab again
if (embedded) addEventListener('pagehide', () => void chrome.storage.session.remove(OVERLAY_TAB_KEY))

function flattenBookmarks(nodes: chrome.bookmarks.BookmarkTreeNode[], path: string[] = [], out: { page: Page; folder: string }[] = []) {
  for (const n of nodes) {
    if (n.url) out.push({ page: { url: n.url, title: n.title }, folder: path.join(' › ') })
    if (n.children) flattenBookmarks(n.children, n.title ? [...path, n.title] : path, out)
  }
  return out
}

/** Everything it searches, read once, as far as the settings allow */
function useSources(settings: FeatureSettings['commandCenter'], ready: boolean) {
  const [tabs, setTabs] = useState<chrome.tabs.Tab[]>([])
  const [bookmarks, setBookmarks] = useState<{ page: Page; folder: string }[]>([])
  const [history, setHistory] = useState<chrome.history.HistoryItem[]>([])
  const [sessions, setSessions] = useState<Session[]>([])
  const [tab, setTab] = useState<chrome.tabs.Tab>()
  useEffect(() => {
    const front = givenTab !== undefined ? chrome.tabs.get(givenTab).then(t => [t]) : from !== undefined ? chrome.tabs.query({ active: true, windowId: from }) : chrome.tabs.query({ active: true, lastFocusedWindow: true })
    front.then(([t]) => setTab(t && !t.url?.startsWith(OWN) ? t : undefined), () => {})
  }, [])
  useEffect(() => {
    if (!ready) return
    if (settings.tabs) chrome.tabs.query({}).then(all => setTabs(all.filter(t => !t.url?.startsWith(OWN))))
    // Each source is there only with its permission: without it the API itself is missing
    if (settings.bookmarks) chrome.bookmarks?.getTree().then(tree => setBookmarks(flattenBookmarks(tree)), () => {})
    if (settings.history) chrome.history?.search({ text: '', startTime: Date.now() - settings.historyDays * 864e5, maxResults: HISTORY_MAX }).then(setHistory, () => {})
    if (settings.tools) loadSessions().then(setSessions, () => {})
  }, [ready])
  return { tabs, bookmarks, history, sessions, tab }
}

const pageFields = (title: string, url: string, extra?: string) => {
  const { host, path } = urlText(url)
  return fields({ text: title }, { text: host, weight: 0.85 }, { text: path, weight: 0.6, loose: false }, extra ? { text: extra, weight: 0.5, loose: false } : undefined)
}

function Favicon({ url, src }: { url?: string; src?: string }) {
  const [broken, setBroken] = useState(false)
  if (src && !broken && !src.startsWith('chrome://')) return <img class="favicon" src={src} alt="" onError={() => setBroken(true)} />
  const host = urlText(url).host
  return <span class="favicon letter" aria-hidden="true">{(host[0] ?? '?').toUpperCase()}</span>
}

const shortUrl = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')

function Row({ r }: { r: Result }) {
  const icon = (name: IconName) => <span class="cc-icon"><Icon name={name} size={18} /></span>
  switch (r.kind) {
    case 'tool': return <>{icon(r.tool.icon)}<span class="cc-title">{r.tool.title}</span>{r.tool.hint && <span class="cc-sub">{r.tool.hint}</span>}</>
    case 'tab': return <><Favicon url={r.tab.url} src={r.tab.favIconUrl} /><span class="cc-title">{r.tab.title || r.tab.url}</span><span class="cc-sub">{shortUrl(r.tab.url ?? '')}</span><span class="cc-tag">Switch</span></>
    case 'bookmark': return <><Favicon url={r.page.url} /><span class="cc-title">{r.page.title || r.page.url}</span><span class="cc-sub">{r.folder || shortUrl(r.page.url)}</span></>
    case 'history': return <><Favicon url={r.page.url} /><span class="cc-title">{r.page.title || shortUrl(r.page.url)}</span><span class="cc-sub">{shortUrl(r.page.url)}</span></>
    case 'address': return <>{icon('globe')}<span class="cc-title">Open {shortUrl(r.url)}</span></>
    case 'web': return <>{icon('search')}<span class="cc-title">Search the web for “{r.text}”</span></>
  }
}

/** In a frame without the key: nothing to see, but Escape still takes the (empty) overlay away */
function NotInvited() {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close()
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [])
  return null
}

function CommandCenter() {
  useAppearance()
  const { settings, ready } = useSettings()
  const cc = settings.commandCenter
  const allowed = useEmbedAllowed()
  const { tabs, bookmarks, history, sessions, tab } = useSources(cc, ready)
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const [status, setStatus] = useState<{ text: string; error?: boolean }>()
  const list = useRef<HTMLDivElement>(null)
  const windowId = tab?.windowId ?? from

  // Close when the user goes elsewhere: as the overlay or the small window (as a tab, in tests, it would close itself on a tab switch)
  useEffect(() => {
    let popup = false
    if (!embedded) chrome.windows.getCurrent().then(w => (popup = w.type === 'popup'), () => {})
    const blur = () => (embedded || popup) && close()
    // A frame may not focus its field by itself (autofocus is blocked in frames of another origin): it does when it gets the focus
    const focus = () => input.current?.focus()
    addEventListener('blur', blur)
    addEventListener('focus', focus)
    focus()
    return () => (removeEventListener('blur', blur), removeEventListener('focus', focus))
  }, [allowed])

  const tools = useMemo(() => (ready && cc.tools ? buildTools({ tab, windowId, settings }, sessions) : []), [ready, settings, tab, sessions])

  const candidates = useMemo(() => {
    const now = Date.now()
    const key = (url?: string) => duplicateKey(url, true)
    return {
      tools: tools.map(t => ({ item: { kind: 'tool', tool: t } as Result, fields: fields({ text: t.title }, { text: t.keywords ?? '', weight: 0.8 }, { text: t.hint ?? '', weight: 0.5, loose: false }) })),
      // Most recently used first
      tabs: [...tabs].sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0)).map((t, i, all) => ({ item: { kind: 'tab', tab: t } as Result, fields: pageFields(t.title ?? '', t.url ?? ''), key: key(t.url), boost: all.length - i })),
      bookmarks: bookmarks.map(b => ({ item: { kind: 'bookmark', ...b } as Result, fields: pageFields(b.page.title, b.page.url, b.folder), key: key(b.page.url) })),
      // Visited often and lately first: visits count, halved for every month since the last one
      history: history.filter(h => h.url).map(h => ({
        item: { kind: 'history', page: { url: h.url!, title: h.title ?? '' }, visits: h.visitCount ?? 0, last: h.lastVisitTime ?? 0 } as Result,
        fields: pageFields(h.title ?? '', h.url!),
        key: key(h.url),
        boost: (1 + (h.visitCount ?? 0) + (h.typedCount ?? 0) * 2) * 0.5 ** ((now - (h.lastVisitTime ?? 0)) / (30 * 864e5)),
      })),
    } satisfies Record<SectionId, Candidate<Result>[]>
  }, [tools, tabs, bookmarks, history])

  const sections = useMemo(() => {
    const q = query.trim()
    if (!q) {
      const start = startTools.flatMap(id => candidates.tools.filter(c => c.item.kind === 'tool' && c.item.tool.id === id))
      return rank('', { tools: start, tabs: candidates.tabs })
    }
    const ranked: { section: SectionKey; items: Result[] }[] = rank(q, candidates)
    const address = asAddress(q)
    // An address beyond doubt goes first (typing one means opening it); a bare "name.ext" may be a file name, so it waits
    // after what was found, with the web search
    if (address?.sure) ranked.unshift({ section: 'open', items: [{ kind: 'address', url: address.url }] })
    const go: Result[] = [...(address && !address.sure ? [{ kind: 'address', url: address.url } as Result] : []), ...(chrome.search && cc.web ? [{ kind: 'web', text: q } as Result] : [])]
    return go.length ? [...ranked, { section: 'go' as const, items: go }] : ranked
  }, [query, candidates, cc.web])

  const flat = sections.flatMap(s => s.items)
  useEffect(() => setSelected(0), [query])
  useEffect(() => list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }), [selected])

  const done = async () => {
    if (!embedded && windowId !== undefined) await chrome.windows.update(windowId, { focused: true }).catch(() => {})
    close()
  }

  /** Opens an address: shows its tab when it is open already, else opens it in the window the command center came from */
  async function open(url: string) {
    const k = duplicateKey(url, true)
    const existing = k ? tabs.find(t => duplicateKey(t.url, true) === k) : undefined
    if (existing?.id !== undefined) return focusTab(existing)
    await chrome.tabs.create({ url, ...(windowId !== undefined ? { windowId } : {}) })
    await done()
  }

  async function focusTab(t: chrome.tabs.Tab) {
    // The overlay goes first: it stays in the tab it was drawn on
    if (embedded) close()
    await chrome.tabs.update(t.id!, { active: true })
    await chrome.windows.update(t.windowId, { focused: true })
    close()
  }

  async function run(r: Result | undefined) {
    if (!r) return
    setStatus(undefined)
    try {
      switch (r.kind) {
        case 'tool': {
          const said = await r.tool.run({ tab, windowId, settings })
          if (typeof said === 'string') {
            setStatus({ text: said })
            setTimeout(() => void done(), 900)
          } else await done()
          return
        }
        case 'tab': return await focusTab(r.tab)
        case 'bookmark':
        case 'history': return await open(r.page.url)
        case 'address': return await open(r.url)
        case 'web': {
          // In a new tab of the window it came from (the default engine; "current tab" would be this page)
          const created = await chrome.tabs.create({ ...(windowId !== undefined ? { windowId } : {}) })
          await chrome.search.query({ text: r.text, tabId: created.id })
          return await done()
        }
      }
    } catch (error) {
      setStatus({ text: String((error as Error).message ?? error), error: true })
    }
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || (e.key === 'n' && e.ctrlKey)) setSelected(i => Math.min(flat.length - 1, i + 1))
    else if (e.key === 'ArrowUp' || (e.key === 'p' && e.ctrlKey)) setSelected(i => Math.max(0, i - 1))
    else if (e.key === 'PageDown') setSelected(i => Math.min(flat.length - 1, i + 8))
    else if (e.key === 'PageUp') setSelected(i => Math.max(0, i - 8))
    else if (e.key === 'Enter') void run(flat[selected])
    else if (e.key === 'Escape') {
      if (query) setQuery('')
      else void done()
    } else return
    e.preventDefault()
  }

  const missing = ready && ((cc.bookmarks && !chrome.bookmarks) || (cc.history && !chrome.history))
  const searched = [cc.tools && 'tools', cc.tabs && 'tabs', cc.bookmarks && 'bookmarks', cc.history && 'history'].filter(Boolean) as string[]
  const placeholder = searched.length ? `Search ${searched.slice(0, -1).join(', ')}${searched.length > 1 ? ' and ' : ''}${searched.at(-1)}` : 'Type an address'
  if (!allowed) return <NotInvited />
  let index = -1
  return (
    <div class="cc">
      <label class="cc-search">
        <Icon name="search" size={20} />
        <input
          ref={input}
          autofocus
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls="cc-results"
          aria-activedescendant={flat.length ? `cc-${selected}` : undefined}
          aria-label={placeholder}
          placeholder={placeholder}
          spellcheck={false}
          autocomplete="off"
          value={query}
          onInput={e => setQuery(e.currentTarget.value)}
          onKeyDown={onKey}
        />
      </label>
      {status && <div class={`cc-status ${status.error ? 'err' : 'ok'}`} role="status">{status.error ? '' : '✓ '}{status.text}</div>}
      <div class="cc-results" id="cc-results" role="listbox" aria-label="Results" ref={list}>
        {sections.map(s => (
          <div role="group" aria-label={sectionTitles[s.section]} key={s.section}>
            <div class="cc-section" aria-hidden="true">{sectionTitles[s.section]}</div>
            {s.items.map(r => {
              const i = ++index
              return (
                <div id={`cc-${i}`} role="option" aria-selected={i === selected} class={`cc-row ${i === selected ? 'on' : ''}`} onMouseMove={() => i !== selected && setSelected(i)} onClick={() => void run(r)}>
                  <Row r={r} />
                </div>
              )
            })}
          </div>
        ))}
        {query.trim() && !flat.length && <p class="muted cc-empty">Nothing found for “{query.trim()}”.</p>}
      </div>
      <div class="cc-foot muted small">
        <span><kbd>↑</kbd> <kbd>↓</kbd> choose</span>
        <span><kbd>↵</kbd> open</span>
        <span><kbd>esc</kbd> close</span>
        {missing && <button class="quiet small" onClick={() => void chrome.permissions.request({ permissions: ['bookmarks', 'history', 'search'] }).then(ok => ok && location.reload())}>Also search bookmarks and history</button>}
        <span class="grow" />
        <a href="#" onClick={e => (e.preventDefault(), void openSettings('#search', windowId).then(close))}>Settings</a>
        <Shortcut command="open-command-center" />
      </div>
    </div>
  )
}

render(<CommandCenter />, document.getElementById('app')!)
