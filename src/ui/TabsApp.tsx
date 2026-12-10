/**
 * Tabs: keeping their number down (duplicates, unused tabs), saving windows as sessions, and rules for what happens
 * to a site's pages as they open (pin, mute, own window, close the launcher pages).
 */
import { useEffect, useState } from 'preact/hooks'
import type { CloseRule, FeatureSettings } from '../core/settings'
import { normalizeHosts } from '../lib/closing'
import { MAX_STALE_DAYS, MIN_STALE_DAYS, clampStaleDays } from '../lib/stale'
import { type TabRule, describeTabRule, newTabRule } from '../lib/tab-rules'
import type { Update } from './hooks'
import { Check, FeatureRow, Notice, PageHeader, Row, Section, Switch, Tabs } from './kit'
import { ask } from './messages'
import { SessionList } from './Sessions'
import { DuplicatesNow, SaveWindowNow, StaleNow, useOpenTabs } from './Tidy'
import type { Toggle } from './toggles'

const regexValid = (pattern: string) => {
  try {
    new RegExp(pattern)
    return true
  } catch {
    return false
  }
}

function TabRules({ rules, onChange }: { rules: TabRule[]; onChange: (rules: TabRule[]) => void }) {
  const patch = (id: string, p: Partial<TabRule>) => onChange(rules.map(r => (r.id === id ? { ...r, ...p } : r)))
  const [status, setStatus] = useState<{ text: string; error?: boolean }>()
  const applyNow = async () => {
    try {
      const { changed } = await ask<{ changed: number }>('tabRules:applyNow')
      setStatus({ text: changed ? `Changed ${changed} ${changed === 1 ? 'tab' : 'tabs'}.` : 'Every open tab already follows the rules.' })
    } catch (error) {
      setStatus({ text: String((error as Error).message ?? error), error: true })
    }
  }
  return (
    <>
      {rules.map(rule => (
        <div class="card" key={rule.id}>
          <div class="row wrap">
            <Switch checked={rule.enabled} onChange={enabled => patch(rule.id, { enabled })} label={`Rule ${rule.name}`} />
            <input class="grow" type="text" aria-label="Rule name" value={rule.name} onInput={e => patch(rule.id, { name: e.currentTarget.value })} />
            <button class="icon danger" title="Delete rule" aria-label="Delete rule" onClick={() => onChange(rules.filter(r => r.id !== rule.id))}>✕</button>
          </div>
          <div class="sub" style="margin-left:0">
            <label>
              Sites (comma separated, subdomains included)
              <input type="text" aria-label="Sites" value={rule.hosts.join(', ')} onChange={e => {
                const hosts = normalizeHosts(e.currentTarget.value)
                if (hosts.length) patch(rule.id, { hosts })
              }} />
            </label>
            <label>
              Only when the path matches (regular expression, optional; an invalid one matches nothing)
              <input type="text" class={regexValid(rule.pathRegex) ? '' : 'bad'} defaultValue={rule.pathRegex} onChange={e => patch(rule.id, { pathRegex: e.currentTarget.value })} />
            </label>
            <div class="row wrap">
              <Check label="Pin it" checked={rule.pin} onChange={pin => patch(rule.id, { pin })} />
              <Check label="Mute it" checked={rule.mute} onChange={mute => patch(rule.id, { mute })} />
              <Check label="Move it to a window of its own" checked={rule.ownWindow} onChange={ownWindow => patch(rule.id, { ownWindow })} />
            </div>
            <span class="muted small">When a page of {rule.hosts.join(', ')} opens: {describeTabRule(rule)}.</span>
          </div>
        </div>
      ))}
      <div class="row wrap">
        <button onClick={() => onChange([...rules, newTabRule()])}>Add rule</button>
        <button disabled={!rules.length} onClick={applyNow} title="Rules apply to pages that open from now on. This applies them to the tabs that are open too.">Apply to open tabs now</button>
        {status && <span class={`small ${status.error ? 'err' : 'muted'}`} role="status">{status.text}</span>}
      </div>
    </>
  )
}

function CloseRules({ rules, onChange }: { rules: CloseRule[]; onChange: (rules: CloseRule[]) => void }) {
  const patch = (id: string, p: Partial<CloseRule>) => onChange(rules.map(r => (r.id === id ? { ...r, ...p } : r)))
  return (
    <>
      {rules.map(rule => {
        let regexOk = true
        try {
          new RegExp(rule.pathRegex)
        } catch {
          regexOk = false
        }
        return (
          <div class="card" key={rule.id}>
            <div class="row wrap">
              <Switch checked={rule.enabled} onChange={enabled => patch(rule.id, { enabled })} label={`Rule ${rule.name}`} />
              <input class="grow" type="text" aria-label="Rule name" value={rule.name} onInput={e => patch(rule.id, { name: e.currentTarget.value })} />
              <button class="icon danger" title="Delete rule" aria-label="Delete rule" onClick={() => onChange(rules.filter(r => r.id !== rule.id))}>
                ✕
              </button>
            </div>
            <div class="sub" style="margin-left:0">
              <label>
                Sites (comma separated, subdomains included)
                <input type="text" value={rule.hosts.join(', ')} onChange={e => {
                  const hosts = e.currentTarget.value.split(/[\s,]+/).map(h => h.trim().toLowerCase().replace(/^\*?\./, '')).filter(Boolean)
                  if (hosts.length) patch(rule.id, { hosts })
                }} />
              </label>
              <label>
                Only when the path matches (regular expression, optional; an invalid one matches nothing)
                <input type="text" class={regexOk ? '' : 'bad'} defaultValue={rule.pathRegex} onChange={e => patch(rule.id, { pathRegex: e.currentTarget.value })} />
              </label>
              <label class="check">
                Close after
                <input type="number" min="0" max="3600" style="width:5em" value={rule.delaySeconds}
                  onChange={e => patch(rule.id, { delaySeconds: Math.min(3600, Math.max(0, Number(e.currentTarget.value) || 0)) })} />
                seconds
              </label>
            </div>
          </div>
        )
      })}
      <div>
        <button onClick={() => onChange([...rules, { id: crypto.randomUUID(), name: 'New rule', enabled: true, hosts: ['example.com'], pathRegex: '', delaySeconds: 10 }])}>
          Add rule
        </button>
      </div>
    </>
  )
}

function useCurrentWindow() {
  const [id, setId] = useState<number>()
  useEffect(() => void chrome.windows.getCurrent().then(w => setId(w.id), () => {}), [])
  return id
}

function SessionsPage({ s, toggle }: { s: FeatureSettings; toggle: Toggle }) {
  const windowId = useCurrentWindow()
  return (
    <>
      <Section id="sessions-save" title="Sessions" description="Save a window under a name and open it again later: the tabs, in order, with their groups. Kept on this computer.">
        <FeatureRow title="Sessions" description="Adds “Save this window” to the popup and here. Nothing runs in the background." enabled={s.sessions.enabled} onToggle={toggle('sessions')}>
          <div class="setting stacked"><SaveWindowNow windowId={windowId} /></div>
        </FeatureRow>
      </Section>
      {!s.sessions.enabled && <Notice>Opening, renaming and deleting sessions works while Sessions is switched on. Anything saved before stays where it is.</Notice>}
      <SessionList windowId={windowId} />
    </>
  )
}

function TidyPage({ s, update, toggle }: { s: FeatureSettings; update: Update; toggle: Toggle }) {
  const { tabs, refresh } = useOpenTabs()
  const windowId = useCurrentWindow()
  return (
    <Section id="tidy" title="Tidy up" description="Keep the number of open tabs down. Both only look at your tabs when you ask, or (for unused tabs, if you choose) once a day.">
      <FeatureRow title="Duplicate tabs" description="Finds tabs that show the same page, ignoring tracking parameters, and closes the extras when you press the button. The tab you are on, a pinned one or the one used last stays; pinned tabs and tabs playing sound are never closed." enabled={s.duplicates.enabled} onToggle={toggle('duplicates')}>
        <Row title="Treat #sections of a page as the same page" description="Off is safer: web apps like mail use the part after # for different screens."><Switch label="Ignore the part after #" checked={s.duplicates.ignoreHash} onChange={ignoreHash => update('duplicates', { ignoreHash })} /></Row>
        <Row title="Compare tabs of every window" description="Off: only tabs that share a window."><Switch label="Compare tabs of every window" checked={s.duplicates.allWindows} onChange={allWindows => update('duplicates', { allWindows })} /></Row>
        <div class="setting stacked"><DuplicatesNow settings={s.duplicates} windowId={windowId} tabs={tabs} refresh={refresh} /></div>
      </FeatureRow>
      <FeatureRow title="Unused tabs" description="Saves tabs you have not looked at for a while to a session and closes them, so nothing is lost: you can open the session again. The tab you are on, pinned tabs and tabs playing sound are never touched." enabled={s.staleTabs.enabled} onToggle={toggle('staleTabs')}>
        <Row title="Unused for" description="Days since the tab was last looked at">
          <label class="check"><input type="number" aria-label="Days unused" style="width:5.5em" min={MIN_STALE_DAYS} max={MAX_STALE_DAYS} value={s.staleTabs.days} onChange={e => update('staleTabs', { days: clampStaleDays(e.currentTarget.value) })} /> days</label>
        </Row>
        <Row title="Leave tab groups alone" description="Tabs in a group were put there on purpose."><Switch label="Leave tab groups alone" checked={s.staleTabs.skipGrouped} onChange={skipGrouped => update('staleTabs', { skipGrouped })} /></Row>
        <Row title="Put them away by itself, once a day" description="Off: the popup lists them and you press the button. On: a daily alarm does it, and the session says what was closed. Assistants cannot switch this on."><Switch label="Put unused tabs away automatically" checked={s.staleTabs.autoClose} onChange={autoClose => update('staleTabs', { autoClose })} /></Row>
        <div class="setting stacked"><StaleNow settings={s.staleTabs} tabs={tabs} refresh={refresh} /></div>
      </FeatureRow>
    </Section>
  )
}

function RulesPage({ s, update, toggle }: { s: FeatureSettings; update: Update; toggle: Toggle }) {
  return (
    <Section id="tabs-rules" title="Rules" description="What happens to a site's pages by themselves, as they open. Each acts only on the sites you list.">
      <FeatureRow title="Tab rules" description="When a page of a site opens: pin it, mute it, or move it to a window of its own. Each rule acts once per tab, so a tab you unpin stays unpinned. Only pages that open from now on, unless you press “Apply to open tabs now”. If auto-group also sends the site to its own window, the two will disagree: use one of them." enabled={s.tabRules.enabled} onToggle={toggle('tabRules')}>
        <TabRules rules={s.tabRules.rules} onChange={rules => update('tabRules', { rules })} />
      </FeatureRow>
      <FeatureRow title="Auto-close pages" description="Closes pages that have done their job, like the “Launching Zoom…” tab, after a delay you choose." enabled={s.autoClose.enabled} onToggle={toggle('autoClose')}>
        <CloseRules rules={s.autoClose.rules} onChange={rules => update('autoClose', { rules })} />
      </FeatureRow>
    </Section>
  )
}

export const tabsTabs = ['tidy', 'sessions', 'rules'] as const

export function TabsApp({ settings: s, update, toggle, tab }: { settings: FeatureSettings; update: Update; toggle: Toggle; tab: string }) {
  const current = (tabsTabs as readonly string[]).includes(tab) ? tab : 'tidy'
  return (
    <>
      <PageHeader icon="tabs" title="Tabs" summary="Fewer open tabs, windows saved for later, and rules for what a site's pages do when they open." />
      <Tabs base="tabs" current={current} items={[{ id: 'tidy', label: 'Tidy up' }, { id: 'sessions', label: 'Sessions' }, { id: 'rules', label: 'Rules' }]} />
      {current === 'tidy' ? <TidyPage s={s} update={update} toggle={toggle} /> : current === 'sessions' ? <SessionsPage s={s} toggle={toggle} /> : <RulesPage s={s} update={update} toggle={toggle} />}
    </>
  )
}
