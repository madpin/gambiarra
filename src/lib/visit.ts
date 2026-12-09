/**
 * Reading an address in the user's own browser (`ext.visit`, `gambiarra content --url`): it opens in a background
 * tab, with their logins, is read, and the tab closes. That is what an agent's own fetch cannot do: pages behind
 * single sign-on. Pure (no browser APIs), unit tested.
 */

export const VISIT_WAIT_MS = 30_000
export const VISIT_MAX_WAIT_MS = 90_000
/** After the page says it finished loading, scripts that render the content get this long */
export const VISIT_SETTLE_MS = 800

/** The address to open, or undefined: web addresses only (never browser pages, files or the extension) */
export function visitableUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.length > 4096) return undefined
  try {
    const url = new URL(raw.trim())
    return /^https?:$/.test(url.protocol) && url.hostname ? url.toString() : undefined
  } catch {
    return undefined
  }
}

/** How long to wait for the page to load, in range */
export function clampWait(ms: unknown): number {
  const n = Math.round(Number(ms))
  return Number.isFinite(n) && n > 0 ? Math.min(VISIT_MAX_WAIT_MS, Math.max(1000, n)) : VISIT_WAIT_MS
}

const LOGIN_HOST = /(^|\.)(login|signin|sso|auth|idp|accounts|adfs|okta|oauth)[.-]|(^|\.)(okta|oktapreview|onelogin|auth0|duosecurity|pingone|pingidentity|microsoftonline)\.com$|^accounts\.google\.com$|^login\.live\.com$|^id\./i
const LOGIN_PATH = /\/(login|log-in|signin|sign-in|sso|saml2?|oauth2?|openid|authorize|cas\/login|adfs)(\/|$)/i

/**
 * Did the visit land on a sign-in page instead of the page asked for? A different host that looks like an identity
 * provider, or a sign-in path that the address asked for did not have.
 */
export function looksLikeLogin(requested: string, landed: string | undefined): boolean {
  if (!landed) return false
  let from: URL
  let to: URL
  try {
    from = new URL(requested)
    to = new URL(landed)
  } catch {
    return false
  }
  const signInPath = LOGIN_PATH.test(to.pathname) && !LOGIN_PATH.test(from.pathname)
  if (to.hostname !== from.hostname) return LOGIN_HOST.test(to.hostname) || signInPath
  return signInPath
}

/**
 * Is this address, on its own, a sign-in page (an identity provider's host, or a sign-in path)? For waiting until a tab
 * that was left on one moves on (`ext.waitSignin`), where there is no address that was asked for to compare with.
 */
export function isSignInUrl(url: string | undefined): boolean {
  if (!url) return false
  try {
    const u = new URL(url)
    return /^https?:$/.test(u.protocol) && (LOGIN_HOST.test(u.hostname) || LOGIN_PATH.test(u.pathname))
  } catch {
    return false
  }
}

/** How long one `ext.waitSignin` call may wait: the helper gives a call at most 120 s, so the command line asks again */
export const WAIT_SIGNIN_CHUNK_MS = 100_000
export const clampSigninChunk = (ms: unknown) => {
  const n = Math.round(Number(ms))
  return Number.isFinite(n) && n > 0 ? Math.min(WAIT_SIGNIN_CHUNK_MS, Math.max(1000, n)) : WAIT_SIGNIN_CHUNK_MS
}
