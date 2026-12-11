import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { type FeatureSettings, MAX_COLLAPSE_DELAY_SECONDS, MIN_COLLAPSE_DELAY_SECONDS, clampCollapseDelay } from '../core/settings'
import { newGroup } from '../lib/groups'
import { sortDirections, sortModes } from '../lib/group-sort'
import { compileGroups } from '../lib/match'
import { tabCountStyles } from '../lib/tab-count'
import { countMatches } from '../lib/tab-matches'
import type { GroupConfiguration } from '../lib/types'
import { Groups, type SetGroups, useOpenTabUrls } from './Groups'
import { GroupSharePage } from './GroupShare'
import { Icon } from './icons'
import { Keys } from './Keys'
import { Choice, FeatureRow, PageHeader, Row, Section, Switch, Tabs } from './kit'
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

export function TabGroupsApp({ settings: s, update, toggle, tab, groups, set }: { settings: FeatureSettings; update: Update; toggle: Toggle; tab: string; groups: GroupConfiguration[]; set: SetGroups }) {
  const urls = useOpenTabUrls()
  const [search, setSearch] = useState('')
  const searchBox = useRef<HTMLInputElement>(null)
  const stats = useMemo(() => ({ patterns: groups.reduce((n, g) => n + g.matchers.length, 0), matched: countMatches(compileGroups(groups), urls).matched }), [groups, urls])
  const current = tab === 'behavior' || tab === 'share' ? tab : 'groups'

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
      <Tabs base="groups" current={current} items={[{ id: 'groups', label: 'Groups', badge: groups.length || undefined }, { id: 'behavior', label: 'Behavior' }, { id: 'share', label: 'Share' }]} />
      {current === 'groups' ? (
        <>
          <Section>
            <FeatureRow title="Auto-group tabs" description="Puts tabs into the groups below as they open and navigate. Off: the groups are saved but nothing moves." enabled={s.autoGroup.enabled} onToggle={toggle('autoGroup')} />
          </Section>
          <Groups groups={groups} set={set} enabled={s.autoGroup.enabled} search={search} />
        </>
      ) : current === 'share' ? (
        <GroupSharePage s={s} toggle={toggle} />
      ) : (
        <Behavior s={s} update={update} toggle={toggle} groups={groups} set={set} />
      )}
    </>
  )
}
