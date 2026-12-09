/**
 * Finding a page's own API (capability "page", full build): `ext.apiDiscover` records, through the DevTools protocol, the
 * JSON answers a page fetches while it loads, and reports their shape (never their bodies); `ext.pageFetch` makes one GET
 * from inside a tab, with that site's session, to its own site only.
 *
 * The `chrome.debugger.onEvent` listener exists only during one discover call and is removed however it ends.
 */
import { type DiscoveredCall, FETCH_MAX_BYTES, clampDiscoverSeconds, dedupeCalls, isJsonType, jsonShape, redactUrl, sameOriginUrl } from '../../lib/page-api'

type Cdp = (tabId: number, method: string, params?: Record<string, unknown>) => Promise<any>

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
/** Bodies larger than this are listed without their shape */
const MAX_SHAPE_BYTES = 2_000_000

/** A JSON body, also behind the usual anti-hijacking prefixes (`)]}'`, `while(1);`) */
function parseJson(text: string): unknown {
  const stripped = text.replace(/^\s*(\)\]\}'?,?|while\s*\(1\);|for\s*\(;;\);)\s*/, '')
  return JSON.parse(stripped)
}

export async function apiDiscover(cdp: Cdp, rawTabId: unknown, options?: unknown) {
  const tabId = Number(rawTabId)
  if (!Number.isInteger(tabId)) throw new Error('apiDiscover needs a tab id')
  const o = (typeof options === 'object' && options !== null ? options : {}) as { seconds?: unknown; reload?: unknown }
  const seconds = clampDiscoverSeconds(o.seconds)
  if (!chrome.debugger) throw new Error('Page access needs the full build of Gambiarra (make build-full)')
  const requests = new Map<string, { method: string; url: string }>()
  const responses = new Map<string, { method: string; url: string; status: number; contentType: string }>()
  const seen: Omit<DiscoveredCall, 'count'>[] = []
  const bodies: Promise<void>[] = []
  let json = 0

  const readBody = async (requestId: string, size: number) => {
    const r = responses.get(requestId)
    if (!r) return
    responses.delete(requestId)
    let shape: DiscoveredCall['shape']
    if (size <= MAX_SHAPE_BYTES) {
      try {
        const body = await cdp(tabId, 'Network.getResponseBody', { requestId })
        const text = body.base64Encoded ? new TextDecoder().decode(Uint8Array.from(atob(body.body), c => c.charCodeAt(0))) : String(body.body)
        shape = jsonShape(parseJson(text))
      } catch {
        // gone, or not JSON after all: listed without a shape
      }
    }
    seen.push({ method: r.method, url: r.url, status: r.status, size, contentType: r.contentType, ...(shape ? { shape } : {}) })
  }

  const onEvent = (source: chrome.debugger.Debuggee, method: string, params?: any) => {
    if (source.tabId !== tabId || !params) return
    if (method === 'Network.requestWillBeSent') {
      requests.set(params.requestId, { method: String(params.request?.method ?? 'GET'), url: String(params.request?.url ?? '') })
    } else if (method === 'Network.responseReceived') {
      if (params.type !== 'XHR' && params.type !== 'Fetch') return
      const mime = String(params.response?.mimeType ?? '')
      if (!isJsonType(mime)) return
      const req = requests.get(params.requestId)
      const url = String(params.response?.url ?? req?.url ?? '')
      if (!/^https?:/i.test(url)) return
      json++
      responses.set(params.requestId, { method: req?.method ?? 'GET', url, status: Number(params.response?.status) || 0, contentType: mime })
    } else if (method === 'Network.loadingFinished') {
      if (responses.has(params.requestId)) bodies.push(readBody(params.requestId, Number(params.encodedDataLength) || 0))
    }
  }

  // A tab just opened (`api discover --url`) has no address to check yet: let it load first (it is reloaded below)
  for (let deadline = Date.now() + 30_000; Date.now() < deadline; await sleep(250)) {
    const tab = await chrome.tabs.get(tabId)
    if (tab.status === 'complete' && tab.url) break
  }
  chrome.debugger.onEvent.addListener(onEvent)
  try {
    await cdp(tabId, 'Network.enable', {})
    if (o.reload !== false) await cdp(tabId, 'Page.reload', {})
    const end = Date.now() + seconds * 1000
    while (Date.now() < end) {
      await sleep(Math.min(2000, end - Date.now()))
      // Each call keeps the DevTools session from being dropped as idle, and re-checks the tab is not on a protected page
      await cdp(tabId, 'Runtime.evaluate', { expression: '0' })
    }
    await Promise.allSettled(bodies)
  } finally {
    chrome.debugger.onEvent.removeListener(onEvent)
    await cdp(tabId, 'Network.disable', {}).catch(() => {})
  }
  // Answers that had not finished loading are listed too, without a shape
  for (const r of responses.values()) seen.push({ method: r.method, url: r.url, status: r.status, size: 0, contentType: r.contentType })
  const tab = await chrome.tabs.get(tabId).catch(() => undefined)
  const { calls, more } = dedupeCalls(seen)
  return { tabId, url: tab?.url ? redactUrl(tab.url) : null, seconds, jsonResponses: json, calls, ...(more ? { more } : {}) }
}

/**
 * The GET inside the tab: refuses if the tab moved to another site, or the answer came from one (a redirect); reads at
 * most `max` bytes. The address is put in as JSON, never pasted into code.
 */
const inPage = (url: string, max: number) => `(async (url, max) => {
  if (new URL(url).origin !== location.origin) return { refused: 'the tab is no longer on that site' }
  const r = await fetch(url, { credentials: 'include', headers: { accept: 'application/json, text/plain, */*' } })
  if (new URL(r.url || url).origin !== location.origin) return { refused: 'the address redirected to another site' }
  const reader = r.body ? r.body.getReader() : null
  const chunks = []
  let bytes = 0
  let truncated = false
  while (reader) {
    const { done, value } = await reader.read()
    if (done) break
    if (bytes + value.length > max) { chunks.push(value.slice(0, max - bytes)); bytes = max; truncated = true; await reader.cancel(); break }
    chunks.push(value)
    bytes += value.length
  }
  const all = new Uint8Array(bytes)
  let at = 0
  for (const c of chunks) { all.set(c, at); at += c.length }
  return { status: r.status, ok: r.ok, url: r.url || url, contentType: r.headers.get('content-type') || '', bytes, truncated, text: new TextDecoder().decode(all) }
})(${JSON.stringify(url)}, ${max})`

export async function pageFetch(cdp: Cdp, rawTabId: unknown, rawUrl: unknown) {
  const tabId = Number(rawTabId)
  if (!Number.isInteger(tabId)) throw new Error('pageFetch needs a tab id')
  const tab = await chrome.tabs.get(tabId)
  const target = sameOriginUrl(rawUrl, tab.url)
  if ('error' in target) throw new Error(`Refused: ${target.error}`)
  const r = await cdp(tabId, 'Runtime.evaluate', { expression: inPage(target.url, FETCH_MAX_BYTES), awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text ?? 'the fetch failed')
  const v = r.result?.value as { refused?: string; status: number; ok: boolean; url: string; contentType: string; bytes: number; truncated: boolean; text: string }
  if (!v) throw new Error('the page returned nothing')
  if (v.refused) throw new Error(`Refused: ${v.refused}`)
  const { text, ...rest } = v
  const answer = { ...rest, url: redactUrl(v.url) }
  if (isJsonType(v.contentType) && !v.truncated) {
    try {
      return { ...answer, json: parseJson(text) }
    } catch {
      // not JSON after all: the text
    }
  }
  return { ...answer, text }
}
