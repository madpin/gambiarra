/**
 * The whole configuration as one file (export, import) and as one object an assistant can read and change
 * through the bridge. Pure, no browser APIs, so it is unit tested.
 *
 * Deliberately not in it: the bridge's own switch and its capabilities. They decide what an assistant may do, so
 * neither an imported file nor an assistant may change them (see `planSettingsPatch`).
 */
import { type FeatureId, type FeatureSettings, featureIds, normalizeSettings } from '../core/settings'
import { mergeGroups, parseGroup, parseGroups } from './groups'
import { type PopupLayout, normalizePopupLayout } from './popup-layout'
import { type Session, normalizeSessions } from './sessions'
import { type Appearance, normalizeAppearance } from './themes'
import type { GroupConfiguration } from './types'

export const CONFIG_FORMAT = 'gambiarra-config'

export type Snapshot = {
  format: typeof CONFIG_FORMAT
  /** The extension version that wrote it */
  version: string
  exportedAt: string
  settings: FeatureSettings
  groups: GroupConfiguration[]
  appearance: Appearance
  /** What the toolbar popup shows (since 0.12.0) */
  popup?: PopupLayout
  /** Saved sessions: only in automatic backups (lib/backup), which keep everything */
  sessions?: Session[]
}

export const snapshot = (version: string, settings: FeatureSettings, groups: GroupConfiguration[], appearance: Appearance, now = new Date()): Snapshot => ({
  format: CONFIG_FORMAT,
  version,
  exportedAt: now.toISOString(),
  settings,
  groups,
  appearance,
})

export type ParsedSnapshot = { settings?: FeatureSettings; groups: GroupConfiguration[]; appearance?: Appearance; popup?: PopupLayout; sessions?: Session[] }

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * Reads a full export. Anything else (a bare list of groups, as Auto-Group Tabs writes) is not a snapshot: `undefined`.
 * Every part is normalized, so a hand-edited or older file cannot store anything invalid.
 */
export function parseSnapshot(raw: unknown): ParsedSnapshot | undefined {
  if (!isObject(raw) || raw.format !== CONFIG_FORMAT) return undefined
  return {
    settings: isObject(raw.settings) ? normalizeSettings(raw.settings) : undefined,
    groups: parseGroups(raw.groups),
    appearance: isObject(raw.appearance) ? normalizeAppearance(raw.appearance) : undefined,
    popup: isObject(raw.popup) ? normalizePopupLayout(raw.popup) : undefined,
    sessions: Array.isArray(raw.sessions) ? normalizeSessions(raw.sessions) : undefined,
  }
}

/** The bridge section never travels: an imported file must not switch assistants on or off */
export const keepBridge = (incoming: FeatureSettings, current: FeatureSettings): FeatureSettings => ({ ...incoming, bridge: current.bridge })

/**
 * Permissions a feature needs once it is on. The browser only grants them on a click by the user, which an
 * assistant cannot make, so a feature that lacks them has to be switched on by the user.
 */
export const featureNeeds: Partial<Record<FeatureId, { permissions?: string[]; origins?: string[] }>> = {
  share: { permissions: ['clipboardWrite'] },
  gestures: { origins: ['<all_urls>'] },
  bookmarks: { permissions: ['bookmarks'] },
  updateCheck: { permissions: ['notifications'] },
  backup: { permissions: ['downloads'] },
  commandCenter: { permissions: ['bookmarks', 'history'] },
}

export type PatchPlan = { ok: true; settings: FeatureSettings; turnedOn: FeatureId[] } | { ok: false; error: string }

/**
 * Applies `{ feature: { setting: value } }` to the settings, section by section. Refuses the bridge section and
 * unknown names instead of ignoring them, so an assistant learns what it cannot do.
 */
export function planSettingsPatch(current: FeatureSettings, patch: unknown): PatchPlan {
  if (!isObject(patch)) return { ok: false, error: 'settings must be an object like {"collapse":{"enabled":true}}' }
  const next: Record<string, unknown> = { ...current }
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'bridge') return { ok: false, error: 'The bridge settings are for the user to change: they decide what assistants may do. Ask the user to change them in Gambiarra, Assistants.' }
    if (!(featureIds as readonly string[]).includes(key)) return { ok: false, error: `unknown feature "${key}". Known: ${featureIds.filter(f => f !== 'bridge').join(', ')}` }
    if (!isObject(value)) return { ok: false, error: `"${key}" must be an object of settings` }
    next[key] = { ...(current as Record<string, unknown>)[key as FeatureId] as object, ...value }
  }
  const settings = normalizeSettings(next)
  // Closing tabs on a timer is for the user to ask for: an assistant that could switch it on could close tabs without ever asking
  if (settings.staleTabs.autoClose && !current.staleTabs.autoClose) {
    return { ok: false, error: 'Closing unused tabs automatically is for the user to switch on (Gambiarra, Tab groups, Tidy up). Ask them.' }
  }
  // Nor may it make an automatic closing the user set up close more: sooner, grouped tabs too, or back on after being off
  const was = current.staleTabs
  const now = settings.staleTabs
  if (now.autoClose && ((now.enabled && !was.enabled) || now.days < was.days || (was.skipGrouped && !now.skipGrouped))) {
    return { ok: false, error: 'Unused tabs are closed automatically: closing them sooner, closing grouped tabs too, or switching it back on is for the user to change (Gambiarra, Tab groups, Tidy up). Ask them.' }
  }
  const turnedOn = featureIds.filter(id => settings[id].enabled && !current[id].enabled)
  return { ok: true, settings, turnedOn }
}

/** Add or change groups without removing any: same id replaces, same name and color is merged, the rest is added */
export function upsertGroups(existing: GroupConfiguration[], raw: unknown): { groups: GroupConfiguration[]; changed: number } | { error: string } {
  if (!Array.isArray(raw) || !raw.length) return { error: 'groups must be a non-empty list of {title, color, matchers, options?}' }
  const incoming = raw.map(parseGroup)
  const bad = incoming.findIndex(g => !g)
  if (bad >= 0) return { error: `group ${bad + 1} is not valid: it needs a title, a tab group color and a list of matchers` }
  const valid = incoming as GroupConfiguration[]
  const byId = new Map(existing.map(g => [g.id, g]))
  const replacing = valid.filter(g => byId.has(g.id))
  let groups = existing.map(g => replacing.find(r => r.id === g.id) ?? g)
  const added = mergeGroups(groups, valid.filter(g => !byId.has(g.id)))
  groups = added.groups
  return { groups, changed: replacing.length + added.added + added.merged }
}
