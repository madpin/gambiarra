import { Fragment, render } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import './styles.css'
import { colors } from '../lib/colors'
import { defaultGroupOptions } from '../lib/groups'
import { findMatch, compileGroups } from '../lib/match'
import { suggestGroupTitle, suggestPatterns } from '../lib/suggest'
import type { GroupConfiguration, GroupColor } from '../lib/types'
import { colorHex, colorOn } from './colors'
import { BRIDGE_LOG_KEY, loadBridgeLink, loadBridgeLog } from '../features/bridge/store'
import { type BridgeLink, type LogEntry, explainLinkError } from '../lib/bridge'
import { type Update, useGroups, useSettings } from './hooks'
import { useAppearance } from './appearance'
import { Icon } from './icons'
import { Keys, Shortcut } from './Keys'
import { Switch } from './kit'
import { LinkSection, SendSection, SessionsSection, TidySection } from './PopupTools'
import { GroupsSection, QuickActions, SwitchesSection } from './PopupSections'
import { CommandSearch } from './CommandSearch'
import { usePopupLayout } from './popupLayout'
import type { PopupSectionId } from '../lib/popup-layout'
import type { FeatureSettings } from '../core/settings'
import type { SetGroups } from './Groups'
import { ask } from './messages'
import { useUpdateState } from './updates'

const NEW = '__new__'

/** The last few things assistants did, so the user notices an agent at work */
function Recent() {
  const [log, setLog] = useState<LogEntry[]>([])
  useEffect(() => {
    const refresh = () => loadBridgeLog().then(l => setLog(l.slice(-3).reverse()))
    refresh()
    const on = (changes: Record<string, chrome.storage.StorageChange>, area: string) => area === 'local' && BRIDGE_LOG_KEY in changes && refresh()
    chrome.storage.onChanged.addListener(on)
    return () => chrome.storage.onChanged.removeListener(on)
  }, [])
  if (!log.length) return null
  const open = () => chrome.tabs.create({ url: chrome.runtime.getURL('options.html#activity') })
  return (
    <div class="recent" aria-label="Recent assistant actions">
      <div class="row">
        <b class="grow">Recent assistant actions</b>
        <a href="#" onClick={e => (e.preventDefault(), open())}>See all</a>
      </div>
      {log.map(e => (
        <div class={e.outcome === 'ok' ? '' : 'err'}>
          <span class="muted">{new Date(e.time).toLocaleTimeString([], { timeStyle: 'short' })}</span> {e.client}: <code>{e.path}</code>
          {e.target && <span class="muted"> on {e.target.replace(/^https?:\/\//, '')}</span>}
          {e.outcome !== 'ok' && ` (${e.outcome})`}
        </div>
      ))}
    </div>
  )
}

/** The tab the popup is about: the active one, or `?tab=<id>` (used by tests, where the popup is opened as a tab itself) */
function useTab() {
  const [tab, setTab] = useState<chrome.tabs.Tab>()
  useEffect(() => {
    const forced = Number(new URLSearchParams(location.search).get('tab'))
    const find = forced ? chrome.tabs.get(forced).then(t => t as chrome.tabs.Tab) : chrome.tabs.query({ active: true, currentWindow: true }).then(([t]) => t)
    find.then(setTab, () => setTab(undefined))
  }, [])
  return tab
}

/** Where the bridge stands, when it is switched on */
function BridgePill() {
  const [link, setLink] = useState<BridgeLink>()
  useEffect(() => {
    const refresh = () => loadBridgeLink().then(setLink)
    refresh()
    const on = (changes: Record<string, chrome.storage.StorageChange>, area: string) => area === 'session' && 'bridgeLink' in changes && refresh()
    chrome.storage.onChanged.addListener(on)
    return () => chrome.storage.onChanged.removeListener(on)
  }, [])
  const ok = link?.state === 'connected'
  return (
    <button class={`pill-status ${ok ? 'ok' : ''}`} title={link?.state === 'down' ? explainLinkError(link.error) : 'Code assistants can reach this browser'} onClick={() => chrome.tabs.create({ url: chrome.runtime.getURL('options.html#assistants') })}>
      <Icon name="bot" size={15} /> Assistants: {ok ? 'connected' : link ? 'not connected' : 'connecting…'}
    </button>
  )
}

function SiteHeader({ tab, group }: { tab: chrome.tabs.Tab; group?: GroupConfiguration }) {
  const host = (() => {
    try {
      return new URL(tab.url ?? '').host
    } catch {
      return tab.url ?? ''
    }
  })()
  const [broken, setBroken] = useState(false)
  return (
    <div class="site">
      {tab.favIconUrl && !broken ? <img class="favicon" src={tab.favIconUrl} alt="" onError={() => setBroken(true)} /> : <span class="favicon letter" aria-hidden="true">{(host.replace(/^www\./, '')[0] ?? '?').toUpperCase()}</span>}
      <div class="grow">
        <div class="site-title" title={tab.title}>{tab.title || host}</div>
        <div class="muted site-host">{host}</div>
      </div>
      {group ? <span class="site-group" style={{ '--g': colorHex[group.color], '--g-on': colorOn[group.color] }}><span class="dot" style={{ background: colorHex[group.color] }} />{group.title || '(unnamed)'}</span> : <span class="muted small">No group</span>}
    </div>
  )
}

/** The page you are on, its group, and adding it to one (and switching auto-group on, while it is off) */
function PageSection({ tab, tabLoaded, groups, set, settings, update, regroup }: { tab?: chrome.tabs.Tab; tabLoaded: boolean; groups: GroupConfiguration[]; set: SetGroups; settings: FeatureSettings; update: Update; regroup: boolean }) {
  const [scope, setScope] = useState(0)
  const [target, setTarget] = useState<string>()
  const [title, setTitle] = useState('')
  const [color, setColor] = useState<GroupColor>('blue')
  const [done, setDone] = useState<{ text: string; undo: GroupConfiguration[] }>()
  const [showAll, setShowAll] = useState(false)

  const url = tab?.url
  const own = !!url && url.startsWith(chrome.runtime.getURL(''))
  const options = url && !own ? suggestPatterns(url) : []
  const current = url ? findMatch(compileGroups(groups), url) : undefined
  const chosen = target ?? current?.group.id ?? groups[0]?.id ?? NEW
  const creating = chosen === NEW

  function add() {
    const patterns = options[scope]?.patterns
    if (!patterns) return
    let next: GroupConfiguration[]
    let name: string
    if (creating) {
      name = title.trim() || suggestGroupTitle(url!) || 'New group'
      next = [...groups, { id: crypto.randomUUID(), title: name, color, options: defaultGroupOptions(), matchers: patterns }]
    } else {
      const g = groups.find(x => x.id === chosen)!
      name = g.title
      next = groups.map(x => (x.id === chosen ? { ...x, matchers: [...new Set([...x.matchers, ...patterns])] } : x))
    }
    set(next, { immediate: true })
    setDone({ text: `Added ${patterns.join(', ')} to ${name}`, undo: groups })
  }

  const open = (hash: string) => chrome.tabs.create({ url: chrome.runtime.getURL(`options.html${hash}`) })
  return (
    <>
      {tabLoaded && tab?.url && !own && <SiteHeader tab={tab} group={current?.group} />}

      {!settings.autoGroup.enabled ? (
        <div class="popup-card">
          <div class="row">
            <div class="grow"><b>Auto-group tabs</b><div class="muted small">Sorts tabs into your groups as they open. Off until you switch it on.</div></div>
            <Switch label="Auto-group tabs" checked={false} onChange={on => void update('autoGroup', { enabled: on })} />
          </div>
        </div>
      ) : own ? (
        <p class="muted">This is Gambiarra's own page: there is nothing to group.</p>
      ) : !options.length ? (
        <p class="muted">This page can't be added to a group.</p>
      ) : done ? (
        <div class="popup-card done" role="status">
          <div class="row"><Icon name="check" size={18} /><span class="grow">{done.text}</span></div>
          <div class="row wrap">
            <button onClick={() => (set(done.undo, { immediate: true }), setDone(undefined))}><Icon name="undo" size={16} /> Undo</button>
            <button onClick={() => open('#groups')}>See your groups</button>
          </div>
        </div>
      ) : (
        <>
          <div class="popup-label">Which pages?</div>
          <div class="scopes" role="radiogroup" aria-label="Which pages">
            {options.map((o, i) => (showAll || i < 3 || i === scope ? (
              <label class={`scope ${i === scope ? 'on' : ''}`} key={o.id}>
                <input type="radio" name="scope" checked={i === scope} onChange={() => setScope(i)} />
                <span><code>{o.patterns[0]}</code><span class="muted">{o.label}</span></span>
              </label>
            ) : null))}
            {!showAll && options.length > 3 && <button class="quiet more-options" onClick={() => setShowAll(true)}><Icon name="chevron-down" size={16} /> {options.length - 3} more options</button>}
          </div>
          <div class="popup-label">Into which group?</div>
          <div class="chips">
            {groups.map(g => (
              <button key={g.id} class={`chip-button group-pick ${chosen === g.id ? 'on' : ''}`} style={{ '--g': colorHex[g.color] }} aria-pressed={chosen === g.id} onClick={() => setTarget(g.id)}>
                <span class="dot" style={{ background: colorHex[g.color] }} />{g.title || '(unnamed)'}
              </button>
            ))}
            <button class={`chip-button group-pick dashed ${creating ? 'on' : ''}`} aria-pressed={creating} onClick={() => setTarget(NEW)}><Icon name="plus" size={14} /> New group</button>
          </div>
          {creating && (
            <div class="new-group">
              <input type="text" autofocus aria-label="Group name" placeholder={suggestGroupTitle(url ?? '') || 'Group name'} value={title} onInput={e => setTitle(e.currentTarget.value)} onKeyDown={e => e.key === 'Enter' && add()} />
              <div class="swatches" role="group" aria-label="Color">
                {colors.map(c => <button key={c} class={`swatch ${c === color ? 'on' : ''}`} style={{ background: colorHex[c] }} aria-label={c} aria-pressed={c === color} onClick={() => setColor(c)} />)}
              </div>
            </div>
          )}
          <button class="primary wide" style={creating ? { background: colorHex[color], borderColor: colorHex[color], color: colorOn[color] } : undefined} onClick={add}>
            {creating ? `Create “${title.trim() || suggestGroupTitle(url ?? '') || 'New group'}” and add` : 'Add to group'} <Keys combo="Enter" />
          </button>
        </>
      )}

      {settings.groupShare.enabled && tab?.groupId !== undefined && tab.groupId !== -1 && (
        <div class="row popup-actions">
          <button onClick={() => open(`#groups/share?group=${tab.groupId}`)} title="Send this tab group to one person or several"><Icon name="link" size={16} /> Share this group</button>
        </div>
      )}

      {settings.autoGroup.enabled && regroup && (
        <div class="row popup-actions">
          <button onClick={() => chrome.runtime.sendMessage({ type: 'autoGroup:regroup' })} title="Put every open tab into the group it belongs to"><Icon name="layers" size={16} /> Regroup all tabs</button>
        </div>
      )}

    </>
  )
}

function Popup() {
  useAppearance()
  const { groups, ready, set } = useGroups()
  const { settings, ready: settingsReady, update } = useSettings()
  const { layout, ready: layoutReady } = usePopupLayout()
  const { update: available } = useUpdateState()
  const tab = useTab()
  const [tabLoaded, setTabLoaded] = useState(false)
  useEffect(() => void (tab !== undefined && setTabLoaded(true)), [tab])

  if (!ready || !settingsReady || !layoutReady) return null
  const open = (hash: string) => chrome.tabs.create({ url: chrome.runtime.getURL(`options.html${hash}`) })
  const shown = layout.sections.filter(s => s.on).map(s => s.id)
  const has = (id: PopupSectionId) => shown.includes(id)

  const section = (id: PopupSectionId) => {
    switch (id) {
      case 'search':
        // Waits for the tab, which it acts on; takes the focus only when it is the first thing in the popup
        return tabLoaded && <CommandSearch mode="popup" close={() => window.close()} givenTab={tab?.id} autoFocus={shown[0] === 'search'} />
      case 'page': return <PageSection tab={tab} tabLoaded={tabLoaded} groups={groups} set={set} settings={settings} update={update} regroup={!has('groups')} />
      case 'groups': return <GroupsSection groups={groups} settings={settings} update={update} windowId={tab?.windowId} />
      case 'actions': return tabLoaded && <QuickActions actions={layout.actions} settings={settings} tab={tab} />
      case 'link': return tabLoaded && <LinkSection settings={settings} tab={tab} />
      case 'assistants':
        return settings.bridge.enabled && (
          <>
            <div class="popup-actions"><BridgePill /></div>
            {tabLoaded && <SendSection settings={settings} tab={tab} />}
            <Recent />
          </>
        )
      case 'tidy': return tabLoaded && <TidySection settings={settings} tab={tab} />
      case 'sessions': return tabLoaded && <SessionsSection settings={settings} tab={tab} />
      case 'switches': return <SwitchesSection settings={settings} update={update} />
    }
  }

  return (
    <div class="popup">
      <div class="popup-top">
        <span class="brand-mark" aria-hidden="true">G</span>
        <b class="grow">Gambiarra</b>
        {settings.commandCenter.enabled && !has('search') && <button class="icon quiet" aria-label="Command center" title="Command center: search tools, tabs, bookmarks and history" onClick={() => void ask('commandCenter:open').finally(() => window.close())}><Icon name="search" size={18} /></button>}
        <button class="icon quiet" aria-label="Appearance" title="Appearance" onClick={() => open('#appearance')}><Icon name="palette" size={18} /></button>
        <button onClick={() => chrome.runtime.openOptionsPage()}><Icon name="sliders" size={16} /> Settings</button>
      </div>

      {shown.map(id => <Fragment key={id}>{section(id)}</Fragment>)}
      {!shown.length && <p class="muted">Nothing is chosen for this popup. <a href="#" onClick={e => (e.preventDefault(), open('#appearance?popup'))}>Choose what it shows</a>.</p>}

      <div class="popup-foot">
        <a href="#" onClick={e => (e.preventDefault(), open('#appearance?popup'))} title="Choose what this popup shows, and in which order">Customize</a>
        <a href="#" onClick={e => (e.preventDefault(), open('#welcome'))}>Tour</a>
        <a href="#" onClick={e => (e.preventDefault(), open('#assistants/activity'))}>Activity</a>
        <a href="#" onClick={e => (e.preventDefault(), open('#changelog'))} title="What's new">v{chrome.runtime.getManifest().version}</a>
        {settings.updateCheck.enabled && available && <a class="update-pill" href={available.download ?? available.url} target="_blank" rel="noreferrer" title={`Version ${available.version} is available: download it`}><Icon name="download" size={13} /> {available.version}</a>}
        <span class="grow" />
        <Shortcut command="open-settings" />
      </div>
    </div>
  )
}

render(<Popup />, document.getElementById('app')!)
