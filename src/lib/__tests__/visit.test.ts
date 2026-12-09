import { describe, expect, it } from 'vitest'
import { checkCall } from '../bridge'
import { VISIT_MAX_WAIT_MS, VISIT_WAIT_MS, WAIT_SIGNIN_CHUNK_MS, clampSigninChunk, clampWait, isSignInUrl, looksLikeLogin, visitableUrl } from '../visit'

describe('visitableUrl', () => {
  it('opens web addresses only', () => {
    expect(visitableUrl(' https://wiki.example.com/page?x=1 ')).toBe('https://wiki.example.com/page?x=1')
    for (const bad of ['chrome://settings', 'file:///etc/passwd', 'chrome-extension://abc/options.html', 'javascript:alert(1)', 'about:blank', 'nonsense', 3, undefined, `https://a.com/${'x'.repeat(5000)}`])
      expect(visitableUrl(bad), String(bad).slice(0, 40)).toBeUndefined()
  })
  it('keeps the wait in range', () => {
    expect(clampWait(undefined)).toBe(VISIT_WAIT_MS)
    expect(clampWait(10)).toBe(1000)
    expect(clampWait(1e9)).toBe(VISIT_MAX_WAIT_MS)
  })
})

describe('looksLikeLogin', () => {
  it('sees a redirect to an identity provider or a sign-in path', () => {
    expect(looksLikeLogin('https://wiki.corp.example.com/x', 'https://acme.okta.com/app/sso/saml')).toBe(true)
    expect(looksLikeLogin('https://docs.example.com/d/1', 'https://accounts.google.com/v3/signin')).toBe(true)
    expect(looksLikeLogin('https://jira.example.com/browse/X-1', 'https://login.microsoftonline.com/common/oauth2')).toBe(true)
    expect(looksLikeLogin('https://app.example.com/report', 'https://app.example.com/login?next=/report')).toBe(true)
    expect(looksLikeLogin('https://example.com/a', 'https://sso.example.com/')).toBe(true)
  })
  it('does not cry wolf for ordinary redirects, or a login page that was asked for', () => {
    expect(looksLikeLogin('https://example.com/a', 'https://www.example.com/a')).toBe(false)
    expect(looksLikeLogin('https://bit.ly/x', 'https://news.example.com/story')).toBe(false)
    expect(looksLikeLogin('https://app.example.com/login', 'https://app.example.com/login')).toBe(false)
    expect(looksLikeLogin('https://example.com/blog/authorization-explained', 'https://example.com/blog/authorization-explained')).toBe(false)
    expect(looksLikeLogin('https://example.com/a', undefined)).toBe(false)
  })
})

describe('isSignInUrl', () => {
  it('knows a sign-in page by its address alone', () => {
    for (const url of ['https://acme.okta.com/app/sso/saml', 'https://accounts.google.com/v3/signin', 'https://login.microsoftonline.com/common/oauth2', 'https://app.example.com/login?next=/report', 'https://sso.example.com/', 'http://127.0.0.1:3000/login?next=/x'])
      expect(isSignInUrl(url), url).toBe(true)
  })
  it('and an ordinary page as not one', () => {
    for (const url of ['https://app.example.com/report', 'https://example.com/blog/authorization-explained', 'https://www.example.com/', 'chrome://settings', 'nonsense', undefined])
      expect(isSignInUrl(url), String(url)).toBe(false)
  })
  it('keeps one wait under what the helper allows a call', () => {
    expect(clampSigninChunk(undefined)).toBe(WAIT_SIGNIN_CHUNK_MS)
    expect(clampSigninChunk(5)).toBe(1000)
    expect(clampSigninChunk(1e9)).toBe(WAIT_SIGNIN_CHUNK_MS)
    expect(WAIT_SIGNIN_CHUNK_MS).toBeLessThan(115_000)
  })
})

describe('policy', () => {
  it('visiting needs both reading pages and tabs; a recipe plan needs the recipes capability and no confirm', () => {
    expect(checkCall('ext.visit', ['read'], false)).toMatchObject({ ok: false, reason: 'capability-off', capability: 'tabs' })
    expect(checkCall('ext.visit', ['tabs'], false)).toMatchObject({ ok: false, reason: 'capability-off', capability: 'read' })
    expect(checkCall('ext.visit', ['read', 'tabs'], false)).toMatchObject({ ok: true })
    expect(checkCall('ext.recipePlan', ['tabs'], false)).toMatchObject({ ok: false, capability: 'recipes' })
    expect(checkCall('ext.recipePlan', ['recipes'], false)).toMatchObject({ ok: true })
  })
  it('waiting for a sign-in only needs tabs, and no yes', () => {
    expect(checkCall('ext.waitSignin', ['read'], false)).toMatchObject({ ok: false, reason: 'capability-off', capability: 'tabs' })
    expect(checkCall('ext.waitSignin', ['tabs'], false)).toMatchObject({ ok: true, capability: 'tabs' })
  })
})
