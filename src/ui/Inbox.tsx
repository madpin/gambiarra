/** The inbox of hand-offs to assistants: what the user sent, until an assistant takes it or the user removes it */
import { useEffect, useState } from 'preact/hooks'
import { BRIDGE_KEY, loadBridgeConfig } from '../features/bridge/store'
import { INBOX_KEY, clearInbox, loadInbox, removeFromInbox } from '../features/bridge/inbox'
import type { BridgeConfig } from '../lib/bridge'
import { INBOX_LIMIT, type InboxItem } from '../lib/inbox'
import { Notice, Section } from './kit'
import { askOrHere } from './messages'

function useLocalValue<T>(load: () => Promise<T>, key: string) {
  const [value, setValue] = useState<T>()
  useEffect(() => {
    const refresh = () => load().then(setValue)
    refresh()
    const on = (changes: Record<string, chrome.storage.StorageChange>, area: string) => area === 'local' && key in changes && refresh()
    chrome.storage.onChanged.addListener(on)
    return () => chrome.storage.onChanged.removeListener(on)
  }, [])
  return value
}

/** The items in the inbox, kept current while the page is open */
export const useInbox = () => useLocalValue<InboxItem[]>(loadInbox, INBOX_KEY)

const fromLabel = { popup: 'the popup', gesture: 'a gesture', shortcut: 'the shortcut' } as const

function Item({ item }: { item: InboxItem }) {
  return (
    <div class="setting inbox-item" aria-label={item.title}>
      <div class="setting-text">
        <div class="setting-title"><a href={item.url} target="_blank" rel="noreferrer">{item.title}</a></div>
        <div class="muted small">
          {new Date(item.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })} · {item.kind === 'selection' ? 'with selected text' : 'page'} · from {fromLabel[item.from]} · {item.url.replace(/^https?:\/\//, '').slice(0, 80)}
        </div>
        {item.note && <div class="inbox-note">{item.note}</div>}
        {item.text && (
          <details>
            <summary class="muted small">Selected text ({item.text.length}{item.truncated ? '+, cut' : ''} characters)</summary>
            <blockquote class="inbox-text">{item.text}</blockquote>
          </details>
        )}
      </div>
      <div class="setting-control">
        <button aria-label={`Remove ${item.title}`} onClick={() => void askOrHere('bridge:inboxRemove', { ids: [item.id] }, () => removeFromInbox([item.id]))}>Remove</button>
      </div>
    </div>
  )
}

export function InboxPanel({ bridgeOn }: { bridgeOn: boolean }) {
  const items = useInbox()
  const config = useLocalValue<BridgeConfig>(loadBridgeConfig, BRIDGE_KEY)
  if (!items || !config) return null
  const readable = config.capabilities.includes('inbox')
  return (
    <>
      <Section
        title="Send to assistants"
        description={<>Hand a page to your assistants: it waits here until one reads it with <code>gambiarra inbox</code>. With text selected on the page, that text goes too.</>}
      >
        <ul class="muted inbox-how">
          <li><b>The popup:</b> “Send to assistants”, with a note if you like.</li>
          <li><b>A compass gesture:</b> set “Send to assistants” on a direction in Helpers, Compass gestures.</li>
          <li><b>A shortcut:</b> pick a key for “Send this page … to assistants” at <code>chrome://extensions/shortcuts</code>.</li>
        </ul>
        {!bridgeOn && <Notice kind="warn">The browser bridge is off: nothing can be sent until you switch it on.</Notice>}
        {!readable && <Notice>Assistants cannot read the inbox until you tick “Things you send to assistants” in Connection.</Notice>}
      </Section>
      <Section
        title={`Inbox (${items.length})`}
        description={`Oldest first. An assistant that reads with --take removes what it read; the last ${INBOX_LIMIT} are kept.`}
        actions={<button onClick={() => void askOrHere('bridge:inboxClear', undefined, clearInbox)} disabled={!items.length}>Clear</button>}
      >
        {items.length ? items.map(i => <Item key={i.id} item={i} />) : <div class="card empty"><b>Nothing waiting.</b><div class="muted">What you send to assistants shows here until they take it.</div></div>}
      </Section>
    </>
  )
}
