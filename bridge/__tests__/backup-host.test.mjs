import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BACKUP_HOST_NAME as LIB_NAME } from '../../src/lib/backup'
import { BACKUP_HOST_NAME } from '../../scripts/extension-key.mjs'
import { KEEP, PART, handle } from '../backup-host.mjs'
import { browsers, installHost, manifestFile, uninstallHost } from '../install.mjs'
import { MAX_TO_BROWSER, Reader, frame } from '../protocol.mjs'

const backup = (extra = {}) => JSON.stringify({ format: 'gambiarra-config', version: '0.12.0', groups: [], ...extra })
const fresh = () => mkdtempSync(join(tmpdir(), 'gb-backup-'))

describe('the backup helper', () => {
  it('keeps the latest backup and one dated copy a day, the last KEEP days, private to you', () => {
    const dir = join(fresh(), 'backups')
    for (let d = 1; d <= KEEP + 3; d++) expect(handle({ op: 'write', data: backup({ d }) }, { dir, now: new Date(Date.UTC(2026, 0, d)) })).toMatchObject({ ok: true })
    const files = readdirSync(dir).sort()
    expect(files.filter(f => f.startsWith('gambiarra-'))).toHaveLength(KEEP)
    expect(files).toContain('latest.json')
    expect(files).not.toContain('gambiarra-2026-01-01.json')
    expect(JSON.parse(readFileSync(join(dir, 'latest.json'), 'utf8')).d).toBe(KEEP + 3)
    expect(statSync(join(dir, 'latest.json')).mode & 0o077).toBe(0)
  })
  it('refuses what is not a Gambiarra backup', () => {
    const dir = fresh()
    expect(handle({ op: 'write', data: '{"format":"other"}' }, { dir }).ok).toBe(false)
    expect(handle({ op: 'write', data: 'nope' }, { dir }).ok).toBe(false)
    expect(handle({ op: 'write' }, { dir }).ok).toBe(false)
    expect(handle({ op: 'delete' }, { dir }).ok).toBe(false)
    expect(existsSync(join(dir, 'latest.json'))).toBe(false)
    expect(handle({ op: 'read' }, { dir })).toMatchObject({ ok: false, code: 'none' })
  })
  it('reads a large backup back in parts, each one small enough for the browser', () => {
    const dir = fresh()
    const big = backup({ sessions: Array.from({ length: 3000 }, (_, i) => ({ id: `s${i}`, name: `quote " and \\ backslash é ${"x".repeat(400)}`, tabs: [] })) })
    expect(big.length).toBeGreaterThan(MAX_TO_BROWSER)
    handle({ op: 'write', data: big }, { dir })
    const first = handle({ op: 'read', part: 0 }, { dir })
    expect(first.parts).toBe(Math.ceil(big.length / PART))
    const parts = [first]
    for (let i = 1; i < first.parts; i++) parts.push(handle({ op: 'read', part: i }, { dir }))
    for (const reply of parts) expect(frame(reply).length).toBeLessThan(MAX_TO_BROWSER)
    expect(parts.map(r => r.chunk).join('')).toBe(big)
  })
  it('answers one message from the browser and leaves', async () => {
    const dir = fresh()
    const child = spawn(process.execPath, [join(process.cwd(), 'bridge/backup-host.mjs')], { env: { ...process.env, GAMBIARRA_BACKUPS: dir }, stdio: ['pipe', 'pipe', 'pipe'] })
    const reply = new Promise(resolve => {
      const reader = new Reader(resolve)
      child.stdout.on('data', c => reader.push(c))
    })
    child.stdin.write(frame({ op: 'write', data: backup() }))
    expect(await reply).toMatchObject({ ok: true, file: join(dir, 'latest.json') })
    expect(await new Promise(resolve => child.on('exit', resolve))).toBe(0)
  })
  it('is registered by install-host next to the bridge, and removed with it; both spell its name the same', () => {
    expect(LIB_NAME).toBe(BACKUP_HOST_NAME)
    const root = fresh()
    const env = { ...process.env, GAMBIARRA_HOME: join(root, 'c'), GAMBIARRA_STATE: join(root, 's') }
    const home = join(root, 'home')
    mkdirSync(browsers('darwin', home)[0][1], { recursive: true })
    installHost({ env, home, platform: 'darwin' })
    const file = manifestFile(browsers('darwin', home)[0][1], BACKUP_HOST_NAME)
    const manifest = JSON.parse(readFileSync(file, 'utf8'))
    expect(manifest.name).toBe(BACKUP_HOST_NAME)
    expect(readFileSync(manifest.path, 'utf8')).toMatch(/exec ".+" ".+backup-host\.mjs"/)
    uninstallHost({ env, home, platform: 'darwin' })
    expect(existsSync(file)).toBe(false)
  })
})
