/**
 * Background entry. Keep it boring: construct the runtime with every feature.
 * All gating lives in core/runtime.ts.
 */
import { Runtime } from './core/runtime'
import { addressBar } from './features/address-bar'
import { autoClose } from './features/auto-close'
import { autoGroup } from './features/auto-group'
import { backup } from './features/backup'
import { bookmarks } from './features/bookmarks'
import { bridge } from './features/bridge'
import { collapse } from './features/collapse'
import { commandCenter } from './features/command-center'
import { duplicates } from './features/duplicates'
import { gestures } from './features/gestures'
import { groupShare } from './features/group-share'
import { groupsFirst } from './features/groups-first'
import { sessions } from './features/sessions'
import { share } from './features/share'
import { staleTabs } from './features/stale-tabs'
import { tabCount } from './features/tab-count'
import { tabRules } from './features/tab-rules'
import { tabSort } from './features/tab-sort'
import { updateCheck } from './features/updates'

new Runtime([autoGroup, groupsFirst, collapse, tabSort, tabCount, autoClose, tabRules, share, groupShare, gestures, sessions, duplicates, staleTabs, bookmarks, updateCheck, backup, commandCenter, addressBar, bridge] as never[])

// Declared in the manifest, fires only when the user presses the key
chrome.commands.onCommand.addListener(command => {
  if (command === 'open-settings') chrome.runtime.openOptionsPage()
})

declare const __TEST__: boolean

// First install: open the welcome tour once. (Not in the end-to-end test build, which would fill every run with tabs.)
chrome.runtime.onInstalled.addListener(details => {
  if (details.reason === 'install' && !__TEST__) chrome.tabs.create({ url: chrome.runtime.getURL('options.html#welcome') })
})
