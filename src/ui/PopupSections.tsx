/** Popup sections that are not about one small feature: your tab groups, quick actions and feature switches. */
import { useEffect, useMemo, useState } from 'preact/hooks'
import type { FeatureSettings } from '../core/settings'
import { compileGroups } from '../lib/match'
import { stripTabCount } from '../lib/tab-count'
import { countMatches } from '../lib/tab-matches'
import type { GroupConfiguration } from '../lib/types'
import { buildTools, switchable } from './commandTools'
import { colorHex } from './colors'
import { features } from './features'
import type { Update } from './hooks'
import { Icon } from './icons'
import { Switch } from './kit'
import { ask } from './messages'

const openSettings = (hash: string) => chrome.tabs.create({ url: chrome.runtime.getURL(`options.html${hash}`) })

/** Your groups, with how many open tabs each catches; clicking one shows its tabs in this window */
export function GroupsSection({ groups, settings, update, windowId }: { groups: GroupConfiguration[]; settings: FeatureSettings; update: Update; windowId?: number }) {
  const [urls, setUrls] = useState<string[]>([])
  const [browserGroups, setBrowserGroups] = useState<chrome.tabGroups.TabGroup[]>([])
  useEffect(() => {
    chrome.tabs.query({}).then(tabs => setUrls(tabs.flatMap(t => (t.url ? [t.url] : []))))
    if (windowId !== undefined) chrome.tabGroups.query({ windowId }).then(setBrowserGroups, () => {})
  }, [windowId])
  const counts = useMemo(() => countMatches(compileGroups(groups), urls).byGroup, [groups, urls])
  const inWindow = (g: GroupConfiguration) => browserGroups.find(b => stripTabCount(b.title ?? '').trim() === g.title.trim())

  async function show(g: GroupConfiguration) {
    const b = inWindow(g)
    if (!b) return
    const [first] = await chrome.tabs.query({ groupId: b.id })
    if (b.collapsed) await chrome.tabGroups.update(b.id, { collapsed: false })
    if (first?.id !== undefined) await chrome.tabs.update(first.id, { active: true })
    window.close()
  }

  return (
    <div class="popup-card" aria-label="Your tab groups">
      <div class="popup-head-row">
        <div class="popup-label">Your tab groups</div>
        <Switch label="Auto-group tabs" checked={settings.autoGroup.enabled} onChange={on => void update('autoGroup', { enabled: on })} />
      </div>
      {!groups.length && <div class="muted small">No groups yet.</div>}
      <div class="popup-groups">
        {groups.map(g => {
          const n = counts.get(g.id) ?? 0
          const here = inWindow(g)
          return (
            <button key={g.id} class="popup-group" disabled={!here} title={here ? 'Show its tabs' : 'Not open in this window'} onClick={() => void show(g)}>
              <span class="dot" style={{ background: colorHex[g.color] }} />
              <span class="grow">{g.title || '(unnamed)'}</span>
              <span class="muted small">{n} {n === 1 ? 'tab' : 'tabs'}</span>
            </button>
          )
        })}
      </div>
      <div class="row wrap" style="margin-top:8px">
        {settings.autoGroup.enabled && <button onClick={() => void ask('autoGroup:regroup')} title="Put every open tab into the group it belongs to"><Icon name="layers" size={16} /> Regroup all tabs</button>}
        <button class="quiet" onClick={() => void openSettings('#groups')}>Manage groups</button>
      </div>
    </div>
  )
}

/** The command center tools the user picked, as buttons, in their order. Ones that cannot run here are left out. */
export function QuickActions({ actions, settings, tab }: { actions: string[]; settings: FeatureSettings; tab?: chrome.tabs.Tab }) {
  const [status, setStatus] = useState<{ text: string; error?: boolean }>()
  const ctx = { tab, windowId: tab?.windowId, settings }
  const tools = useMemo(() => {
    const all = buildTools(ctx)
    return actions.flatMap(id => all.filter(t => t.id === id))
  }, [actions, settings, tab])
  if (!tools.length) return null
  return (
    <div class="popup-card" aria-label="Quick actions">
      <div class="popup-label" style="margin-top:0">Quick actions</div>
      <div class="popup-actions-grid">
        {tools.map(t => (
          <button key={t.id} onClick={async () => {
            try {
              const said = await t.run(ctx)
              if (typeof said === 'string') setStatus({ text: said })
              else window.close()
            } catch (e) {
              setStatus({ text: String((e as Error).message ?? e), error: true })
            }
          }}><Icon name={t.icon} size={15} /> {t.title}</button>
        ))}
      </div>
      {status && <div class={`small ${status.error ? 'err' : 'ok'}`} role="status" style="margin-top:6px">{status.error ? '' : '✓ '}{status.text}</div>}
    </div>
  )
}

/** On/off for the features that need no permission and no wizard (the others are switched in the settings) */
export function SwitchesSection({ settings, update }: { settings: FeatureSettings; update: Update }) {
  return (
    <div class="popup-card" aria-label="Feature switches">
      <div class="popup-label" style="margin-top:0">Features</div>
      <div class="popup-switches">
        {features.filter(f => switchable.includes(f.id)).map(f => (
          <div class="row" key={f.id}>
            <span class="small">{f.title}</span>
            <Switch label={f.title} checked={settings[f.id].enabled} onChange={on => void update(f.id, { enabled: on } as never)} />
          </div>
        ))}
      </div>
      <a href="#" class="small" onClick={e => (e.preventDefault(), void openSettings('#'))}>All features</a>
    </div>
  )
}
