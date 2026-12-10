/** The popup's sections for the small features (see lib/popup-layout). Each shows only while its feature is switched on. */
import { useEffect, useState } from 'preact/hooks'
import type { FeatureSettings } from '../core/settings'
import { type LinkFormat, formatLink, linkFormatLabels, linkFormats } from '../lib/links'
import { SessionList } from './Sessions'
import { DuplicatesNow, SaveWindowNow, StaleNow, useOpenTabs } from './Tidy'
import { readSelection } from '../features/bridge/selection'
import { TEXT_LIMIT } from '../lib/inbox'
import { Check } from './kit'
import { ask, useSessions } from './messages'
import { notify } from '../features/shared/notify'

/**
 * Hands this page to assistants (the inbox), with a note, and the text selected on it. Opening the popup gave it
 * access to this tab (activeTab), which is how the selection is read; without that it sends the page alone.
 */
export function SendToAssistants({ tab }: { tab: chrome.tabs.Tab }) {
  const [note, setNote] = useState('')
  const [selection, setSelection] = useState('')
  const [include, setInclude] = useState(true)
  const [sent, setSent] = useState('')
  const [error, setError] = useState('')
  useEffect(() => void readSelection(tab.id!).then(setSelection, () => setSelection('')), [tab.id])
  const send = async () => {
    setError('')
    try {
      const r = await ask<{ kind: string; truncated: boolean }>('bridge:inboxAdd', { tabId: tab.id, note, text: include ? selection : '' })
      setSent(r.kind === 'selection' ? `Sent, with the selected text${r.truncated ? ` (its first ${TEXT_LIMIT} characters)` : ''}` : 'Sent')
      setNote('')
      // The page says it too, for when the popup is gone
      void notify(tab.id, r.kind === 'selection' ? 'Sent to assistants, with the selected text' : 'Page sent to assistants')
    } catch (e) {
      setError(String((e as Error).message ?? e))
    }
  }
  return (
    <div class="popup-card popup-send" aria-label="Send to assistants">
      <div class="popup-label" style="margin-top:0">Send to assistants</div>
      <textarea aria-label="Note for assistants" placeholder="A note (optional): what should they do with it?" value={note} onInput={e => setNote(e.currentTarget.value)} />
      {selection && <Check label={`With the selected text (${selection.length} characters)`} checked={include} onChange={setInclude} />}
      <div class="row wrap">
        <button class="primary" onClick={send}>{selection && include ? 'Send page and selection' : 'Send page'}</button>
        <a href="#" class="small" onClick={e => (e.preventDefault(), chrome.tabs.create({ url: chrome.runtime.getURL('options.html#assistants/inbox') }))}>Inbox</a>
      </div>
      {sent && <div class="ok small" role="status">✓ {sent}. Assistants read it with <code>gambiarra inbox</code>.</div>}
      {error && <div class="err small" role="status">{error}</div>}
    </div>
  )
}

export function CopyLink({ tab, share }: { tab: chrome.tabs.Tab; share: FeatureSettings['share'] }) {
  const [copied, setCopied] = useState<LinkFormat>()
  const [failed, setFailed] = useState(false)
  const copy = async (format: LinkFormat) => {
    try {
      await navigator.clipboard.writeText(formatLink({ title: tab.title, url: tab.url! }, { stripTracking: share.stripTracking, format }))
      setCopied(format)
      setFailed(false)
      void notify(tab.id, `${linkFormatLabels[format]} copied`)
    } catch {
      setFailed(true)
    }
  }
  return (
    <div class="popup-card" aria-label="Copy a link to this page">
      <div class="popup-label" style="margin-top:0">Copy a link{share.stripTracking ? ' (tracking removed)' : ''}</div>
      <div class="row wrap">
        {linkFormats.map(f => <button key={f} class={copied === f ? 'primary' : ''} onClick={() => copy(f)}>{copied === f ? '✓ ' : ''}{linkFormatLabels[f]}</button>)}
      </div>
      {failed && <div class="err small" role="status">The browser would not copy it.</div>}
    </div>
  )
}

function RecentSessions({ windowId }: { windowId?: number }) {
  const sessions = useSessions()
  if (!sessions?.length) return null
  return (
    <details class="popup-sessions">
      <summary>Saved sessions ({sessions.length})</summary>
      <SessionList windowId={windowId} limit={3} />
    </details>
  )
}

const isWeb = (tab?: chrome.tabs.Tab) => !!tab?.url && /^https?:/.test(tab.url)

export function LinkSection({ settings, tab }: { settings: FeatureSettings; tab?: chrome.tabs.Tab }) {
  return settings.share.enabled && isWeb(tab) ? <CopyLink tab={tab!} share={settings.share} /> : null
}

export function SendSection({ settings, tab }: { settings: FeatureSettings; tab?: chrome.tabs.Tab }) {
  return settings.bridge.enabled && isWeb(tab) ? <SendToAssistants tab={tab!} /> : null
}

export function TidySection({ settings, tab }: { settings: FeatureSettings; tab?: chrome.tabs.Tab }) {
  const { tabs, refresh } = useOpenTabs()
  if (!settings.duplicates.enabled && !settings.staleTabs.enabled) return null
  return (
    <>
      {settings.duplicates.enabled && <div class="popup-card"><DuplicatesNow settings={settings.duplicates} windowId={tab?.windowId} tabs={tabs} refresh={refresh} /></div>}
      {settings.staleTabs.enabled && <div class="popup-card"><StaleNow settings={settings.staleTabs} tabs={tabs} refresh={refresh} /></div>}
    </>
  )
}

export function SessionsSection({ settings, tab }: { settings: FeatureSettings; tab?: chrome.tabs.Tab }) {
  if (!settings.sessions.enabled) return null
  return (
    <div class="popup-card">
      <div class="popup-label" style="margin-top:0">Sessions</div>
      <SaveWindowNow windowId={tab?.windowId} />
      <RecentSessions windowId={tab?.windowId} />
    </div>
  )
}
