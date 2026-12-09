/**
 * Compass gestures. While on, a content script (gestures.js) is registered for http(s) pages; while off
 * nothing is registered, nothing listens. It needs access to all sites, asked for when the switch is
 * flipped (src/ui/toggles.ts). The script shows the compass and sends the chosen action here, where the
 * tab APIs are.
 */
import type { Feature } from '../../core/runtime'
import { type ActionId, actionIds, actions, nextGroup } from '../../lib/gestures'
import type { ToastTone } from '../../lib/notify'
import { loadSettings } from '../../core/store'
import { notify, notifyActive } from '../shared/notify'
import { closeDuplicatesOfTab } from '../shared/tab-ops'
import { saveWindow } from '../sessions/store'
import { sendTab } from '../bridge/inbox'

const SCRIPT_ID = 'gambiarra-gestures'
const MATCHES = ['http://*/*', 'https://*/*']

/**
 * In every frame (mail bodies, embedded documents are frames), and in frames without an address of their own
 * (`about:blank`, `srcdoc`) that belong to a page it runs on.
 */
const SCRIPT = { id: SCRIPT_ID, matches: MATCHES, js: ['gestures.js'], runAt: 'document_idle' as const, allFrames: true, matchOriginAsFallback: true, persistAcrossSessions: true }

async function register() {
  if (!chrome.scripting?.registerContentScripts) return
  if (!(await chrome.permissions.contains({ origins: ['<all_urls>'] }))) return
  const [existing] = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] })
  if (!existing) await chrome.scripting.registerContentScripts([SCRIPT as chrome.scripting.RegisteredContentScript])
  // Registered by an older version (top frame only): bring it up to date
  else if (!existing.allFrames) await chrome.scripting.updateContentScripts([SCRIPT as chrome.scripting.RegisteredContentScript])
}

/** Into the pages open now: after switching on, and after an update orphaned the copies they had */
async function injectIntoOpenTabs() {
  const tabs = await chrome.tabs.query({ url: MATCHES })
  await Promise.all(tabs.map(t => chrome.scripting.executeScript({ target: { tabId: t.id!, allFrames: true }, files: ['gestures.js'] }).catch(() => {})))
}

async function unregister() {
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] }).catch(() => [])
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] })
}

async function neighbour(tab: chrome.tabs.Tab, step: 1 | -1) {
  const tabs = await chrome.tabs.query({ windowId: tab.windowId })
  const at = tabs.findIndex(t => t.id === tab.id)
  const next = tabs[(at + step + tabs.length) % tabs.length]
  if (next?.id !== undefined) await chrome.tabs.update(next.id, { active: true })
}

/** The groups of a window in the order they appear in the tab strip */
async function groupOrder(windowId: number) {
  const tabs = await chrome.tabs.query({ windowId })
  return [...new Set(tabs.map(t => t.groupId).filter(id => id !== chrome.tabGroups.TAB_GROUP_ID_NONE))]
}

/** Moves the tab to the next group; says where it went */
async function moveToNextGroup(tab: chrome.tabs.Tab): Promise<string> {
  const target = nextGroup(tab.groupId, await groupOrder(tab.windowId), chrome.tabGroups.TAB_GROUP_ID_NONE)
  if (target === undefined) {
    if (tab.groupId === chrome.tabGroups.TAB_GROUP_ID_NONE) return 'No groups in this window'
    await chrome.tabs.ungroup(tab.id!)
    return 'Taken out of its group'
  }
  await chrome.tabs.group({ tabIds: tab.id!, groupId: target })
  const title = (await chrome.tabGroups.get(target).catch(() => undefined))?.title
  return title ? `Moved to “${title}”` : 'Moved to the next group'
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * Runs an action the page cannot run itself, then says what happened: in this tab, or, for actions that leave it
 * (closing it, switching tabs, moving it), in the tab the window shows afterwards. Back, forward and reload leave
 * the page: the page says those itself, before it goes.
 */
async function run(action: string, tab: chrome.tabs.Tab, payload: { text?: unknown }) {
  const id = tab.id!
  const here = (text: string, tone: ToastTone = 'ok') => notify(id, text, tone)
  try {
    switch (action) {
      case 'back': return await chrome.tabs.goBack(id)
      case 'forward': return await chrome.tabs.goForward(id)
      case 'reload': return await chrome.tabs.reload(id)
      case 'newTab': {
        // The new tab page takes no pill: the badge marks it
        const created = await chrome.tabs.create({ windowId: tab.windowId })
        return notify(created.id, 'New tab')
      }
      case 'closeTab': {
        await chrome.tabs.remove(id)
        return notifyActive(tab.windowId, 'Tab closed')
      }
      case 'duplicateTab': {
        await chrome.tabs.duplicate(id)
        return notifyActive(tab.windowId, 'Tab duplicated')
      }
      case 'nextTab':
        await neighbour(tab, 1)
        return notifyActive(tab.windowId, 'Next tab')
      case 'previousTab':
        await neighbour(tab, -1)
        return notifyActive(tab.windowId, 'Previous tab')
      case 'muteTab': {
        const muted = !tab.mutedInfo?.muted
        await chrome.tabs.update(id, { muted })
        return here(muted ? 'Tab muted' : 'Tab unmuted')
      }
      case 'pinTab': {
        const pinned = !tab.pinned
        await chrome.tabs.update(id, { pinned })
        return here(pinned ? 'Tab pinned' : 'Tab unpinned')
      }
      case 'nextGroup': return here(await moveToNextGroup(tab))
      case 'ungroupTab': {
        if (tab.groupId === chrome.tabGroups.TAB_GROUP_ID_NONE) return here('This tab is not in a group', 'info')
        await chrome.tabs.ungroup(id)
        return here('Taken out of its group')
      }
      case 'tabToNewWindow': {
        const win = await chrome.windows.create({ tabId: id })
        return win?.id === undefined ? undefined : notifyActive(win.id, 'Moved to a new window')
      }
      case 'saveSession': {
        const saved = await saveWindow(tab.windowId, { source: 'gesture' })
        return saved ? here(`Window saved as “${saved.name}”`) : here('Nothing here to save', 'error')
      }
      case 'closeDuplicates': {
        const { duplicates } = await loadSettings()
        const { closed } = await closeDuplicatesOfTab(tab, duplicates)
        return here(closed ? `Closed ${plural(closed, 'copy', 'copies')} of this page` : 'No other copies of this page', closed ? 'ok' : 'info')
      }
      case 'sendToInbox': {
        // Hand-offs exist only while the bridge is on (the page already told the user when it is off)
        if (!(await loadSettings()).bridge.enabled) return here('Turn on the browser bridge to send pages to assistants', 'error')
        // The page sends what was selected before the double-click (it is gone by now); title and address come from the tab
        const text = typeof payload.text === 'string' ? payload.text : ''
        await sendTab(tab, { from: 'gesture', text })
        return here(text ? 'Sent to assistants, with the selected text' : 'Page sent to assistants')
      }
    }
  } catch (error) {
    // Back with no history, a tab that is gone, an inbox write that failed
    return here(`${actions[action as ActionId]?.label ?? 'That'} did not work here`, 'error')
  }
}

export const gestures: Feature<'gestures'> = {
  id: 'gestures',
  listen({ on }) {
    // An update or a reload leaves the open pages with an orphaned copy that can no longer reach the extension
    on(chrome.runtime.onInstalled, details => {
      if (details.reason === 'update') return injectIntoOpenTabs()
    })
    on(chrome.runtime.onMessage, (message: any, sender: chrome.runtime.MessageSender) => {
      if (sender.id !== chrome.runtime.id || !sender.tab?.id) return
      // What the page did itself (copied, scrolled), said from a frame or with notifications off: the top frame or the badge
      if (message?.type === 'gestures:notify') {
        const { text, tone } = message.payload ?? {}
        if (typeof text !== 'string' || !text) return
        return notify(sender.tab.id, text.slice(0, 200), tone === 'error' || tone === 'info' ? tone : 'ok')
      }
      if (message?.type !== 'gestures:run') return
      const action = message.payload?.action
      if (typeof action !== 'string' || !(actionIds as readonly string[]).includes(action)) return
      return run(action, sender.tab, message.payload)
    })
  },
  async activate() {
    await register()
  },
  // Pages that were open before the switch was flipped
  turnedOn: injectIntoOpenTabs,
  async deactivate() {
    await unregister()
  },
}
