/** Helpers for building groups: presets, and suggestions from the tabs that are open right now. */
import { useEffect, useState } from 'preact/hooks'
import { compileGroups, findMatch } from '../lib/match'
import { patternPresets, registrableDomain, suggestGroupTitle, suggestPatterns } from '../lib/suggest'
import type { GroupConfiguration } from '../lib/types'
import { newGroup } from '../lib/groups'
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

type Candidate = { domain: string; count: number; sample: string }

/** The sites of open tabs that no group matches yet, busiest first */
export function OpenTabSuggestions({ groups, set }: { groups: GroupConfiguration[]; set: Set }) {
  const [candidates, setCandidates] = useState<Candidate[]>([])
  const [loaded, setLoaded] = useState(false)

  const scan = async () => {
    const tabs = await chrome.tabs.query({})
    const compiled = compileGroups(groups)
    const byDomain = new Map<string, Candidate>()
    for (const tab of tabs) {
      if (!tab.url || !/^https?:/.test(tab.url) || findMatch(compiled, tab.url)) continue
      const domain = registrableDomain(new URL(tab.url).hostname.replace(/^www\./, ''))
      const entry = byDomain.get(domain) ?? { domain, count: 0, sample: tab.url }
      entry.count++
      byDomain.set(domain, entry)
    }
    setCandidates([...byDomain.values()].sort((a, b) => b.count - a.count).slice(0, 8))
    setLoaded(true)
  }
  useEffect(() => void scan(), [groups.length])

  if (!loaded || !candidates.length) return null
  return (
    <div class="card">
      <b>Open tabs without a group</b>
      <div class="muted">Sites you have open that no group catches. One click makes a group for the whole site.</div>
      <div class="chips">
        {candidates.map(c => {
          const pattern = suggestPatterns(c.sample).find(s => s.id === 'domain' || s.id === 'subdomains' || s.id === 'site')?.patterns ?? [c.domain]
          return (
            <button class="chip-button" key={c.domain} title={`Create “${suggestGroupTitle(c.sample)}” for ${pattern.join(', ')}`} onClick={() => set([...groups, newGroup(suggestGroupTitle(c.sample) || c.domain, pattern)], { immediate: true })}>
              <Icon name="plus" size={14} /> {c.domain} <span class="muted">{c.count} {c.count === 1 ? 'tab' : 'tabs'}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
