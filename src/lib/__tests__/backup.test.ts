import { describe, expect, it } from 'vitest'
import { defaultSettings } from '../../core/settings'
import { backupFingerprint, base64Utf8, buildBackup, explainHelperError, joinParts, normalizeBackupState, worthBackingUp } from '../backup'
import { parseSnapshot } from '../config'
import { newGroup } from '../groups'
import { defaultPopupLayout } from '../popup-layout'
import { defaultAppearance } from '../themes'
import { planImport } from '../transfer'
import { MAX_SESSIONS, mergeSessions } from '../sessions'

const session = { id: 's1', name: 'Taxes', savedAt: 1, source: 'manual' as const, groups: [], tabs: [{ url: 'https://example.com/', title: 'Ex', pinned: false }] }
const work = newGroup('Work', ['github.com'])
const input = (over = {}) => ({ version: '0.12.0', settings: defaultSettings(), groups: [work], appearance: defaultAppearance, popup: defaultPopupLayout, sessions: [session], now: new Date(0), ...over })

describe('backup', () => {
  it('is a full export with the sessions, which the importer restores', () => {
    const backup = buildBackup(input())
    const parsed = parseSnapshot(JSON.parse(JSON.stringify(backup)))
    expect(parsed?.sessions).toEqual([session])
    expect(parsed?.groups.map(g => g.title)).toEqual(['Work'])
    const plan = planImport(JSON.stringify(backup), [], 'merge')
    expect(plan.ok && plan.sessions).toEqual([session])
  })
  it('restores a backup of someone with sessions but no groups', () => {
    const plan = planImport(JSON.stringify(buildBackup(input({ groups: [] }))), [], 'merge')
    expect(plan.ok).toBe(true)
  })
  it('never writes a fresh install over a good copy', () => {
    expect(worthBackingUp({ settings: defaultSettings(), groups: [], sessions: [] })).toBe(false)
    // Switching the backup itself on (and the bridge) is not something to keep
    const s = defaultSettings()
    expect(worthBackingUp({ settings: { ...s, backup: { ...s.backup, enabled: true }, bridge: { enabled: true } }, groups: [], sessions: [] })).toBe(false)
    expect(worthBackingUp({ settings: { ...s, collapse: { ...s.collapse, enabled: true } }, groups: [], sessions: [] })).toBe(true)
    expect(worthBackingUp({ settings: s, groups: [newGroup('x', ['a.com'])], sessions: [] })).toBe(true)
    expect(worthBackingUp({ settings: s, groups: [], sessions: [session] })).toBe(true)
  })
  it('fingerprints the content, not the day it was written', () => {
    const a = backupFingerprint(buildBackup(input({ now: new Date(0) })))
    expect(backupFingerprint(buildBackup(input({ now: new Date(1e12) })))).toBe(a)
    expect(backupFingerprint(buildBackup(input({ sessions: [] })))).not.toBe(a)
  })
  it('encodes any text for a data: address', () => {
    const text = '{"name":"Café ☕ 日本"}'
    const bytes = Uint8Array.from(atob(base64Utf8(text)), c => c.charCodeAt(0))
    expect(new TextDecoder().decode(bytes)).toBe(text)
  })
  it('adds restored sessions to the ones here, newest first, without repeats', () => {
    const at = (id: string, savedAt: number) => ({ ...session, id, savedAt })
    expect(mergeSessions([at('a', 5)], [at('a', 9), at('b', 7)]).map(s => [s.id, s.savedAt])).toEqual([['b', 7], ['a', 5]])
    expect(mergeSessions([], Array.from({ length: MAX_SESSIONS + 5 }, (_, i) => at(`s${i}`, i)))).toHaveLength(MAX_SESSIONS)
  })
  it('joins the parts the helper sends, and refuses a gap', () => {
    expect(joinParts([{ part: 0, parts: 2, chunk: 'ab' }, { part: 1, parts: 2, chunk: 'cd' }])).toBe('abcd')
    expect(joinParts([{ part: 0, parts: 2, chunk: 'ab' }])).toBeUndefined()
    expect(joinParts([])).toBeUndefined()
  })
  it('keeps a clean state, and explains a missing helper', () => {
    expect(normalizeBackupState(null)).toEqual({ results: {} })
    expect(normalizeBackupState({ fingerprint: 'f', at: 2, results: { downloads: { at: 1, ok: true, message: 'm' }, helper: { ok: 'x' } } })).toEqual({ fingerprint: 'f', at: 2, results: { downloads: { at: 1, ok: true, message: 'm' } } })
    expect(explainHelperError('Specified native messaging host not found.')).toMatch(/make install-host/)
  })
})
