/**
 * "Tell me about new versions": what the latest GitHub release is, whether it is newer than the version running, and
 * whether to say so. Pure, no browser APIs, unit tested. The feature (features/updates) fetches and stores.
 *
 * An extension loaded unpacked (the release zip, or a build from source) cannot update itself: the browser only
 * updates extensions from a store. So this only tells you, and links to the download.
 */

export const REPO = 'madpin/gambiarra'
export const LATEST_RELEASE_API = `https://api.github.com/repos/${REPO}/releases/latest`
export const RELEASES_PAGE = `https://github.com/${REPO}/releases/latest`

/** What the last check found, kept in storage.local (per computer) under UPDATE_KEY */
export type UpdateState = {
  checkedAt: number
  /** The newest release, when the check worked */
  latest?: { version: string; url: string; download?: string; publishedAt?: string }
  /** Why the last check did not work (offline, rate limited, …); the previous `latest` is kept */
  error?: string
  /** The version a notification was shown for, so each new version is announced once */
  notified?: string
}

export const UPDATE_KEY = 'updateCheck'

/** `v0.10.0`, `0.10.0` and `0.10.0-beta.1` as numbers to compare; undefined when it is not a version */
export function parseVersion(raw: string): { parts: number[]; pre: boolean } | undefined {
  const m = /^v?(\d+(?:\.\d+){0,3})(-[\w.]+)?$/.exec(raw.trim())
  if (!m) return undefined
  return { parts: m[1].split('.').map(Number), pre: !!m[2] }
}

/** Is `candidate` a newer version than `current`? Pre-releases never count as an update. */
export function isNewer(candidate: string, current: string): boolean {
  const a = parseVersion(candidate)
  const b = parseVersion(current)
  if (!a || !b || a.pre) return false
  for (let i = 0; i < Math.max(a.parts.length, b.parts.length); i++) {
    const x = a.parts[i] ?? 0
    const y = b.parts[i] ?? 0
    if (x !== y) return x > y
  }
  return false
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const httpsGithub = (v: unknown): v is string => typeof v === 'string' && /^https:\/\/(github\.com|objects\.githubusercontent\.com)\//.test(v)

/**
 * The release, from GitHub's "latest release" answer. Drafts and pre-releases are ignored (GitHub leaves them out of
 * "latest" anyway). Links are only kept when they point at GitHub: they are opened in a tab when you click.
 */
export function parseRelease(raw: unknown): UpdateState['latest'] | undefined {
  if (!isObject(raw) || raw.draft === true || raw.prerelease === true || typeof raw.tag_name !== 'string') return undefined
  const parsed = parseVersion(raw.tag_name)
  if (!parsed || parsed.pre) return undefined
  const version = parsed.parts.join('.')
  const assets = Array.isArray(raw.assets) ? raw.assets.filter(isObject) : []
  const zip = assets.find(a => typeof a.name === 'string' && /chromium.*\.zip$/i.test(a.name))?.browser_download_url
  return {
    version,
    url: httpsGithub(raw.html_url) ? raw.html_url : RELEASES_PAGE,
    ...(httpsGithub(zip) ? { download: zip } : {}),
    ...(typeof raw.published_at === 'string' ? { publishedAt: raw.published_at } : {}),
  }
}

export function normalizeUpdateState(raw: unknown): UpdateState | undefined {
  if (!isObject(raw) || typeof raw.checkedAt !== 'number') return undefined
  const latest = isObject(raw.latest) && typeof raw.latest.version === 'string' && parseVersion(raw.latest.version) && httpsGithub(raw.latest.url)
    ? { version: raw.latest.version, url: raw.latest.url, ...(httpsGithub(raw.latest.download) ? { download: raw.latest.download } : {}), ...(typeof raw.latest.publishedAt === 'string' ? { publishedAt: raw.latest.publishedAt } : {}) }
    : undefined
  return {
    checkedAt: raw.checkedAt,
    ...(latest ? { latest } : {}),
    ...(typeof raw.error === 'string' ? { error: raw.error } : {}),
    ...(typeof raw.notified === 'string' ? { notified: raw.notified } : {}),
  }
}

/** The update waiting for this version, if the last check found one */
export const availableUpdate = (state: UpdateState | undefined, current: string) =>
  state?.latest && isNewer(state.latest.version, current) ? state.latest : undefined

/** After a check: the state to store, and whether to show a notification (once per new version) */
export function afterCheck(previous: UpdateState | undefined, found: UpdateState['latest'] | undefined, error: string | undefined, current: string, now: number) {
  const latest = found ?? previous?.latest
  const state: UpdateState = { checkedAt: now, ...(latest ? { latest } : {}), ...(error ? { error } : {}), ...(previous?.notified ? { notified: previous.notified } : {}) }
  const update = availableUpdate(state, current)
  const notify = !!update && !error && previous?.notified !== update.version
  if (notify) state.notified = update!.version
  return { state, notify, update }
}
