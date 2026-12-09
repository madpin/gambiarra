/**
 * The compass, injected into pages while the "Compass gestures" feature is on (a registered content
 * script, see index.ts). Double-click an empty spot: a compass appears under the cursor; move the mouse
 * toward a direction and that direction's action runs. Escape, a click or a few idle seconds close it.
 *
 * Reads the chosen actions from storage when it opens, so changes apply without reloading pages.
 *
 * Why a double-click may not open it, and what is done about it:
 * - The page stops the event: we listen in the capture phase on window, before the page's own listeners, and
 *   decide after the event was dispatched, so a page that uses double-click itself (`preventDefault`) keeps it.
 * - The browser selected a word next to the click: only a click on the selected word itself counts as selecting
 *   text (`onSelectedText`); otherwise the selection is cleared and the compass opens.
 * - The page is in a frame: the script runs in every frame (`allFrames`).
 * - The extension was updated or reloaded: the old script is orphaned; the new one is injected into open tabs and
 *   removes the old one's listeners (`__gambiarraGestures` holds its clean-up).
 * - Holding ⌥ Option opens it over text and images too.
 * Pages no extension may run on (browser pages, the Chrome Web Store, the PDF viewer) never show it.
 */
import { type LinkOptions, formatLink, linkFormatLabels, normalizeLinkFormat, richLink } from '../../lib/links'
import { type ToastTone, toastSpec } from '../../lib/notify'
import { type Appearance, normalizeAppearance } from '../../lib/themes'
import { showToast } from '../shared/toast'
import { type Direction, DEAD_ZONE, FORCE_SKIP_SELECTOR, SKIP_SELECTOR, actions, directionOf, directions, normalizeGestureActions, onSelectedText } from '../../lib/gestures'

const IDLE_MS = 4000
const RADIUS = 78
const OFFSETS: Record<Direction, [number, number]> = { n: [0, -1], ne: [0.7071, -0.7071], e: [1, 0], se: [0.7071, 0.7071], s: [0, 1], sw: [-0.7071, 0.7071], w: [-1, 0], nw: [-0.7071, -0.7071] }

declare global {
  interface Window {
    /** The clean-up of the script that ran here before (an older copy, orphaned by an update) */
    __gambiarraGestures?: () => void
  }
}

/** False once the extension was updated or reloaded under this page: then this copy must do nothing */
const alive = () => {
  try {
    return !!chrome.runtime?.id
  } catch {
    return false
  }
}

/** The old way: works without the page having focus or a recent click, but moves focus and the selection */
function copyWithCommand(text: string, html?: string) {
  const active = document.activeElement as HTMLElement | null
  const selection = getSelection()
  const ranges = selection ? Array.from({ length: selection.rangeCount }, (_, i) => selection.getRangeAt(i)) : []
  const onCopy = (e: ClipboardEvent) => {
    e.preventDefault()
    e.clipboardData?.setData('text/plain', text)
    if (html) e.clipboardData?.setData('text/html', html)
  }
  const area = document.createElement('textarea')
  area.value = text
  area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none'
  document.documentElement.append(area)
  area.select()
  document.addEventListener('copy', onCopy, true)
  const ok = document.execCommand('copy')
  document.removeEventListener('copy', onCopy, true)
  area.remove()
  active?.focus?.({ preventScroll: true })
  if (selection) {
    selection.removeAllRanges()
    for (const r of ranges) selection.addRange(r)
  }
  return ok
}

async function copy(text: string, html?: string) {
  try {
    if (html && typeof ClipboardItem !== 'undefined') {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([text], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })])
    } else await navigator.clipboard.writeText(text)
    return true
  } catch {
    // No focus, or the page's permissions policy blocks the clipboard
    return copyWithCommand(text, html)
  }
}

/** How notifications look here, read from storage when the compass opens */
let look: Appearance = normalizeAppearance(undefined)

/**
 * Says what the action did, as set on the Appearance page. Only the top frame draws it (a pill centered in a frame
 * would sit in the middle of the page); a frame, or notifications switched off, asks the worker, which draws it in
 * the top frame or marks the toolbar button.
 */
function announce(text: string, tone: ToastTone = 'ok') {
  if (window.top === window && look.notifications.enabled) return showToast(toastSpec(text, tone, look))
  chrome.runtime.sendMessage({ type: 'gestures:notify', payload: { text, tone } }).catch(() => {})
}

/** How the share shortcut is set up decides how a link is copied here too (tracking removed, format) */
const shareOptions = (share: { stripTracking?: unknown; format?: unknown } | undefined): LinkOptions => ({ stripTracking: share?.stripTracking !== false, format: normalizeLinkFormat(share?.format) })

/** The page a link is copied for: the top page, also when the compass was opened inside a frame */
function page() {
  try {
    return { title: window.top!.document.title, url: window.top!.location.href }
  } catch {
    // A frame from another site cannot see the top page: its own address is the best we have
    return { title: document.title, url: location.href }
  }
}

/**
 * What was selected when the double-click started. The double-click itself replaces the selection (with the word
 * under the cursor, or nothing), so "send to assistants" uses what was selected just before it. Never a field's text.
 */
let selected = { text: '', at: 0 }
const SELECTION_FRESH_MS = 15_000

function rememberSelection(e: MouseEvent) {
  if (e.button !== 0 || e.detail > 1) return
  const active = document.activeElement
  const field = !!active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')
  const selection = getSelection()
  selected = { text: !field && selection && !selection.isCollapsed ? String(selection).slice(0, 40_000) : '', at: Date.now() }
}

/** The worker sends it (title and address come from the tab) and says how it went */
function sendToInbox() {
  const text = Date.now() - selected.at < SELECTION_FRESH_MS ? selected.text.trim() : ''
  selected = { text: '', at: 0 }
  chrome.runtime.sendMessage({ type: 'gestures:run', payload: { action: 'sendToInbox', text } }).catch(() => {})
}

/** These leave the page: say so now, there is no page to say it on afterwards */
const leaving: Record<string, string> = { back: 'Back', forward: 'Forward', reload: 'Reloading' }

async function runLocal(action: string, share: LinkOptions) {
  if (action === 'sendToInbox') return sendToInbox()
  const scroller = document.scrollingElement ?? document.documentElement
  if (action === 'scrollTop') return scrollTo({ top: 0, behavior: 'smooth' }), announce('Scrolled to the top', 'info')
  if (action === 'scrollBottom') return scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' }), announce('Scrolled to the bottom', 'info')
  const p = page()
  const copied = (ok: boolean, what: string) => announce(ok ? `${what} copied` : `Could not copy the ${what.toLowerCase()}`, ok ? 'ok' : 'error')
  if (action === 'copyLink') return copied(await copy(formatLink(p, share)), linkFormatLabels[share.format])
  if (action === 'copyMarkdown') return copied(await copy(formatLink(p, { ...share, format: 'markdown' })), 'Markdown link')
  if (action === 'copyRich') {
    const { html, text } = richLink(p, share)
    return copied(await copy(text, html), 'Titled link')
  }
  if (action === 'copyTitle') return copied(await copy(p.title.trim() || p.url), 'Title')
  if (leaving[action]) announce(leaving[action], 'info')
  chrome.runtime.sendMessage({ type: 'gestures:run', payload: { action } }).catch(() => {})
}

let close: (() => void) | undefined

function open(x: number, y: number, chosen: Record<Direction, string>, share: LinkOptions) {
  close?.()
  // The overlay takes the mouse while the compass is open: moves over a frame or a video still reach us, and
  // the click that closes it does not also click the page underneath
  const host = document.createElement('div')
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:auto;cursor:crosshair;background:transparent'
  const root = host.attachShadow({ mode: 'closed' })
  const style = document.createElement('style')
  style.textContent = `
    .c{position:fixed;width:0;height:0;font:600 18px system-ui,sans-serif}
    .d{position:absolute;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;display:grid;place-items:center;background:rgba(24,26,32,.88);color:#fff;border:2px solid rgba(255,255,255,.25);box-shadow:0 2px 10px rgba(0,0,0,.35);transition:transform .08s,background .08s}
    .d.off{opacity:.25}
    .d.on{background:#3b82f6;transform:scale(1.2);border-color:#fff}
    .m{position:absolute;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;background:#3b82f6;box-shadow:0 0 0 4px rgba(59,130,246,.3)}
  `
  const compass = document.createElement('div')
  compass.className = 'c'
  // Keep the whole compass on screen
  const cx = Math.min(Math.max(x, RADIUS + 26), innerWidth - RADIUS - 26)
  const cy = Math.min(Math.max(y, RADIUS + 26), innerHeight - RADIUS - 26)
  compass.style.left = `${cx}px`
  compass.style.top = `${cy}px`
  compass.innerHTML = '<div class="m"></div>'
  const els = {} as Record<Direction, HTMLElement>
  for (const dir of directions) {
    const el = document.createElement('div')
    const a = actions[chosen[dir] as keyof typeof actions]
    el.className = `d ${a && chosen[dir] !== 'none' ? '' : 'off'}`
    el.textContent = a?.icon ?? ''
    el.title = a?.label ?? ''
    el.style.left = `${OFFSETS[dir][0] * RADIUS}px`
    el.style.top = `${OFFSETS[dir][1] * RADIUS}px`
    compass.append(el)
    els[dir] = el
  }
  root.append(style, compass)
  document.documentElement.append(host)

  let timer = setTimeout(() => close?.(), IDLE_MS)
  const pointed = (e: MouseEvent) => directionOf(e.clientX - cx, e.clientY - cy, DEAD_ZONE)
  const onMove = (e: MouseEvent) => {
    clearTimeout(timer)
    timer = setTimeout(() => close?.(), IDLE_MS)
    const dir = pointed(e)
    for (const d of directions) els[d].classList.toggle('on', d === dir && chosen[d] !== 'none')
    if (dir && chosen[dir] !== 'none') {
      const action = chosen[dir]
      close?.()
      void runLocal(action, share)
    }
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    e.stopPropagation()
    close?.()
  }
  const onDown = (e: Event) => {
    e.preventDefault()
    e.stopPropagation()
    close?.()
  }
  // Only the page itself scrolling closes it: carousels and tickers that scroll on their own must not
  const onScroll = (e: Event) => (e.target === document || e.target === document.documentElement) && close?.()
  addEventListener('mousemove', onMove, true)
  addEventListener('keydown', onKey, true)
  host.addEventListener('mousedown', onDown, true)
  host.addEventListener('wheel', () => close?.(), { passive: true })
  host.addEventListener('contextmenu', onDown, true)
  const onBlur = () => close?.()
  addEventListener('scroll', onScroll, true)
  addEventListener('blur', onBlur)
  close = () => {
    clearTimeout(timer)
    removeEventListener('mousemove', onMove, true)
    removeEventListener('keydown', onKey, true)
    removeEventListener('scroll', onScroll, true)
    removeEventListener('blur', onBlur)
    host.remove()
    close = undefined
  }
}

/**
 * Should this double-click open the compass? Looked at while the event is being dispatched (the path to the
 * element is only known then). Returns what to do once the page had its turn, or undefined for "not here".
 */
function candidate(e: MouseEvent): (() => void) | undefined {
  if (e.button !== 0 || !e.isTrusted) return undefined
  const force = e.altKey
  const skip = force ? FORCE_SKIP_SELECTOR : SKIP_SELECTOR
  if (e.composedPath().some(n => n instanceof Element && (n.matches(skip) || (n as HTMLElement).isContentEditable))) return undefined
  const selection = getSelection()
  const selected = !!selection && !selection.isCollapsed && selection.rangeCount > 0
  // A double-click on a word is selecting it; one beside the text only made the browser pick the nearest word (or a line break)
  if (selected && !force && String(selection).trim() && onSelectedText(e.clientX, e.clientY, Array.from(selection!.getRangeAt(0).getClientRects()))) return undefined
  return () => {
    if (selected) selection!.removeAllRanges()
  }
}

function install() {
  window.__gambiarraGestures?.()
  const onDoubleClick = (e: MouseEvent) => {
    if (!alive()) return dispose()
    const accept = candidate(e)
    if (!accept) return
    // Capture phase: we see the event even when the page stops it. The rest waits until the page handled it:
    // a page that uses double-click itself says so with preventDefault, and keeps it.
    setTimeout(async () => {
      if (e.defaultPrevented) return
      accept()
      const [stored, local] = await Promise.all([
        chrome.storage.sync.get('settings').catch(() => ({})) as Promise<{ settings?: { gestures?: { enabled?: boolean; actions?: unknown }; share?: { stripTracking?: unknown; format?: unknown } } }>,
        chrome.storage.local.get('appearance').catch(() => ({})) as Promise<{ appearance?: unknown }>,
      ])
      if (stored.settings?.gestures?.enabled !== true) return
      look = normalizeAppearance(local.appearance)
      open(e.clientX, e.clientY, normalizeGestureActions(stored.settings.gestures.actions), shareOptions(stored.settings.share))
    })
  }
  const dispose = () => {
    removeEventListener('dblclick', onDoubleClick, true)
    removeEventListener('mousedown', rememberSelection, true)
    close?.()
    if (window.__gambiarraGestures === dispose) delete window.__gambiarraGestures
  }
  addEventListener('dblclick', onDoubleClick, true)
  // Capture phase, before the browser acts on the press and replaces the selection
  addEventListener('mousedown', rememberSelection, true)
  window.__gambiarraGestures = dispose
}

install()
