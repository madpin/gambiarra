/**
 * The command center: a search box on a shortcut. The worker only opens it; the page (command.html) does the
 * searching, reading tabs, bookmarks and history when it opens. While the feature is off its shortcut listener is
 * trimmed like any other, so nothing of it runs.
 *
 * Where it opens: over the page you are on (an overlay with command.html in a frame, see overlay.ts), which pressing
 * the shortcut or opening the popup allows for that tab (activeTab); where no extension may draw (browser pages, the
 * Web Store, the new tab page), or when the user prefers it, in a small window of its own.
 */
import type { Feature } from '../../core/runtime'
import { commandOverlay } from './overlay'

export const COMMAND_CENTER_COMMAND = 'open-command-center'
const WINDOW_KEY = 'commandCenter:window'
/** A one-time key in the frame's address: command.html shows nothing in a frame without it, so another page cannot frame it */
export const EMBED_KEY = 'commandCenter:embed'
/**
 * The tab the overlay is drawn on, while it is open. The bridge refuses page access and screenshots there meanwhile
 * (features/bridge/commands.ts): the frame is one of Gambiarra's own pages, with your history in it and buttons that act.
 * Cleared when it closes (by the frame, or by the shortcut toggling it); a stale entry only refuses more.
 */
export const OVERLAY_TAB_KEY = 'commandCenter:overlayTab'
export const overlayTab = async () => (await chrome.storage.session.get(OVERLAY_TAB_KEY))[OVERLAY_TAB_KEY] as number | undefined
const WIDTH = 720
const HEIGHT = 520

/** Opens the command center in a window of its own over the window in front, or closes it when it is the one in front */
export async function openCommandWindow() {
  const stored = (await chrome.storage.session.get(WINDOW_KEY))[WINDOW_KEY] as number | undefined
  if (typeof stored === 'number') {
    const open = await chrome.windows.get(stored).catch(() => undefined)
    if (open) {
      await chrome.windows.remove(stored).catch(() => {})
      if (open.focused) return
    }
  }
  const front = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => undefined)
  const place = front?.left !== undefined && front.top !== undefined && front.width && front.height
    ? { left: Math.round(front.left + (front.width - WIDTH) / 2), top: Math.round(front.top + Math.min(120, Math.max(0, (front.height - HEIGHT) / 3))) }
    : {}
  const url = chrome.runtime.getURL(`command.html${front?.id !== undefined ? `?from=${front.id}` : ''}`)
  const win = await chrome.windows.create({ type: 'popup', focused: true, width: WIDTH, height: HEIGHT, url, ...place })
  if (win?.id !== undefined) await chrome.storage.session.set({ [WINDOW_KEY]: win.id })
}

/** Over the page in front when it can (and the user wants it there), else in a window */
export async function openCommandCenter(inPage: boolean) {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
  if (inPage && tab?.id !== undefined && /^https?:/.test(tab.url ?? '')) {
    const key = crypto.randomUUID()
    await chrome.storage.session.set({ [EMBED_KEY]: key })
    const url = chrome.runtime.getURL(`command.html?embed=${key}&tab=${tab.id}&from=${tab.windowId}`)
    try {
      await chrome.storage.session.set({ [OVERLAY_TAB_KEY]: tab.id })
      const [done] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: commandOverlay, args: [url] })
      if (done?.result === 'closed') await chrome.storage.session.remove([OVERLAY_TAB_KEY, EMBED_KEY])
      return
    } catch {
      // A page no extension may run on (the Web Store, a PDF, an error page): a window instead
      await chrome.storage.session.remove([OVERLAY_TAB_KEY, EMBED_KEY])
    }
  }
  await openCommandWindow()
}

export const commandCenter: Feature<'commandCenter'> = {
  id: 'commandCenter',
  listen({ on, onMessage, settings }) {
    on(chrome.commands.onCommand, command => {
      if (command === COMMAND_CENTER_COMMAND) return openCommandCenter(settings().inPage)
    })
    // The popup's search button: opened from here, because the popup is gone as soon as the new window takes the focus
    onMessage('open', () => openCommandCenter(settings().inPage))
  },
  async deactivate() {
    await chrome.storage.session.remove([WINDOW_KEY, EMBED_KEY, OVERLAY_TAB_KEY])
  },
}
