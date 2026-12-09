import { describe, expect, it } from 'vitest'
import { RELEASES_PAGE, afterCheck, availableUpdate, isNewer, normalizeUpdateState, parseRelease, parseVersion } from '../updates'

const release = (tag: string, extra: Record<string, unknown> = {}) => ({
  tag_name: tag,
  html_url: `https://github.com/madpin/gambiarra/releases/tag/${tag}`,
  published_at: '2026-12-10T10:00:00Z',
  assets: [{ name: 'gambiarra-chromium.zip', browser_download_url: `https://github.com/madpin/gambiarra/releases/download/${tag}/gambiarra-chromium.zip` }],
  ...extra,
})

describe('versions', () => {
  it('read tags with or without a v', () => {
    expect(parseVersion('v0.10.2')).toEqual({ parts: [0, 10, 2], pre: false })
    expect(parseVersion('1.0.0-beta.1')).toEqual({ parts: [1, 0, 0], pre: true })
    expect(parseVersion('latest')).toBeUndefined()
  })
  it('compare as numbers, not as text', () => {
    expect(isNewer('0.10.0', '0.9.0')).toBe(true)
    expect(isNewer('v0.8.1', '0.8.0')).toBe(true)
    expect(isNewer('1.0', '0.99.99')).toBe(true)
    expect(isNewer('0.8.0', '0.8.0')).toBe(false)
    expect(isNewer('0.7.9', '0.8.0')).toBe(false)
    expect(isNewer('0.8', '0.8.0')).toBe(false)
  })
  it('never offer a pre-release, or something that is not a version', () => {
    expect(isNewer('9.0.0-rc.1', '0.8.0')).toBe(false)
    expect(isNewer('nightly', '0.8.0')).toBe(false)
  })
})

describe('the latest release', () => {
  it('gives the version, its page and the zip', () => {
    expect(parseRelease(release('v0.9.0'))).toEqual({
      version: '0.9.0',
      url: 'https://github.com/madpin/gambiarra/releases/tag/v0.9.0',
      download: 'https://github.com/madpin/gambiarra/releases/download/v0.9.0/gambiarra-chromium.zip',
      publishedAt: '2026-12-10T10:00:00Z',
    })
  })
  it('ignores drafts, pre-releases and answers that are not a release', () => {
    expect(parseRelease(release('v0.9.0', { draft: true }))).toBeUndefined()
    expect(parseRelease(release('v0.9.0', { prerelease: true }))).toBeUndefined()
    expect(parseRelease({ message: 'API rate limit exceeded' })).toBeUndefined()
    expect(parseRelease(null)).toBeUndefined()
  })
  it('only keeps links to GitHub', () => {
    const odd = parseRelease(release('v0.9.0', { html_url: 'https://evil.example/x', assets: [{ name: 'gambiarra-chromium.zip', browser_download_url: 'http://evil.example/z.zip' }] }))
    expect(odd).toEqual({ version: '0.9.0', url: RELEASES_PAGE, publishedAt: '2026-12-10T10:00:00Z' })
  })
})

describe('after a check', () => {
  const found = parseRelease(release('v0.9.0'))!
  it('notifies once per new version', () => {
    const first = afterCheck(undefined, found, undefined, '0.8.0', 1)
    expect(first.notify).toBe(true)
    expect(first.state.notified).toBe('0.9.0')
    const again = afterCheck(first.state, found, undefined, '0.8.0', 2)
    expect(again.notify).toBe(false)
    expect(again.update?.version).toBe('0.9.0')
    const newer = afterCheck(again.state, parseRelease(release('v0.10.0')), undefined, '0.8.0', 3)
    expect(newer.notify).toBe(true)
  })
  it('says nothing when up to date', () => {
    const r = afterCheck(undefined, found, undefined, '0.9.0', 1)
    expect(r.notify).toBe(false)
    expect(r.update).toBeUndefined()
  })
  it('keeps what it knew when a check fails, without notifying again', () => {
    const ok = afterCheck(undefined, found, undefined, '0.8.0', 1)
    const failed = afterCheck(ok.state, undefined, 'offline', '0.8.0', 2)
    expect(failed.state).toMatchObject({ checkedAt: 2, error: 'offline', latest: { version: '0.9.0' } })
    expect(failed.notify).toBe(false)
  })
  it('stops offering an update once it is installed', () => {
    const { state } = afterCheck(undefined, found, undefined, '0.8.0', 1)
    expect(availableUpdate(state, '0.8.0')?.version).toBe('0.9.0')
    expect(availableUpdate(state, '0.9.0')).toBeUndefined()
  })
})

describe('stored state', () => {
  it('drops anything invalid', () => {
    expect(normalizeUpdateState(undefined)).toBeUndefined()
    expect(normalizeUpdateState({ checkedAt: 1, latest: { version: '0.9.0', url: 'https://evil.example' } })).toEqual({ checkedAt: 1 })
    expect(normalizeUpdateState({ checkedAt: 1, latest: { version: '0.9.0', url: 'https://github.com/madpin/gambiarra/releases/latest' }, notified: '0.9.0' }))
      .toEqual({ checkedAt: 1, latest: { version: '0.9.0', url: 'https://github.com/madpin/gambiarra/releases/latest' }, notified: '0.9.0' })
  })
})
