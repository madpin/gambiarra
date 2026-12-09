/** Bridge configuration and activity log. Per device: storage.local, never synced. */
import { type BridgeConfig, type BridgeLink, type LogEntry, appendLog, normalizeBridgeConfig } from '../../lib/bridge'

export const BRIDGE_KEY = 'bridge'
export const BRIDGE_LOG_KEY = 'bridgeLog'

export async function loadBridgeConfig(): Promise<BridgeConfig> {
  return normalizeBridgeConfig((await chrome.storage.local.get(BRIDGE_KEY))[BRIDGE_KEY])
}

export const saveBridgeConfig = (config: BridgeConfig) => chrome.storage.local.set({ [BRIDGE_KEY]: config })

export async function loadBridgeLog(): Promise<LogEntry[]> {
  const log = (await chrome.storage.local.get(BRIDGE_LOG_KEY))[BRIDGE_LOG_KEY]
  return Array.isArray(log) ? (log as LogEntry[]) : []
}

export const clearBridgeLog = () => chrome.storage.local.remove(BRIDGE_LOG_KEY)

// Appends are chained: two commands finishing together must not overwrite each other's entry
let queue: Promise<unknown> = Promise.resolve()
export function recordBridgeCall(entry: LogEntry) {
  queue = queue
    .then(async () => chrome.storage.local.set({ [BRIDGE_LOG_KEY]: appendLog(await loadBridgeLog(), entry) }))
    .catch(error => console.debug('gambiarra: could not log a bridge call', error))
}

export const BRIDGE_LINK_KEY = 'bridgeLink'
export const setBridgeLink = (link: BridgeLink) => chrome.storage.session.set({ [BRIDGE_LINK_KEY]: link })
export async function loadBridgeLink(): Promise<BridgeLink | undefined> {
  return (await chrome.storage.session.get(BRIDGE_LINK_KEY))[BRIDGE_LINK_KEY] as BridgeLink | undefined
}
