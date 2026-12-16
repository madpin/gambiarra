import { readFileSync } from 'node:fs'
import { PUBLIC_KEY } from './extension-key.mjs'

// One place for the version: package.json (every commit that changes the extension bumps it, see scripts/version-rule.mjs)
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

/**
 * Everything the browser bridge may ask for, when the user ticks a capability in
 * the wizard. Mirrors `capabilities` in src/lib/bridge.ts (a unit test keeps the
 * two in line). Chromium only: Firefox has no chrome.debugger and friends.
 */
const bridgePermissions = [
  'bookmarks', 'readingList', 'history', 'topSites', 'sessions', 'cookies', 'downloads',
  'system.cpu', 'system.display', 'system.memory', 'system.storage', 'power', 'idle', 'management',
  'browsingData', 'privacy', 'contentSettings', 'search', 'notifications', 'favicon',
]

/**
 * Chromium refuses these as optional permissions, so they can only be declared
 * at install time. The standard build leaves them out (clean install prompt, no
 * page access capability); `GAMBIARRA_FULL=1` / `make build-full` adds them.
 */
const fullPermissions = ['debugger', 'proxy']

/** The manifest, per target browser. `full` adds the permissions that can't be optional. */
export function manifest(target, { full = false, test = false, keyword = 'g' } = {}) {
  const base = {
    manifest_version: 3,
    name: full ? 'Gambiarra (full)' : 'Gambiarra',
    version,
    description: 'Organize tabs, save sessions, find pages, and connect your browser to code assistants. Switch on only the tools you use.',
    icons: { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png', 128: 'icons/128.png' },
    action: { default_popup: 'popup.html', default_title: 'Gambiarra' },
    options_ui: { page: 'options.html', open_in_tab: true },
    // No host permissions: nothing here reads or changes page content, except the
    // share shortcut, which uses activeTab (granted by pressing the shortcut).
    permissions: ['tabs', 'tabGroups', 'storage', 'alarms', 'webNavigation', 'activeTab', 'scripting', ...(full ? fullPermissions : [])],
    // Requested when the feature that needs it is switched on, so that installing
    // doesn't warn about it: clipboardWrite (share shortcut), bookmarks (the bookmarks
    // organizer, and the bridge's bookmarks capability), and the browser bridge's capabilities.
    // nativeMessaging: starts the bridge's helper, asked for when the bridge is set up. notifications (in bridgePermissions):
    // also "tell me about new versions", which needs no host permission (GitHub's API answers any origin).
    // bookmarks, history and search (in bridgePermissions): also the command center, which searches them and the web.
    // downloads (in bridgePermissions): also the automatic backup's file; nativeMessaging: also its helper (bridge/backup-host.mjs)
    optional_permissions: ['clipboardWrite', 'nativeMessaging', ...bridgePermissions],
    // Only the cookies capability needs it, and only when it is switched on
    optional_host_permissions: ['<all_urls>'],
    // The command center is drawn over the page in a frame of this page. use_dynamic_url: only reachable at an address that
    // changes every browser session (what runtime.getURL gives), so sites cannot probe for the extension with a fixed one.
    // It also shows nothing in a frame without the one-time key the worker puts in its address (src/ui/command.tsx)
    web_accessible_resources: [{ resources: ['command.html'], matches: ['<all_urls>'], use_dynamic_url: true }],
    // Address bar search: the keyword, then a space. Chrome reads it from here only, so the installed copy is built with
    // the one chosen by `make keyword` (scripts/keyword.mjs); the release zip has `g`. Nothing runs while the feature is off.
    omnibox: { keyword },
    commands: {
      'open-settings': {
        description: 'Open the Gambiarra settings',
        suggested_key: { default: 'Alt+Shift+G', mac: 'Alt+Shift+G' },
      },
      'share-page': {
        description: 'Copy a clean link to the current page',
        suggested_key: { default: 'Alt+Shift+S', mac: 'Alt+Shift+S' },
      },
      // Opens the command center (only while it is switched on)
      'open-command-center': {
        description: 'Open the command center: search tools, tabs, bookmarks and history',
        suggested_key: { default: 'Alt+Shift+K', mac: 'Alt+Shift+K' },
      },
      // No key by default (Chrome allows only four suggested ones): the user picks one at chrome://extensions/shortcuts
      'send-to-assistants': {
        description: 'Send this page, and the text selected on it, to assistants (needs the browser bridge on)',
      },
    },
  }

  // End-to-end tests only: Playwright can't click a permission prompt, so the test build is
  // given the one host the tests use, and the optional permissions they need. Never part of what is installed or zipped.
  if (test) {
    base.host_permissions = ['http://127.0.0.1/*']
    base.permissions = [...base.permissions, 'nativeMessaging', 'bookmarks', 'notifications', 'history', 'search', 'downloads']
  }

  if (target === 'gecko') {
    return {
      ...base,
      optional_permissions: ['clipboardWrite', 'bookmarks', 'notifications', 'history', 'search'],
      optional_host_permissions: undefined,
      background: { scripts: ['background.js'] },
      browser_specific_settings: {
        gecko: {
          id: 'gambiarra@madpin.dev',
          // First release with the tabGroups API
          strict_min_version: '139.0',
          data_collection_permissions: { required: ['none'] },
        },
      },
    }
  }
  // A fixed key gives the extension the same id wherever it is loaded from, which the helper's manifest relies on
  return { ...base, key: PUBLIC_KEY, background: { service_worker: 'background.js' } }
}
