/**
 * The "do it now" pieces of duplicates, unused tabs and sessions, shared by the popup and the settings page.
 * They look at the tabs when they appear (nothing is watched) and ask the worker to act when you press a button.
 */
import { useEffect, useState } from 'preact/hooks'
import type { FeatureSettings } from '../core/settings'
import { countExtras, findDuplicates } from '../lib/duplicates'
import { findStale } from '../lib/stale'
import { ask } from './messages'

/** The open tabs, read once and again after something was done */
export function useOpenTabs() {
  const [tabs, setTabs] = useState<chrome.tabs.Tab[]>([])
  const refresh = () => chrome.tabs.query({}).then(setTabs, () => setTabs([]))
  useEffect(() => void refresh(), [])
  return { tabs, refresh }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function useAction() {
  const [state, setState] = useState<{ text: string; error?: boolean }>()
  const run = async (work: () => Promise<string>) => {
    setState({ text: 'Working…' })
    try {
      setState({ text: await work() })
    } catch (error) {
      setState({ text: String((error as Error).message ?? error), error: true })
    }
  }
  return { state, run }
}

const Result = ({ state }: { state?: { text: string; error?: boolean } }) => (state ? <span class={`small ${state.error ? 'err' : 'muted'}`} role="status">{state.text}</span> : null)

/** "3 duplicate tabs": press to close the extras (the tab you are on, a pinned one, or the one used last stays) */
export function DuplicatesNow({ settings, windowId, tabs, refresh }: { settings: FeatureSettings['duplicates']; windowId?: number; tabs: chrome.tabs.Tab[]; refresh: () => void }) {
  const { state, run } = useAction()
  const scoped = settings.allWindows || windowId === undefined ? tabs : tabs.filter(t => t.windowId === windowId)
  const found = countExtras(findDuplicates(scoped.filter(t => t.id !== undefined).map(t => ({ id: t.id!, windowId: t.windowId, url: t.url, pinned: t.pinned, audible: t.audible, active: t.active, lastAccessed: t.lastAccessed })), settings))
  return (
    <div class="row wrap">
      <span class="grow">{found ? <b>{plural(found, 'duplicate tab', 'duplicate tabs')}</b> : 'No duplicate tabs.'} <span class="muted small">{settings.allWindows ? 'in all windows' : 'in this window'}</span></span>
      <Result state={state} />
      <button disabled={!found} onClick={() => run(async () => {
        const { closed } = await ask<{ closed: number }>('duplicates:close', { windowId })
        refresh()
        return `Closed ${plural(closed, 'tab', 'tabs')}.`
      })}>Close the extras</button>
    </div>
  )
}

/** "5 tabs unused for 14 days": press to save them to a session and close them */
export function StaleNow({ settings, tabs, refresh }: { settings: FeatureSettings['staleTabs']; tabs: chrome.tabs.Tab[]; refresh: () => void }) {
  const { state, run } = useAction()
  const found = findStale(tabs, Date.now(), settings).length
  return (
    <div class="row wrap">
      <span class="grow">{found ? <b>{plural(found, 'tab', 'tabs')} unused for {plural(settings.days, 'day', 'days')}</b> : `No tabs unused for ${plural(settings.days, 'day', 'days')}.`}</span>
      <Result state={state} />
      <button disabled={!found} onClick={() => run(async () => {
        const { closed, session } = await ask<{ closed: number; session?: string }>('staleTabs:sweep')
        refresh()
        return closed ? `Put ${plural(closed, 'tab', 'tabs')} away in “${session}”.` : 'Nothing could be put away.'
      })}>Save and close</button>
    </div>
  )
}

/** Name it (or not) and save the window */
export function SaveWindowNow({ windowId }: { windowId?: number }) {
  const { state, run } = useAction()
  const [name, setName] = useState('')
  const save = () => run(async () => {
    const saved = await ask<{ name: string; tabs: number }>('sessions:save', { windowId, name })
    setName('')
    return `Saved ${plural(saved.tabs, 'tab', 'tabs')} as “${saved.name}”.`
  })
  return (
    <div class="row wrap">
      <input class="grow" type="text" aria-label="Session name" placeholder="Name (optional)" value={name} onInput={e => setName(e.currentTarget.value)} onKeyDown={e => e.key === 'Enter' && save()} />
      <button disabled={windowId === undefined} onClick={save}>Save this window</button>
      <Result state={state} />
    </div>
  )
}
