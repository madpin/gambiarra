/** Pure matching for site rules (auto-close, tab rules), kept free of browser APIs for unit tests */

/** What auto-close rules and tab rules have in common: which sites, and optionally which paths */
export type HostRule = {
  enabled: boolean
  /** Host suffixes, e.g. "zoom.us" matches zoom.us and *.zoom.us */
  hosts: string[]
  /** Only when the URL path (and query) matches this regular expression (empty: any) */
  pathRegex: string
}

export function hostMatches(host: string, suffix: string) {
  host = host.toLowerCase()
  return host === suffix || host.endsWith('.' + suffix)
}

/** Host suffixes as typed ("*.Zoom.us, meet.google.com") or stored, cleaned; anything that is not a string is dropped */
export function normalizeHosts(raw: unknown): string[] {
  const list = typeof raw === 'string' ? raw.split(/[\s,]+/) : Array.isArray(raw) ? raw : []
  return [...new Set(list.filter((h): h is string => typeof h === 'string').map(h => h.trim().toLowerCase().replace(/^\*?\./, '')).filter(Boolean))]
}

/** The first enabled rule that wants this URL */
export function ruleFor<R extends HostRule>(rules: readonly R[], rawUrl: string | undefined): R | undefined {
  if (!rawUrl) return undefined
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return undefined
  }
  if (!/^https?:$/.test(url.protocol)) return undefined

  return rules.find(rule => {
    if (!rule.enabled || !rule.hosts.some(h => hostMatches(url.hostname, h))) return false
    if (!rule.pathRegex) return true
    try {
      return new RegExp(rule.pathRegex).test(url.pathname + url.search)
    } catch {
      return false
    }
  })
}

const TRACKING = /^(utm_[a-z_]+|fbclid|gclid|gbraid|wbraid|dclid|msclkid|ttclid|twclid|li_fat_id|mc_cid|mc_eid|mkt_tok|igshid|yclid|_hsenc|_hsmi|_ga|_gl|vero_id|ref_src|ref_url|oly_anon_id|oly_enc_id)$/i

/** Remove well-known tracking parameters, leaving everything else untouched */
export function cleanUrl(rawUrl: string) {
  try {
    const url = new URL(rawUrl)
    for (const key of [...url.searchParams.keys()]) {
      if (TRACKING.test(key)) url.searchParams.delete(key)
    }
    return url.toString()
  } catch {
    return rawUrl
  }
}
