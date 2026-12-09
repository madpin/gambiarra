import { useEffect, useState } from 'preact/hooks'
import { SESSIONS_KEY, loadSessions } from '../features/sessions/store'
import type { Session } from '../lib/sessions'

/** Asks the worker to do something (`<feature>:<name>`). The worker only answers for features that are switched on. */
export async function ask<T = unknown>(type: string, payload?: unknown): Promise<T> {
  const reply = (await chrome.runtime.sendMessage({ type, payload }).catch(() => undefined)) as { ok: boolean; result?: T; error?: string } | undefined
  if (!reply) throw new Error('That feature is switched off, or the extension is restarting. Try again.')
  if (!reply.ok) throw new Error((reply.error ?? 'Failed').replace(/^Error: /, ''))
  return reply.result as T
}

/**
 * Asks the worker, or does it here when the worker does not answer for that feature (it is off): for changes that must
 * go through the worker's queue while the feature is on, and that nothing else makes while it is off.
 */
export async function askOrHere<T>(type: string, payload: unknown, here: () => Promise<T>): Promise<T> {
  const reply = (await chrome.runtime.sendMessage({ type, payload }).catch(() => undefined)) as { ok: boolean; result?: T; error?: string } | undefined
  if (!reply) return here()
  if (!reply.ok) throw new Error((reply.error ?? 'Failed').replace(/^Error: /, ''))
  return reply.result as T
}

/** The saved sessions, kept current while the page is open */
export function useSessions() {
  const [sessions, setSessions] = useState<Session[]>()
  useEffect(() => {
    const refresh = () => loadSessions().then(setSessions)
    refresh()
    const on = (changes: Record<string, chrome.storage.StorageChange>, area: string) => area === 'local' && SESSIONS_KEY in changes && refresh()
    chrome.storage.onChanged.addListener(on)
    return () => chrome.storage.onChanged.removeListener(on)
  }, [])
  return sessions
}
