/**
 * Browser bridge: lets a local code assistant (Claude Code, Codex, …) work with this browser.
 *
 * The browser starts a small helper (bridge/host.mjs) through native messaging when the bridge is
 * switched on, and stops it when it is switched off. There is nothing to start by hand, no server,
 * no port and no password: only this extension may start the helper (its id is in the host manifest
 * that `make install-host` writes), and the assistants reach it through a socket only your user can open.
 *
 * Unlike the other features, an enabled bridge stays awake: an open native port keeps the service worker
 * alive, which is the point of the feature, so it is off by default and the badge shows when it is
 * connected. When it is off none of this exists: no port, no alarm, no helper process.
 *
 * The user decides, per capability, which browser APIs an assistant may call (lib/bridge.ts).
 */
import type { Feature } from '../../core/runtime'
import { HOST_NAME, explainLinkError } from '../../lib/bridge'
import { cancelAsk } from './ask'
import { type Command, execute } from './commands'
import { detachAll, forgetDetached } from './page-driver'
import { notify } from '../shared/notify'
import { clearInbox, removeFromInbox, sendTab } from './inbox'
import { deletePageApi, savePageApi } from './page-apis'
import { loadBridgeConfig, setBridgeLink } from './store'

declare const __FULL__: boolean

const ALARM = 'gambiarra:bridge:reconnect'

let port: chrome.runtime.Port | undefined
let badge = ''

function setBadge(text: string, color = '#188038') {
  if (badge === text) return
  badge = text
  chrome.action.setBadgeText({ text }).catch(() => {})
  if (text) chrome.action.setBadgeBackgroundColor({ color }).catch(() => {})
}

function down(error?: string) {
  port = undefined
  setBadge('OFF', '#c5221f')
  void setBridgeLink({ state: 'down', error: explainLinkError(error), at: Date.now() })
}

/**
 * Start the helper. Safe to call again: does nothing while connected.
 * The on/off switch syncs between computers but the set-up does not (permissions and the helper are per computer),
 * so a computer where the wizard never ran stays quiet instead of failing every half minute.
 */
async function connect() {
  if (port) return
  if (!(await loadBridgeConfig()).setUp) {
    setBadge('')
    await chrome.storage.session.remove('bridgeLink')
    return
  }
  if (port) return // connected while we were reading the configuration
  let p: chrome.runtime.Port
  try {
    p = chrome.runtime.connectNative(HOST_NAME)
  } catch (error) {
    // The nativeMessaging permission is missing (revoked, or never granted)
    return down(String((error as Error)?.message ?? error))
  }
  port = p
  p.onMessage.addListener((message: Command & { type?: string }) => {
    if (message?.type === 'ready') {
      setBadge('ON')
      void setBridgeLink({ state: 'connected', at: Date.now() })
      return
    }
    if (typeof message?.id !== 'string' || typeof message.path !== 'string') return
    // Not awaited: the next command must not wait for a slow one
    loadBridgeConfig()
      .then(config => execute(message, config))
      .then(reply => p.postMessage(reply))
      .catch(() => {})
  })
  p.onDisconnect.addListener(() => {
    if (port === p) down(chrome.runtime.lastError?.message)
  })
}

function disconnect() {
  const p = port
  port = undefined
  p?.disconnect() // the browser closes the helper's stdin, and the helper exits
}

export const bridge: Feature<'bridge'> = {
  id: 'bridge',
  listen({ on, onMessage, settings }) {
    // A helper that could not start (or stopped) is tried again every half minute
    on(chrome.alarms.onAlarm, alarm => {
      if (alarm.name === ALARM) return connect()
    })
    on(chrome.runtime.onStartup, () => connect())
    if (__FULL__ && chrome.debugger) on(chrome.debugger.onDetach, forgetDetached)
    // Hand-offs to assistants (the inbox), only while the bridge is on. The popup: the tab it is about, a note, the
    // selection it read (activeTab). The shortcut (none set by default, chrome://extensions/shortcuts) sends the page shown.
    onMessage('inboxAdd', async payload => {
      // A message that woke the worker reaches every feature's handler before the settings are known: check again
      if (!settings().enabled) throw new Error('The browser bridge is off: switch it on to send pages to assistants')
      const p = (typeof payload === 'object' && payload !== null ? payload : {}) as { tabId?: unknown; note?: unknown; text?: unknown }
      if (typeof p.tabId !== 'number') throw new Error('Which tab? (tabId)')
      const item = await sendTab(await chrome.tabs.get(p.tabId), { from: 'popup', note: p.note, text: p.text })
      return { id: item.id, kind: item.kind, truncated: item.truncated === true }
    })
    // The Assistants page changes the inbox and the page APIs here, in the worker's one queue for each, so that what it
    // writes cannot cross a write from an assistant or a gesture (lost items, an item handed out twice). While the bridge
    // is off these are not answered and the page writes itself: then nothing else writes there.
    onMessage('inboxRemove', payload => removeFromInbox((payload as { ids?: unknown } | undefined)?.ids))
    onMessage('inboxClear', () => clearInbox())
    onMessage('pageApiSave', payload => {
      const p = (typeof payload === 'object' && payload !== null ? payload : {}) as { raw?: unknown; replacing?: unknown }
      return savePageApi(p.raw, typeof p.replacing === 'string' ? p.replacing : undefined)
    })
    onMessage('pageApiDelete', payload => deletePageApi((payload as { name?: unknown } | undefined)?.name))
    on(chrome.commands.onCommand, async command => {
      if (command !== 'send-to-assistants') return
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
      if (!tab?.id) return
      try {
        await sendTab(tab, { from: 'shortcut' })
      } catch {
        return notify(tab.id, 'Could not send this page to assistants', 'error')
      }
      await notify(tab.id, 'Page sent to assistants')
    })
  },
  async activate() {
    await chrome.alarms.create(ALARM, { periodInMinutes: 0.5 })
    await connect()
  },
  async deactivate() {
    disconnect()
    if (__FULL__) detachAll()
    // A question still open in the browser closes as unanswered
    cancelAsk()
    setBadge('')
    await chrome.alarms.clear(ALARM)
    await chrome.storage.session.remove('bridgeLink')
  },
}
