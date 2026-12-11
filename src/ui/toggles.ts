import type { FeatureId, FeatureSettings } from '../core/settings'
import { loadSettings, saveSettings } from '../core/store'
import { loadBridgeConfig } from '../features/bridge/store'
import { NATIVE_PERMISSION, permissionsFor } from '../lib/bridge'
import { useBridgeToggle } from './Bridge'
import type { Update } from './hooks'

export type Toggle = (id: FeatureId) => (on: boolean, input: HTMLInputElement) => void | Promise<void>

async function bridgeNeedsAllSites() {
  return permissionsFor((await loadBridgeConfig()).capabilities).origins.includes('<all_urls>')
}

async function bridgeNeedsNotifications() {
  return permissionsFor((await loadBridgeConfig()).capabilities).permissions.includes('notifications')
}

async function bridgeNeedsBookmarks() {
  return permissionsFor((await loadBridgeConfig()).capabilities).permissions.includes('bookmarks')
}

/** The permissions the backup needs for the places it writes to */
export const backupPermissions = (b: FeatureSettings['backup']) =>
  [...(b.toDownloads ? ['downloads'] : []), ...(b.toHelper ? [NATIVE_PERMISSION] : [])] as chrome.runtime.ManifestPermission[]

/** Gives back what the backup no longer needs, unless the bridge does (its capabilities, or its helper while it is set up) */
export async function releaseBackupPermissions(permissions: string[]) {
  const config = await loadBridgeConfig()
  const bridge = permissionsFor(config.capabilities).permissions
  const give = permissions.filter(p => !bridge.includes(p) && !(p === NATIVE_PERMISSION && config.capabilities.length))
  if (give.length) await chrome.permissions.remove({ permissions: give as chrome.runtime.ManifestPermission[] }).catch(() => {})
}

/** The on/off handlers: a few features need a permission or a wizard before they can be switched on */
export function useToggles(_settings: FeatureSettings, update: Update): Toggle {
  const bridge = useBridgeToggle(update)
  return id => async (enabled, input) => {
    if (id === 'bridge') return bridge(enabled, input)
    // Copying without a click in the page needs this permission, asked for only when the feature is wanted
    if (id === 'share' && enabled && !(await chrome.permissions.request({ permissions: ['clipboardWrite'] }))) {
      input.checked = false
      return
    }
    // The compass is a content script on every page, so it needs access to all sites
    if (id === 'gestures') {
      if (enabled && !(await chrome.permissions.request({ origins: ['<all_urls>'] }))) {
        input.checked = false
        return
      }
      await update(id, { enabled } as never)
      // Give the access back when nothing else (the bridge's page reading or cookies) needs it
      if (!enabled && !(await bridgeNeedsAllSites())) await chrome.permissions.remove({ origins: ['<all_urls>'] }).catch(() => {})
      return
    }
    // The organizer reads and changes bookmarks: asked for when it is switched on, given back when it is off
    if (id === 'bookmarks') {
      if (enabled && !(await chrome.permissions.request({ permissions: ['bookmarks'] }))) {
        input.checked = false
        return
      }
      await update(id, { enabled } as never)
      if (!enabled && !(await bridgeNeedsBookmarks()) && !(await loadSettings()).commandCenter.enabled && !(await loadSettings()).addressBar.enabled) await chrome.permissions.remove({ permissions: ['bookmarks'] }).catch(() => {})
      return
    }
    // The command center searches bookmarks and history (and sends the rest to the default search engine): asked for
    // together when it is switched on, given back when it is off unless the organizer or the bridge still needs them
    // The address bar search too, sharing them with the command center: each gives back only what the other does not use
    if (id === 'commandCenter' || id === 'addressBar') {
      if (enabled && !(await chrome.permissions.request({ permissions: ['bookmarks', 'history', 'search'] }))) {
        input.checked = false
        return
      }
      await update(id, { enabled } as never)
      if (!enabled) {
        const bridge = permissionsFor((await loadBridgeConfig()).capabilities).permissions
        const current = await loadSettings()
        const other = id === 'commandCenter' ? current.addressBar.enabled : current.commandCenter.enabled
        const give = (['bookmarks', 'history', 'search'] as const).filter(p => !other && !bridge.includes(p) && !(p === 'bookmarks' && current.bookmarks.enabled))
        if (give.length) await chrome.permissions.remove({ permissions: give as unknown as chrome.runtime.ManifestPermission[] }).catch(() => {})
      }
      return
    }
    // The update check says so with a notification: asked for when it is switched on, given back when it is off
    if (id === 'updateCheck') {
      if (enabled && !(await chrome.permissions.request({ permissions: ['notifications'] }))) {
        input.checked = false
        return
      }
      await update(id, { enabled } as never)
      if (!enabled && !(await bridgeNeedsNotifications())) await chrome.permissions.remove({ permissions: ['notifications'] }).catch(() => {})
      return
    }
    // The backup writes a file (downloads) and/or talks to its helper (nativeMessaging): asked for when it is switched on,
    // given back when it is off unless the bridge still uses them
    if (id === 'backup') {
      const current = await loadSettings()
      const wanted = backupPermissions(current.backup)
      if (enabled && wanted.length && !(await chrome.permissions.request({ permissions: wanted }))) {
        input.checked = false
        return
      }
      await update(id, { enabled } as never)
      if (!enabled) await releaseBackupPermissions(wanted)
      return
    }
    // Unused tabs are saved to a session before they close, and Sessions is where they are opened again: switch both on
    if (id === 'staleTabs' && enabled) {
      const current = await loadSettings()
      await saveSettings({ ...current, sessions: { enabled: true }, staleTabs: { ...current.staleTabs, enabled: true } })
      return
    }
    void update(id, { enabled } as never)
  }
}
