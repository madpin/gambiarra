import { describe, expect, it } from 'vitest'
// @ts-ignore plain JS module
import { manifest } from '../../../scripts/manifest.mjs'
import { capabilities } from '../bridge'

describe('manifest', () => {
  it('has the version of package.json, the one place it is written', async () => {
    const { readFileSync } = await import('node:fs')
    const { version } = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'))
    expect((manifest('chromium') as any).version).toBe(version)
    expect((manifest('gecko') as any).version).toBe(version)
  })
  it('gives the extension a fixed id and asks for the helper permission only on demand', () => {
    const m: any = manifest('chromium')
    expect(m.key).toBeTruthy()
    expect(m.optional_permissions).toContain('nativeMessaging')
    expect(m.permissions).not.toContain('nativeMessaging')
    expect((manifest('chromium', { test: true }) as any).permissions).toContain('nativeMessaging')
    expect((manifest('gecko') as any).key).toBeUndefined()
  })
  it('has no host permissions, except in the end-to-end test build', () => {
    const hosts = (m: any) => m.host_permissions
    expect(hosts(manifest('chromium'))).toBeUndefined()
    expect(hosts(manifest('chromium', { full: true }))).toBeUndefined()
    expect(hosts(manifest('chromium', { test: true }))).toEqual(['http://127.0.0.1/*'])
  })
  it('never passes the test flag when installing or zipping', async () => {
    const { readFileSync } = await import('node:fs')
    const make = readFileSync(new URL('../../../Makefile', import.meta.url), 'utf8')
    const lines = make.split('\n').filter(l => /build\.mjs|build:chromium|run --silent build/.test(l))
    const install = make.slice(make.indexOf('install-user:'), make.indexOf('install-cli:'))
    const zip = make.slice(make.indexOf('zip:'), make.indexOf('clean:'))
    expect(install).not.toContain('--test')
    expect(zip).not.toContain('--test')
    expect(zip).not.toContain('test:e2e')
    expect(lines.length).toBeGreaterThan(0)
  })
  it('lists every permission a bridge capability can request as optional, and none as required', () => {
    const m = manifest('chromium')
    for (const c of capabilities)
      for (const p of c.permissions) {
        expect(m.optional_permissions, p).toContain(p)
        expect(m.permissions, p).not.toContain(p)
      }
    for (const c of capabilities) for (const o of c.origins ?? []) expect(m.optional_host_permissions).toContain(o)
  })
  it('declares what cannot be optional only in the full build', () => {
    for (const c of capabilities)
      for (const p of c.requires ?? []) {
        expect(manifest('chromium').permissions).not.toContain(p)
        expect(manifest('chromium', { full: true }).permissions).toContain(p)
      }
    expect(manifest('chromium').optional_permissions).not.toContain('debugger')
  })
  it('keeps the scary permissions out of the install prompt', () => {
    const m: any = manifest('chromium')
    expect(m.host_permissions).toBeUndefined()
    expect(m.permissions).not.toContain('debugger')
  })
})
