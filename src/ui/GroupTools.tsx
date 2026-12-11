/** Helpers for building groups: presets, suggestions from the tabs that are open right now, and a guide to patterns. */
import { useEffect, useState } from 'preact/hooks'
import { type GroupSuggestion, suggestGroups } from '../lib/group-suggest'
import { patternGuide } from '../lib/pattern-guide'
import { patternPresets } from '../lib/suggest'
import type { GroupConfiguration } from '../lib/types'
import { newGroup } from '../lib/groups'
import { colorHex } from './colors'
import { Icon } from './icons'
import { Section } from './kit'

type Set = (groups: GroupConfiguration[], options?: { immediate?: boolean }) => void

export function Presets({ groups, set, open = false, id = 'groups-presets' }: { groups: GroupConfiguration[]; set: Set; open?: boolean; id?: string }) {
  const has = (patterns: string[]) => groups.some(g => patterns.every(p => g.matchers.includes(p)))
  return (
    <Section id={id} title="Presets" description="Ready-made groups for common cases" defaultOpen={open}>
      <div class="presets">
        {patternPresets.map(p => (
          <div class="preset" key={p.id}>
            <div><b>{p.title}</b></div>
            <div class="muted">{p.description}</div>
            <button disabled={has(p.patterns)} onClick={() => set([...groups, newGroup(p.groupTitle, p.patterns, 'grey')], { immediate: true })}>
              {has(p.patterns) ? 'Added' : 'Add group'}
            </button>
          </div>
        ))}
      </div>
    </Section>
  )
}

/** Groups suggested from the tabs that are open right now (see src/lib/group-suggest.ts) */
export function OpenTabSuggestions({ groups, set }: { groups: GroupConfiguration[]; set: Set }) {
  const [suggestions, setSuggestions] = useState<GroupSuggestion[]>([])

  useEffect(() => {
    let stale = false
    void Promise.all([chrome.tabs.query({}), chrome.tabGroups.query({})]).then(([tabs, browserGroups]) => {
      if (stale) return
      const open = tabs.flatMap(t => (t.url ? [{ url: t.url, title: t.title, groupId: t.groupId >= 0 ? t.groupId : undefined }] : []))
      setSuggestions(suggestGroups(open, groups, browserGroups))
    })
    return () => void (stale = true)
  }, [groups])

  if (!suggestions.length) return null
  const create = (s: GroupSuggestion) => set([...groups, newGroup(s.title, s.patterns, s.color)], { immediate: true })
  return (
    <div class="card">
      <b>Suggested groups</b>
      <div class="muted">From the tabs you have open that no group catches yet: groups you made by hand, projects (a repository, a Jira project, a name in addresses and titles across sites), words several sites share, environments like staging, busy sections of a site, and sites with several tabs.</div>
      <div class="suggestions">
        {suggestions.map(s => (
          <div class="suggestion" key={s.id} style={{ '--g': colorHex[s.color] }}>
            <span class="gdot" aria-hidden="true" style={{ background: colorHex[s.color] }} />
            <div class="suggestion-text">
              <div><b>{s.title}</b> <span class="muted small">· {s.reason}</span></div>
              <div class="small">
                {s.patterns.map(p => <code key={p}>{p}</code>)}{' '}
                <details class="suggestion-tabs">
                  <summary class="muted">catches {s.urls.length} open {s.urls.length === 1 ? 'tab' : 'tabs'}</summary>
                  <ul>{s.titles.map((t, i) => <li key={s.urls[i]} title={s.urls[i]}>{t}</li>)}</ul>
                </details>
              </div>
            </div>
            <button onClick={() => create(s)}><Icon name="plus" size={14} /> Create</button>
          </div>
        ))}
      </div>
    </div>
  )
}

/** How patterns work, with examples the unit tests keep honest */
export function PatternGuide({ id = 'groups-pattern-guide' }: { id?: string }) {
  return (
    <Section id={id} title="How patterns work" description="What each kind of pattern catches. Try any address in the tester at the top." defaultOpen={false}>
      <table class="guide">
        <thead><tr><th>Pattern</th><th>What it catches</th></tr></thead>
        <tbody>
          {patternGuide.map(e => (
            <tr key={e.pattern}>
              <td><code>{e.pattern}</code></td>
              <td>
                {e.explanation}
                <div class="small"><span class="ok">✓</span> {e.matches.map(shortUrl).join(', ')}</div>
                <div class="small"><span class="err">✗</span> {e.misses.map(shortUrl).join(', ')}</div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p class="muted small">Groups are checked from first to last and the first match wins, so put narrow groups (one section of a site) above wide ones (the whole site). Several patterns in one group are alternatives: a tab joins when any of them matches.</p>
    </Section>
  )
}

const shortUrl = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '')
