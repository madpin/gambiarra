/** DevTools-backed bridge commands for the full build. */
import { guardCdp, isProtectedTab, isProtectedUrl } from '../../lib/bridge'
import { refuseOverlay } from './page-overlay'
import { apiDiscover, pageFetch } from './discover'

const CDP_IDLE_MS = 30_000
const cdpTimers = /* @__PURE__ */ new Map<number, ReturnType<typeof setTimeout>>()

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
export function forgetDetached(source: chrome.debugger.Debuggee) {
  if (source.tabId === undefined) return
  clearTimeout(cdpTimers.get(source.tabId))
  cdpTimers.delete(source.tabId)
}

export const pageDrivers = {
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
}
