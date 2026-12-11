/**
 * Tab groups → Share: send one of your open tab groups to one person or several (by email, or a message to paste
 * anywhere), and open a group someone sent you. No server: see src/lib/group-share.ts.
 */
import { useEffect, useState } from 'preact/hooks'
import type { FeatureSettings } from '../core/settings'
import { openTabs } from '../features/sessions/store'
import { RECEIVED_KEY, type SharedGroup, composeEmail, decodeShared, describeSites, encodeShared, parseRecipients, readPasted, shareLink, shareMessage, shareableGroup } from '../lib/group-share'
import { colorHex } from './colors'
import { Icon } from './icons'
import { FeatureRow, Notice, Row, Section } from './kit'
import type { Toggle } from './toggles'

type LiveGroup = { id: number; windowId: number; title: string; color: string; tabs: chrome.tabs.Tab[] }

/** The tab groups open now, in every window */
function useLiveGroups() {
  const [groups, setGroups] = useState<LiveGroup[]>()
  useEffect(() => {
    const load = async () => {
      const [all, tabs] = await Promise.all([chrome.tabGroups.query({}), chrome.tabs.query({})])
      setGroups(all.map(g => ({ id: g.id, windowId: g.windowId, title: g.title ?? '', color: g.color, tabs: tabs.filter(t => t.groupId === g.id) })))
    }
    void load()
    addEventListener('focus', load)
    return () => removeEventListener('focus', load)
  }, [])
  return groups
}

/** The group asked for in the address (`#groups/share?group=12`, from the popup or the command center) */
const askedGroup = () => Number(/[?&]group=(\d+)/.exec(location.hash)?.[1] ?? NaN)

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

function GroupName({ title, color }: { title: string; color: string }) {
  return <span class="row" style="display:inline-flex;gap:8px"><span class="dot" style={{ background: colorHex[color] }} />{title || '(unnamed)'}</span>
}

function Send() {
  const live = useLiveGroups()
  const [picked, setPicked] = useState<number>(askedGroup)
  const [to, setTo] = useState('')
  const [note, setNote] = useState('')
  const [status, setStatus] = useState<{ text: string; error?: boolean }>()
  const [link, setLink] = useState<string>()

  useEffect(() => {
    const on = () => Number.isFinite(askedGroup()) && setPicked(askedGroup())
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])

  const chosen = live?.find(g => g.id === picked) ?? live?.[0]
  const group: SharedGroup | undefined = chosen ? shareableGroup({ title: chosen.title, color: chosen.color, tabs: chosen.tabs }) : undefined
  const recipients = parseRecipients(to)
  const skipped = chosen && group ? chosen.tabs.length - group.tabs.length : 0

  // The link changes with the group; it is built as soon as one is chosen
  const key = group ? JSON.stringify(group) : ''
  useEffect(() => {
    setLink(undefined)
    if (group?.tabs.length) encodeShared(group).then(code => setLink(shareLink(code)))
  }, [key])

  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setStatus({ text: done })
    } catch {
      setStatus({ text: 'Could not copy. Click the page and try again.', error: true })
    }
  }

  async function email() {
    if (!group || !link) return
    if (recipients.invalid.length) return setStatus({ text: `Not an email address: ${recipients.invalid.join(', ')}`, error: true })
    const mail = composeEmail(group, link, recipients.emails, { note })
    if (!mail.complete) await navigator.clipboard.writeText(`${mail.message.body}`).catch(() => {})
    const a = document.createElement('a')
    a.href = mail.url
    a.click()
    const who = recipients.emails.length ? ` to ${recipients.emails.length === 1 ? recipients.emails[0] : `${recipients.emails.length} people`}` : ''
    setStatus({ text: mail.complete ? `Opened an email${who} in your mail app.` : `Opened an email${who}. The group is too long for an email link: the message is on your clipboard, paste it into the email.` })
  }

  if (!live) return null
  if (!live.length) return <Row title="No tab groups open" description="Group some tabs in the browser (right-click a tab → Add tab to group), then share the group from here, the toolbar popup or the command center." />
  return (
    <>
      <Row title="Which group" description={group ? `${plural(group.tabs.length, 'tab')}${group.tabs.length ? ` · ${describeSites(group)}` : ''}${skipped ? ` · ${skipped} not shared (browser pages, duplicates)` : ''}` : undefined}>
        <select aria-label="Group to share" value={chosen?.id} onChange={e => (setPicked(Number(e.currentTarget.value)), setStatus(undefined))}>
          {live.map(g => <option key={g.id} value={g.id}>{g.title || '(unnamed)'} · {plural(g.tabs.length, 'tab')}</option>)}
        </select>
      </Row>
      <Row stacked title="To" description="One email address, or several separated by commas. Leave it empty to choose in your mail app.">
        <input type="text" aria-label="Recipients" placeholder="ana@example.com, team@example.com" style="width:100%;box-sizing:border-box" value={to} onInput={e => setTo(e.currentTarget.value)} />
        {recipients.invalid.length > 0 && <div class="small err">Not an email address: {recipients.invalid.join(', ')}</div>}
      </Row>
      <Row stacked title="Note" description="A line or two above the links (optional).">
        <textarea aria-label="Note" rows={2} style="width:100%;box-sizing:border-box" value={note} onInput={e => setNote(e.currentTarget.value)} />
      </Row>
      {group && !group.tabs.length ? (
        <Notice kind="warn">This group has no web pages to share.</Notice>
      ) : (
        <div class="row wrap" style="padding:0 20px 16px">
          <button class="primary" disabled={!link || recipients.invalid.length > 0} onClick={email}><Icon name="link" size={16} /> Email{recipients.emails.length > 1 ? ` ${recipients.emails.length} people` : ''}</button>
          <button disabled={!link} onClick={() => group && link && copy(shareMessage(group, link, { note }).body, 'Message copied: paste it in chat, a document or an email.')}><Icon name="copy" size={16} /> Copy message</button>
          <button disabled={!link} onClick={() => link && copy(link, 'Link copied. It opens the group for people with Gambiarra; others see the download page.')}><Icon name="link" size={16} /> Copy link</button>
        </div>
      )}
      {status && <div class={`small ${status.error ? 'err' : 'muted'}`} style="padding:0 20px 16px" role="status">{status.text}</div>}
    </>
  )
}

/** A group someone sent: what it is, and opening it, only on a click */
function Incoming({ group, onDone }: { group: SharedGroup; onDone: (text: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  async function open(where: 'new' | 'here') {
    setBusy(true)
    try {
      const windowId = where === 'here' ? (await chrome.windows.getCurrent()).id : undefined
      const { opened } = await openTabs(group.tabs.map(t => ({ url: t.url, title: t.title, pinned: false, group: 0 })), [{ title: group.title, color: group.color, collapsed: false }], where, windowId)
      await chrome.storage.session.remove(RECEIVED_KEY)
      onDone(`Opened ${plural(opened, 'tab')} as “${group.title || 'Shared tabs'}”.`)
    } catch (e) {
      setError(String((e as Error).message ?? e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div class="card shared-group" aria-label="Shared group">
      <div class="row wrap">
        <div class="grow">
          <b><GroupName title={group.title || 'Shared tabs'} color={group.color} /></b>
          <div class="muted small">{plural(group.tabs.length, 'tab')} · {describeSites(group)}</div>
        </div>
        <button class="primary" disabled={busy} onClick={() => open('new')}>Open in a new window</button>
        <button disabled={busy} onClick={() => open('here')}>Open in this window</button>
        <button class="quiet" disabled={busy} onClick={() => (void chrome.storage.session.remove(RECEIVED_KEY), onDone(''))}>Dismiss</button>
      </div>
      <div class="muted small">Only open links from people you trust. Nothing opens until you choose.</div>
      {error && <div class="small err" role="status">{error}</div>}
      <ul class="session-tabs">
        {group.tabs.map((t, i) => <li key={i}>{t.title || t.url} <span class="muted">{t.url}</span></li>)}
      </ul>
    </div>
  )
}

function Receive() {
  const [group, setGroup] = useState<SharedGroup>()
  const [text, setText] = useState('')
  const [message, setMessage] = useState<{ text: string; error?: boolean }>()

  // A share link that was just opened (the worker turned its tab into this page)
  useEffect(() => {
    chrome.storage.session.get(RECEIVED_KEY).then(async stored => {
      const code = stored[RECEIVED_KEY]
      if (typeof code !== 'string') return
      const decoded = await decodeShared(code)
      if (decoded?.tabs.length) setGroup(decoded)
      else setMessage({ text: 'The link you opened does not hold a tab group Gambiarra can open. It may have been cut short: ask for it again.', error: true })
    })
  }, [])

  async function read(value: string) {
    setText(value)
    setMessage(undefined)
    if (!value.trim()) return setGroup(undefined)
    const found = await readPasted(value)
    if (found?.tabs.length) setGroup(found)
    else (setGroup(undefined), setMessage({ text: 'No share link or web links found in what you pasted.', error: true }))
  }

  return (
    <>
      {group && <Incoming group={group} onDone={done => (setGroup(undefined), setText(''), setMessage(done ? { text: done } : undefined))} />}
      <Row stacked title="Paste a share link" description="Or a whole message with one, or any list of links: they open as one tab group.">
        <textarea aria-label="Shared link or message" rows={3} style="width:100%;box-sizing:border-box" placeholder="https://github.com/madpin/gambiarra#share=v1.…" value={text} onInput={e => void read(e.currentTarget.value)} />
      </Row>
      {message && <div class={`small ${message.error ? 'err' : 'muted'}`} style="padding:0 20px 16px" role="status">{message.text}</div>}
    </>
  )
}

export function GroupSharePage({ s, toggle }: { s: FeatureSettings; toggle: Toggle }) {
  return (
    <>
      <Section>
        <FeatureRow
          title="Share tab groups"
          description="Send an open tab group to one person or several: a plain list of the links, and a link that opens them all as the same group for people with Gambiarra. With this on, such links you open become a page that shows the group; nothing opens until you choose."
          enabled={s.groupShare.enabled}
          onToggle={toggle('groupShare')}
        />
      </Section>
      {s.groupShare.enabled && (
        <>
          <Section id="share-receive" title="Open a shared group" description="Links others sent you, opened as one tab group.">
            <Receive />
          </Section>
          <Section id="share-send" title="Share a group" description="By email (your mail app opens with the message written), or copy the message or the link and paste it anywhere. The group travels in the link itself: no server, no account.">
            <Send />
          </Section>
        </>
      )}
    </>
  )
}
