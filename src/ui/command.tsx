/**
 * The command center window, or the overlay over a page: opened by the worker (features/command-center) in a small
 * window of its own, with `?from=<window id>` naming the window it acts on, or in a frame over the page (`?embed=<key>`).
 * It closes when it loses the focus. Opened as a tab (tests) it stays. The search itself is CommandSearch.
 * `?q=<words>`: opened by a site search shortcut in the address bar (Search settings): the tab searches for them at once,
 * and goes away once something was opened from it.
 */
import { render } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import './styles.css'
import { useAppearance } from './appearance'
import { EMBED_KEY, OVERLAY_TAB_KEY } from '../features/command-center'
import { CommandSearch } from './CommandSearch'

const params = new URLSearchParams(location.search)
const from = Number(params.get('from')) || undefined
const givenTab = Number(params.get('tab')) || undefined
/** Shown over a page, in a frame (features/command-center/overlay.ts), rather than in a window of its own */
const embedKey = params.get('embed')
const embedded = embedKey !== null && window.top !== window
/** From a site search shortcut: a tab of its own */
const startQuery = params.get('q')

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

/** Closes the command center: the overlay in the page, the tab a site search opened, or the window */
function close() {
  if (startQuery !== null && !embedded) void chrome.tabs.getCurrent().then(t => { if (t?.id !== undefined) void chrome.tabs.remove(t.id) })
  else if (embedded) {
    void chrome.storage.session.remove(OVERLAY_TAB_KEY)
    parent.postMessage({ gambiarraCommandCenter: 'close' }, '*')
  } else window.close()
}

// The page went away under the overlay (a navigation, a reload): the bridge may use that tab again
if (embedded) addEventListener('pagehide', () => void chrome.storage.session.remove(OVERLAY_TAB_KEY))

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
  const allowed = useEmbedAllowed()
  if (!allowed) return <NotInvited />
  return <CommandSearch mode={embedded ? 'embedded' : 'window'} close={close} from={from} givenTab={givenTab} initialQuery={embedded ? '' : startQuery ?? ''} />
}

render(<CommandCenter />, document.getElementById('app')!)
