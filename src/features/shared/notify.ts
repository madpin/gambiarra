/**
 * Tells the user what an action did, in the page they are looking at: a pill (shared/toast.ts), placed and colored
 * as set on the Appearance page. Where no pill can be drawn (browser pages, the new tab page, a site the extension
 * may not touch) or notifications are off, the toolbar button shows a mark for a moment instead (shared/flash.ts).
 *
 * No listeners, nothing kept: one injection per message, so it costs nothing between actions.
 */
import { badgeFor, type ToastTone, toastSpec } from '../../lib/notify'
import { normalizeAppearance } from '../../lib/themes'
import { flash } from './flash'
import { showToast } from './toast'

export async function notify(tabId: number | undefined, text: string, tone: ToastTone = 'ok') {
  if (tabId === undefined) return
  const appearance = normalizeAppearance((await chrome.storage.local.get('appearance')).appearance)
  if (appearance.notifications.enabled) {
    try {
      // The top frame: a pill centered in an embedded frame would sit in the middle of the page
      await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, func: showToast, args: [toastSpec(text, tone, appearance)] })
      return
    } catch {
      // No access to this page: the badge below
    }
  }
  await flash(tabId, badgeFor(tone))
}

/**
 * The same, in the tab a window shows once an action has settled (after closing a tab, switching tabs, moving one).
 * A tab that is still loading cannot take the pill yet: wait a little for it, but not for long.
 */
export async function notifyActive(windowId: number, text: string, tone: ToastTone = 'ok') {
  const deadline = Date.now() + 2500
  for (;;) {
    const [tab] = await chrome.tabs.query({ active: true, windowId }).catch(() => [])
    if (!tab?.id) return
    if (tab.status === 'complete' || Date.now() > deadline) return notify(tab.id, text, tone)
    await new Promise(resolve => setTimeout(resolve, 150))
  }
}
