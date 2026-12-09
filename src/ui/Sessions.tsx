/** The saved sessions: reopen, rename, delete. Used by the settings page and, shortened, by the popup. */
import { useState } from 'preact/hooks'
import { type Session, type SessionSource, describeSession } from '../lib/sessions'
import { ask, useSessions } from './messages'

const sourceLabel: Record<SessionSource, string> = { manual: 'Saved by you', stale: 'Unused tabs put away', gesture: 'Saved with a gesture', assistant: 'Saved for an assistant' }
const when = (t: number) => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })

function SessionCard({ session, windowId }: { session: Session; windowId?: number }) {
  const [open, setOpen] = useState(false)
  const [renaming, setRenaming] = useState<string>()
  const [sure, setSure] = useState(false)
  const [message, setMessage] = useState<{ text: string; error?: boolean }>()
  const run = async (work: () => Promise<unknown>, done?: string) => {
    try {
      await work()
      setMessage(done ? { text: done } : undefined)
    } catch (error) {
      setMessage({ text: String((error as Error).message ?? error), error: true })
    }
  }
  const restore = (where: 'new' | 'here') => run(() => ask('sessions:restore', { id: session.id, where, windowId }), 'Opened.')
  return (
    <div class="card session">
      <div class="row wrap">
        <div class="grow">
          {renaming === undefined ? <b>{session.name}</b> : (
            <input type="text" aria-label="New name" autofocus value={renaming} onInput={e => setRenaming(e.currentTarget.value)}
              onKeyDown={e => { if (e.key === 'Enter') run(() => ask('sessions:rename', { id: session.id, name: renaming })).then(() => setRenaming(undefined)); if (e.key === 'Escape') setRenaming(undefined) }} />
          )}
          <div class="muted small">{describeSession(session)} · {when(session.savedAt)} · {sourceLabel[session.source]}</div>
        </div>
        <button class="primary" onClick={() => restore('new')}>Open in a new window</button>
        {windowId !== undefined && <button onClick={() => restore('here')}>Open here</button>}
        <button onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide tabs' : 'Show tabs'}</button>
        <button onClick={() => setRenaming(renaming === undefined ? session.name : undefined)}>Rename</button>
        {sure ? <button class="danger" onClick={() => run(() => ask('sessions:remove', { id: session.id }))}>Really delete</button> : <button class="danger" onClick={() => setSure(true)}>Delete</button>}
      </div>
      {message && <div class={`small ${message.error ? 'err' : 'muted'}`} role="status">{message.text}</div>}
      {open && (
        <ul class="session-tabs">
          {session.tabs.map((t, i) => (
            <li key={i}>
              {t.pinned && <span class="badge">pinned</span>} {t.group !== undefined && <span class="badge">{session.groups[t.group]?.title || 'group'}</span>} {t.title || t.url} <span class="muted">{t.url}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function SessionList({ windowId, limit }: { windowId?: number; limit?: number }) {
  const sessions = useSessions()
  if (!sessions) return null
  if (!sessions.length) return <div class="card empty"><b>No sessions yet.</b><div class="muted">Save a window from the popup, or with a gesture. Tabs put away because they were unused land here too.</div></div>
  return <>{sessions.slice(0, limit).map(s => <SessionCard key={s.id} session={s} windowId={windowId} />)}</>
}
