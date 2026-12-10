/** Importing and exporting groups: parse a file, merge it or replace with it. Pure, so it is unit tested. */
import { type ParsedSnapshot, parseSnapshot } from './config'
import { mergeGroups, parseGroups } from './groups'
import type { GroupConfiguration } from './types'

export type ImportMode = 'merge' | 'replace'
export type ImportPlan =
  | { ok: true; groups: GroupConfiguration[]; added: number; merged: number; total: number; /** Only a full export carries these */ settings?: ParsedSnapshot['settings']; appearance?: ParsedSnapshot['appearance']; popup?: ParsedSnapshot['popup']; sessions?: ParsedSnapshot['sessions'] }
  | { ok: false; error: string }

/**
 * Two kinds of file: a bare list of groups (Auto-Group Tabs, the original and the fork, and Gambiarra before 0.4),
 * and a full export (groups, feature settings, appearance, the toolbar popup). The first must keep importing unchanged.
 */
export function planImport(text: string, existing: GroupConfiguration[], mode: ImportMode): ImportPlan {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: 'This is not a JSON file. Use the file the other extension saved (its name ends in .json).' }
  }
  const full = parseSnapshot(raw)
  const incoming = full ? full.groups : parseGroups(raw)
  const extra = full ? { settings: full.settings, appearance: full.appearance, popup: full.popup, sessions: full.sessions } : {}
  // A full export of someone who has no groups yet is still worth importing for its settings
  if (!incoming.length && !(full?.settings || full?.appearance || full?.popup || full?.sessions?.length)) return { ok: false, error: 'No groups found in this file. Is it the export of Auto-Group Tabs or Gambiarra?' }
  if (mode === 'replace') return { ok: true, groups: incoming, added: incoming.length, merged: 0, total: incoming.length, ...extra }
  const { groups, added, merged } = mergeGroups(existing, incoming)
  return { ok: true, groups, added, merged, total: incoming.length, ...extra }
}

export const exportFileName = (date = new Date()) => `gambiarra-config-${date.toISOString().slice(0, 10)}.json`
