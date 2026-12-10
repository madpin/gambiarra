/**
 * Shows the command center over the page: a dimmed backdrop and command.html in a frame, inside a closed shadow root
 * so the page's styles cannot reach it. Run with `chrome.scripting.executeScript({ func })`, which serializes it: it
 * must stay self-contained (no imports used at run time, no module constants), like `showToast`.
 *
 * Run again while it is open, it closes it (the shortcut toggles). The frame asks to be closed by posting a message;
 * only a message from that frame's own window counts, so the page cannot close it, and cannot see inside it (another
 * origin).
 */
export function commandOverlay(url: string): 'opened' | 'closed' {
  const KEY = '__gambiarraCommandCenter'
  const w = window as unknown as Record<string, (() => void) | undefined>
  const open = w[KEY]
  if (open) {
    open()
    return 'closed'
  }
  const host = document.createElement('div')
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;'
  const root = host.attachShadow({ mode: 'closed' })
  const backdrop = document.createElement('div')
  backdrop.style.cssText = 'position:fixed;inset:0;background:rgba(10,12,20,.38);display:flex;justify-content:center;align-items:flex-start;padding-top:min(12vh,120px);box-sizing:border-box;'
  const frame = document.createElement('iframe')
  frame.src = url
  frame.title = 'Gambiarra command center'
  frame.allow = 'clipboard-write'
  frame.style.cssText = 'width:min(720px,calc(100vw - 32px));height:min(520px,calc(100vh - 48px));border:0;border-radius:14px;box-shadow:0 24px 80px rgba(0,0,0,.4);background:transparent;color-scheme:normal;'
  backdrop.append(frame)
  root.append(backdrop)
  const before = document.activeElement as HTMLElement | null

  const close = () => {
    removeEventListener('message', onMessage, true)
    removeEventListener('keydown', onKey, true)
    host.remove()
    w[KEY] = undefined
    try {
      before?.focus?.({ preventScroll: true })
    } catch {
      // The element went away meanwhile
    }
  }
  const onMessage = (e: MessageEvent) => {
    if (e.source === frame.contentWindow && (e.data as { gambiarraCommandCenter?: string } | null)?.gambiarraCommandCenter === 'close') close()
  }
  // Escape while the focus is still in the page (the frame handles its own)
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    e.stopPropagation()
    close()
  }
  backdrop.addEventListener('mousedown', e => e.target === backdrop && close())
  addEventListener('message', onMessage, true)
  addEventListener('keydown', onKey, true)
  w[KEY] = close
  document.documentElement.append(host)
  frame.addEventListener('load', () => frame.focus())
  frame.focus()
  return 'opened'
}
