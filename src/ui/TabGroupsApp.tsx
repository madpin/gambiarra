import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { type FeatureSettings, MAX_COLLAPSE_DELAY_SECONDS, MIN_COLLAPSE_DELAY_SECONDS, clampCollapseDelay } from '../core/settings'
import { newGroup } from '../lib/groups'
import { sortDirections, sortModes } from '../lib/group-sort'
import { compileGroups } from '../lib/match'
import { tabCountStyles } from '../lib/tab-count'
import { countMatches } from '../lib/tab-matches'
import type { GroupConfiguration } from '../lib/types'
import { Groups, type SetGroups, useOpenTabUrls } from './Groups'
import { Icon } from './icons'
import { Keys } from './Keys'
import { Choice, FeatureRow, Notice, PageHeader, Row, Section, Switch, Tabs } from './kit'
import { SessionList } from './Sessions'
import { DuplicatesNow, SaveWindowNow, StaleNow, useOpenTabs } from './Tidy'
import { MAX_STALE_DAYS, MIN_STALE_DAYS, clampStaleDays } from '../lib/stale'
import type { Toggle } from './toggles'
import type { Update } from './hooks'

function Behavior({ s, update, toggle, groups, set }: { s: FeatureSettings; update: Update; toggle: Toggle; groups: GroupConfiguration[]; set: SetGroups }) {
  const patchOptions = (id: string, p: Partial<GroupConfiguration['options']>) =>
    set(groups.map(g => (g.id === id ? { ...g, options: { ...g.options, ...p } } : g)), { immediate: true })
  return (
    <>
      <Section id="behavior-order" title="Order" description="Where groups and tabs sit in the tab strip.">
        <FeatureRow title="Groups before single tabs" description="Keeps every tab group in front of the ungrouped tabs, in each window. Pinned tabs stay where they are." enabled={s.groupsFirst.enabled} onToggle={toggle('groupsFirst')} />
        <FeatureRow title="Sort tabs in groups" description="Applies the sort order you choose for each group." enabled={s.tabSort.enabled} onToggle={toggle('tabSort')}>
          {!groups.length && <Row title="No groups yet" description="Create some in the Groups section." />}
          {groups.map(g => (
            <Row key={g.id} title={g.title || '(unnamed)'} description={g.options.sort === 'none' ? 'Left as it is' : `Sorted by ${g.options.sort}, ${g.options.sortDirection === 'asc' ? 'ascending' : 'descending'}`}>
              <div class="row">
                <select aria-label={`Sort ${g.title}`} value={g.options.sort} onChange={e => patchOptions(g.id, { sort: e.currentTarget.value as never })}>
                  {sortModes.map(m => <option value={m}>{m === 'none' ? 'Do not sort' : m}</option>)}
                </select>
                {g.options.sort !== 'none' && (
                  <select aria-label={`Direction ${g.title}`} value={g.options.sortDirection} onChange={e => patchOptions(g.id, { sortDirection: e.currentTarget.value as never })}>
                    {sortDirections.map(d => <option value={d}>{d === 'asc' ? 'ascending' : 'descending'}</option>)}
                  </select>
                )}
              </div>
            </Row>
          ))}
        </FeatureRow>
        <FeatureRow title="Tab count" description="Shows how many tabs a group holds in its title. Only for groups defined here; switching it off removes the numbers." enabled={s.tabCount.enabled} onToggle={toggle('tabCount')}>
          <Row title="Style" description="How the number is written next to the group name">
            <Choice label="Tab count style" value={s.tabCount.style} onChange={style => update('tabCount', { style })} options={tabCountStyles.map(style => ({ value: style, label: { parentheses: 'News (3)', brackets: 'News [3]', dot: 'News · 3' }[style] }))} />
          </Row>
        </FeatureRow>
      </Section>

      <Section id="behavior-folding" title="Folding" description="Keeps the tab strip short by folding away groups you are not using. The group with the active tab is never folded.">
        <FeatureRow title="Collapse groups" description="Folds groups you are not using." enabled={s.collapse.enabled} onToggle={toggle('collapse')}>
          <Row title="After a while without use" description={s.collapse.afterDelay ? `A group folds after it was unused for ${s.collapse.delaySeconds} seconds.` : 'Groups are never folded because of time.'}>
            <div class="row">
              {s.collapse.afterDelay && (
                <label class="check">
                  <input type="number" aria-label="Seconds until a group folds" style="width:6.5em" min={MIN_COLLAPSE_DELAY_SECONDS} max={MAX_COLLAPSE_DELAY_SECONDS} value={s.collapse.delaySeconds} onChange={e => update('collapse', { delaySeconds: clampCollapseDelay(e.currentTarget.value) })} />
                  seconds
                </label>
              )}
              <Switch label="Collapse after a delay" checked={s.collapse.afterDelay} onChange={afterDelay => update('collapse', { afterDelay })} />
            </div>
          </Row>
          <Row title="When opening a new tab" description="Folds the other groups."><Switch label="Collapse the others when opening a new tab" checked={s.collapse.onNewTab} onChange={onNewTab => update('collapse', { onNewTab })} /></Row>
          <Row title="When closing a tab" description="Folds the other groups."><Switch label="Collapse the others when closing a tab" checked={s.collapse.onTabClose} onChange={onTabClose => update('collapse', { onTabClose })} /></Row>
          <Row title="Keep only the current group open" description="Switching to another group folds the one you left."><Switch label="Keep only the current group open" checked={s.collapse.othersOnSwitch} onChange={othersOnSwitch => update('collapse', { othersOnSwitch })} /></Row>
        </FeatureRow>
      </Section>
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

export function TabGroupsApp({ settings: s, update, toggle, tab, groups, set }: { settings: FeatureSettings; update: Update; toggle: Toggle; tab: string; groups: GroupConfiguration[]; set: SetGroups }) {
  const urls = useOpenTabUrls()
  const [search, setSearch] = useState('')
  const searchBox = useRef<HTMLInputElement>(null)
  const stats = useMemo(() => ({ patterns: groups.reduce((n, g) => n + g.matchers.length, 0), matched: countMatches(compileGroups(groups), urls).matched }), [groups, urls])
  const current = tab === 'behavior' || tab === 'sessions' || tab === 'tidy' ? tab : 'groups'

  // "/" or ⌘K searches, like in Auto-Group Tabs
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const typing = /input|textarea|select/i.test((e.target as HTMLElement)?.tagName ?? '')
      if ((e.key === '/' && !typing) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) {
        e.preventDefault()
        searchBox.current?.focus()
      }
    }
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [])

  return (
    <>
      <PageHeader
        icon="layers"
        title="Tab groups"
        summary={`${groups.length} ${groups.length === 1 ? 'group' : 'groups'} · ${stats.patterns} ${stats.patterns === 1 ? 'pattern' : 'patterns'} · ${stats.matched} open ${stats.matched === 1 ? 'tab' : 'tabs'} matched`}
        actions={
          current === 'groups' && (
            <>
              <label class="searchbox">
                <Icon name="search" size={18} />
                <input ref={searchBox} type="search" aria-label="Search groups and patterns" placeholder="Search groups and patterns" value={search} onInput={e => setSearch(e.currentTarget.value)} />
                <Keys combo="Command+K" />
              </label>
              <button class="primary" onClick={() => set([...groups, newGroup()], { immediate: true })}><Icon name="plus" size={18} /> Add group</button>
            </>
          )
        }
      />
      <Tabs base="groups" current={current} items={[{ id: 'groups', label: 'Groups', badge: groups.length || undefined }, { id: 'behavior', label: 'Behavior' }, { id: 'sessions', label: 'Sessions' }, { id: 'tidy', label: 'Tidy up' }]} />
      {current === 'groups' ? (
        <>
          <Section>
            <FeatureRow title="Auto-group tabs" description="Puts tabs into the groups below as they open and navigate. Off: the groups are saved but nothing moves." enabled={s.autoGroup.enabled} onToggle={toggle('autoGroup')} />
          </Section>
          <Groups groups={groups} set={set} enabled={s.autoGroup.enabled} search={search} />
        </>
      ) : current === 'behavior' ? (
        <Behavior s={s} update={update} toggle={toggle} groups={groups} set={set} />
      ) : current === 'sessions' ? (
        <SessionsPage s={s} toggle={toggle} />
      ) : (
        <TidyPage s={s} update={update} toggle={toggle} />
      )}
    </>
  )
}
