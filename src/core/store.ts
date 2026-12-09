/**
 * Persistent storage. Everything lives in `storage.sync`:
 *  - `settings`: all feature settings (one small object)
 *  - `g:<id>`: one key per group configuration (the sync quota is 8 KB per
 *    key, so no compression is needed), ordered by `groupOrder`
 */
import { parseGroup } from '../lib/groups'
import type { GroupConfiguration } from '../lib/types'
import { normalizeSettings, type FeatureSettings } from './settings'

export const SETTINGS_KEY = 'settings'
export const GROUP_ORDER_KEY = 'groupOrder'
export const GROUP_PREFIX = 'g:'

export async function loadSettings(): Promise<FeatureSettings> {
  const stored = await chrome.storage.sync.get(SETTINGS_KEY)
  return normalizeSettings(stored[SETTINGS_KEY])
}

export async function saveSettings(settings: FeatureSettings) {
  await chrome.storage.sync.set({ [SETTINGS_KEY]: settings })
}

export async function loadGroups(): Promise<GroupConfiguration[]> {
  const all = await chrome.storage.sync.get(null)
  return groupsFromStorage(all)
}

export function groupsFromStorage(all: Record<string, unknown>) {
  const order = Array.isArray(all[GROUP_ORDER_KEY])
    ? (all[GROUP_ORDER_KEY] as unknown[]).filter(
        (id): id is string => typeof id === 'string',
      )
    : []
  const groups: GroupConfiguration[] = []
  for (const id of order) {
    const group = parseGroup(all[GROUP_PREFIX + id])
    if (group) groups.push({ ...group, id })
  }
  return groups
}

export async function saveGroups(groups: GroupConfiguration[]) {
  const current = await chrome.storage.sync.get(null)
  const items: Record<string, unknown> = {
    [GROUP_ORDER_KEY]: groups.map(g => g.id),
  }
  for (const group of groups) {
    const key = GROUP_PREFIX + group.id
    if (JSON.stringify(current[key]) !== JSON.stringify(group)) items[key] = group
  }
  const keep = new Set(groups.map(g => GROUP_PREFIX + g.id))
  const stale = Object.keys(current).filter(
    k => k.startsWith(GROUP_PREFIX) && !keep.has(k),
  )
  // Write before removing, so a crash in between can't lose configuration
  await chrome.storage.sync.set(items)
  if (stale.length) await chrome.storage.sync.remove(stale)
}

/** Update a single group in place, leaving the rest of the configuration alone */
export async function updateGroup(
  id: string,
  update: (group: GroupConfiguration) => GroupConfiguration,
) {
  const key = GROUP_PREFIX + id
  const group = parseGroup((await chrome.storage.sync.get(key))[key])
  if (group) await chrome.storage.sync.set({ [key]: update({ ...group, id }) })
}
