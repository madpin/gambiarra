/**
 * Backups that survive removing the extension (the browser erases an extension's storage when it is removed):
 * the full export (lib/config) plus the saved sessions, written outside the browser by the backup feature.
 * Pure, so it is unit tested; the feature (features/backup) and the restore card (ui/Restore) do the browser part.
 */
import { type FeatureSettings, defaultSettings } from '../core/settings'
import { type Snapshot, snapshot } from './config'
import type { PopupLayout } from './popup-layout'
import type { Session } from './sessions'
import type { Appearance } from './themes'
import type { GroupConfiguration } from './types'

/** The backup helper's native messaging name (bridge/backup-host.mjs; registered by `make install-host`) */
export const BACKUP_HOST_NAME = 'dev.madpin.gambiarra.backup'
/** Where the Downloads copy goes, under the browser's download folder */
export const BACKUP_FILE = 'Gambiarra/gambiarra-backup.json'
/** What the last backup did, in storage.local */
export const BACKUP_STATE_KEY = 'backupState'

export type BackupTarget = 'downloads' | 'helper'
export type BackupState = {
  /** Fingerprint of what was last written, so an unchanged day writes nothing */
  fingerprint?: string
  at?: number
  results: Partial<Record<BackupTarget, { at: number; ok: boolean; message: string }>>
}

export type BackupInput = {
  version: string
  settings: FeatureSettings
  groups: GroupConfiguration[]
  appearance: Appearance
  popup: PopupLayout
  sessions: Session[]
  now?: Date
}

/** A full export with the sessions in it: the importer reads it like any export */
export function buildBackup(input: BackupInput): Snapshot {
  return { ...snapshot(input.version, input.settings, input.groups, input.appearance, input.now), popup: input.popup, sessions: input.sessions }
}

/** The settings, ignoring the backup's own switch and the bridge's (which a restore never brings back) */
const comparable = (s: FeatureSettings) => JSON.stringify({ ...s, backup: undefined, bridge: undefined })

/**
 * Is there anything to keep? A fresh install has nothing, and writing it would overwrite the one good copy
 * (switching backup on again after a reinstall, before restoring, is exactly when that would happen)
 */
export function worthBackingUp(input: Pick<BackupInput, 'settings' | 'groups' | 'sessions'>): boolean {
  return input.groups.length > 0 || input.sessions.length > 0 || comparable(input.settings) !== comparable(defaultSettings())
}

/** Changes when the content does (not the date it was written) */
export function backupFingerprint(backup: Snapshot): string {
  const text = JSON.stringify({ ...backup, exportedAt: undefined, version: undefined })
  // FNV-1a, 32 bits, plus the length: enough to tell "changed" from "same"
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return `${hash.toString(16)}-${text.length}`
}

export function normalizeBackupState(raw: unknown): BackupState {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Partial<BackupState>
  const results: BackupState['results'] = {}
  for (const target of ['downloads', 'helper'] as const) {
    const r = value.results?.[target]
    if (r && typeof r.at === 'number' && typeof r.ok === 'boolean' && typeof r.message === 'string') results[target] = { at: r.at, ok: r.ok, message: r.message.slice(0, 300) }
  }
  return {
    ...(typeof value.fingerprint === 'string' ? { fingerprint: value.fingerprint } : {}),
    ...(typeof value.at === 'number' ? { at: value.at } : {}),
    results,
  }
}

/** UTF-8 text as base64, for a data: address the worker can download (it has no blob URLs) */
export function base64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

/** Chrome refuses addresses longer than 2 MB, which caps what a data: download can carry */
export const MAX_DATA_URL = 2 * 1024 * 1024

/** What a helper error means, in words the user can act on */
export function explainHelperError(message: string): string {
  if (/not found|not registered|forbidden|access to the specified native messaging host/i.test(message)) return 'The backup helper is not set up on this computer. Run make install-host in the Gambiarra folder once (it needs the checkout, see the README).'
  if (/exited|disconnected|crashed/i.test(message)) return 'The backup helper stopped before answering. Check that node still works, then run make install-host again.'
  return message
}

/** Joins the parts of a backup read from the helper, which sends it in pieces under the browser's 1 MB per message */
export function joinParts(parts: readonly { part: number; parts: number; chunk: string }[]): string | undefined {
  if (!parts.length) return undefined
  const total = parts[0].parts
  if (parts.length !== total || parts.some((p, i) => p.part !== i || p.parts !== total)) return undefined
  return parts.map(p => p.chunk).join('')
}
