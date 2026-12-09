/**
 * Draws the notification pill in a page. Used two ways: called directly by the gestures content script, and passed
 * as `func` to `chrome.scripting.executeScript` by the worker (features/shared/notify.ts), which serializes it.
 * So it must stay self-contained: no imports, no module constants, no helpers from elsewhere, nothing a bundler
 * could rewrite into a call to one of its own helpers (spread, `keepNames`). Plain DOM code only.
 *
 * One pill at a time: a new one replaces the one showing. It lives in a closed shadow root, so the page's styles
 * cannot reach it, never takes the mouse, and is announced to screen readers (role=status).
 */
import type { ToastSpec } from '../../lib/notify'

export function showToast(spec: ToastSpec) {
  const ATTR = 'data-gambiarra-toast'
  const old = document.querySelectorAll(`[${ATTR}]`)
  for (let i = 0; i < old.length; i++) old[i].remove()

  const dark = matchMedia('(prefers-color-scheme: dark)').matches
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const c = dark ? spec.dark : spec.light
  const top = spec.position.indexOf('top') === 0
  const side = spec.position.indexOf('left') > 0 ? 'left' : spec.position.indexOf('right') > 0 ? 'right' : 'center'

  const host = document.createElement('div')
  host.setAttribute(ATTR, spec.tone)
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none'
  const root = host.attachShadow({ mode: 'closed' })
  const style = document.createElement('style')
  const x = side === 'center' ? 'left:50%;transform:translate(-50%,var(--y))' : `${side}:20px;transform:translateY(var(--y))`
  style.textContent = `
    .p{position:fixed;${top ? 'top' : 'bottom'}:20px;${x};--y:${still ? '0' : top ? '-12px' : '12px'};opacity:0;
      display:flex;align-items:center;gap:8px;max-width:min(560px,calc(100vw - 40px));box-sizing:border-box;
      padding:9px 16px 9px 12px;border-radius:999px;background:${c.bg};color:${c.fg};border:1px solid ${c.line};
      font:500 14px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:normal;text-align:left;
      box-shadow:0 8px 28px rgba(0,0,0,.22),0 2px 6px rgba(0,0,0,.12);
      transition:opacity .18s ease,transform .22s cubic-bezier(.2,.9,.3,1.2)}
    .p.in{opacity:1;--y:0px}
    .m{flex:none;display:grid;place-items:center;width:20px;height:20px;border-radius:50%;font:700 12px/1 system-ui,sans-serif;
      color:${c.bg};background:${spec.tone === 'error' ? c.error : c.mark}}
    .t{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  `
  const pill = document.createElement('div')
  pill.className = 'p'
  pill.setAttribute('role', spec.tone === 'error' ? 'alert' : 'status')
  pill.setAttribute('aria-live', spec.tone === 'error' ? 'assertive' : 'polite')
  if (spec.tone !== 'info') {
    const mark = document.createElement('span')
    mark.className = 'm'
    mark.setAttribute('aria-hidden', 'true')
    mark.textContent = spec.tone === 'error' ? '✕' : '✓'
    pill.append(mark)
  }
  const text = document.createElement('span')
  text.className = 't'
  text.textContent = spec.text
  pill.append(text)
  root.append(style, pill)
  // On <html>, not <body>: a body with a transform or filter would make `position: fixed` relative to it, and some sites replace it
  document.documentElement.append(host)
  // Two frames: the starting position must be painted before the transition can run from it
  requestAnimationFrame(() => requestAnimationFrame(() => pill.classList.add('in')))
  setTimeout(() => {
    pill.classList.remove('in')
    setTimeout(() => host.remove(), 250)
  }, spec.ms)
}
