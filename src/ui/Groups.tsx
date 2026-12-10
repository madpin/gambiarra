import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { colors } from '../lib/colors'
import { newGroup } from '../lib/groups'
import { sortDirections, sortModes } from '../lib/group-sort'
import { compileGroups, findMatch, getPatternKind, isValidPattern, splitPatterns } from '../lib/match'
import { type PatternHint, patternHint } from '../lib/pattern-guide'
import { type TabMatches, countMatches, patternKey } from '../lib/tab-matches'
import type { GroupConfiguration, GroupColor } from '../lib/types'
import { colorHex, colorOn } from './colors'
import { OpenTabSuggestions, PatternGuide, Presets } from './GroupTools'
import { Icon } from './icons'

export type SetGroups = (groups: GroupConfiguration[], options?: { immediate?: boolean }) => void

const kindIcon = { host: 'globe', wildcard: 'asterisk', regex: 'regex', scheme: 'scheme' } as const
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** The URLs of all open tabs, kept fresh while this page is open */
export function useOpenTabUrls() {
  const [urls, setUrls] = useState<string[]>([])
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => chrome.tabs.query({}).then(tabs => setUrls(tabs.flatMap(t => (t.url ? [t.url] : []))))
    const later = () => (clearTimeout(timer), (timer = setTimeout(refresh, 400)))
    refresh()
    const events = [chrome.tabs.onCreated, chrome.tabs.onRemoved, chrome.tabs.onUpdated]
    events.forEach(e => e.addListener(later as never))
    return () => events.forEach(e => e.removeListener(later as never))
  }, [])
  return urls
}

function PatternPills({ group, matches, onChange }: { group: GroupConfiguration; matches: TabMatches; onChange: (patterns: string[]) => void }) {
  const [text, setText] = useState('')
  const invalid = text.trim() && splitInput(text).some(p => !isValidPattern(p))
  const add = () => {
    const incoming = splitInput(text).filter(isValidPattern)
    if (!incoming.length || invalid) return
    onChange([...new Set([...group.matchers, ...incoming])])
    setText('')
  }
  return (
    <div>
      <div class="pills">
        {group.matchers.map(p => {
          const n = matches.byPattern.get(patternKey(group.id, p)) ?? 0
          return (
            <span class="pill" key={p} title={`${getPatternKind(p)} pattern`}>
              <span class="pill-icon"><Icon name={kindIcon[getPatternKind(p)]} size={14} /></span>
              <code>{p}</code>
              {n > 0 && <span class="pill-count" title={`${plural(n, 'open tab')} caught by this pattern`}>{n}</span>}
              <button class="pill-x" aria-label={`Remove ${p}`} onClick={() => onChange(group.matchers.filter(x => x !== p))}>✕</button>
            </span>
          )
        })}
      </div>
      <div class={`add-pattern ${invalid ? 'bad' : ''}`}>
        <Icon name="plus" size={16} />
        <input
          type="text"
          aria-label="Add pattern"
          placeholder="Add pattern: example.com, *.example.com, 192.168.*, /regex/"
          value={text}
          onInput={e => setText(e.currentTarget.value)}
          onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), add())}
          onBlur={add}
        />
      </div>
      {invalid && <div class="err small">Not a valid pattern: {splitInput(text).filter(p => !isValidPattern(p)).join(', ')}</div>}
      <PatternHintNotice typed={invalid ? '' : text} matchers={group.matchers} onUse={alt => (text.trim() ? setText(alt) : onChange([...group.matchers, alt]))} />
    </div>
  )
}

/**
 * Explains a pattern that probably does not do what its author thinks (like *eve*, which only looks
 * at site names): the one being typed, or else the first one in the group, until an alternative is added
 */
function PatternHintNotice({ typed, matchers, onUse }: { typed: string; matchers: string[]; onUse: (pattern: string) => void }) {
  const typedOne = splitInput(typed)
  const candidates = typedOne.length ? (typedOne.length === 1 ? typedOne : []) : matchers
  let found: { pattern: string; hint: PatternHint } | undefined
  for (const pattern of candidates) {
    const hint = patternHint(pattern)
    if (hint && !hint.alternatives.some(a => matchers.includes(a))) {
      found = { pattern, hint }
      break
    }
  }
  if (!found) return null
  const typing = typedOne.length > 0
  return (
    <div class="notice small pattern-hint" role="status">
      <div><code>{found.pattern}</code>: {found.hint.message}</div>
      <div class="chips">
        {found.hint.alternatives.map(alt => (
          // mousedown would blur the input and add what is typed before the click lands
          <button key={alt} class="chip-button" onMouseDown={e => e.preventDefault()} onClick={() => onUse(alt)}>
            {typing ? 'Use' : 'Add'} <code>{alt}</code>
          </button>
        ))}
      </div>
    </div>
  )
}

/** Unfold the pattern guide at the bottom of the page and bring it into view */
function openPatternGuide() {
  const toggle = document.querySelector<HTMLButtonElement>('[aria-controls="gambiarra:section:groups-pattern-guide-body"]')
  if (toggle?.getAttribute('aria-expanded') === 'false') toggle.click()
  toggle?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

/** Regular expressions may contain commas and spaces: only split the rest */
const splitInput = (value: string) => value.split('\n').flatMap(l => (l.trim().startsWith('/') ? [l.trim()] : splitPatterns(l)))

function Swatches({ value, onPick }: { value: GroupColor; onPick: (c: GroupColor) => void }) {
  return (
    <div class="swatches" role="group" aria-label="Color">
      {colors.map(c => (
        <button key={c} class={`swatch ${c === value ? 'on' : ''}`} style={{ background: colorHex[c] }} aria-label={c} aria-pressed={c === value} title={c} onClick={() => onPick(c)} />
      ))}
    </div>
  )
}

function Chip({ on, onClick, title, children }: { on: boolean; onClick: () => void; title: string; children: string }) {
  return (
    <button class={`toggle-chip ${on ? 'on' : ''}`} aria-pressed={on} title={title} onClick={onClick}>
      {children}
    </button>
  )
}

function GroupCard({ group, index, count, matches, forceOpen, onChange, onMove, onDelete, onDragStart, onDrop }: {
  group: GroupConfiguration; index: number; count: number; matches: TabMatches; forceOpen: boolean
  onChange: (g: GroupConfiguration) => void; onMove: (d: -1 | 1) => void; onDelete: () => void
  onDragStart: () => void; onDrop: () => void
}) {
  const o = group.options
  const [folded, setFolded] = useState(true)
  // A search that hit a pattern must show it, whatever the card was last set to
  const open = !folded || forceOpen
  const [picking, setPicking] = useState(false)
  const setOpt = (p: Partial<typeof o>) => onChange({ ...group, options: { ...o, ...p } })
  const tabs = matches.byGroup.get(group.id) ?? 0
  return (
    <article class={`gcard ${open ? '' : 'folded'}`} style={{ '--g': colorHex[group.color], '--g-on': colorOn[group.color] }} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); onDrop() }}>
      <div class="gcard-head">
        <span class="grip" draggable aria-label="Drag to reorder" title="Drag to reorder: groups are checked top to bottom" onDragStart={onDragStart}><Icon name="grip" size={18} /></span>
        <span class="gindex" title="Priority: the first matching group wins">{index + 1}</span>
        <button class="gdot" aria-label="Change color" aria-expanded={picking} style={{ background: colorHex[group.color] }} onClick={() => setPicking(!picking)} />
        <input type="text" class="gtitle" aria-label="Group name" value={group.title} placeholder="Group name" onInput={e => onChange({ ...group, title: e.currentTarget.value })} />
        <span class="gpatterns" title={`${plural(group.matchers.length, 'pattern')} in this group`}><Icon name="asterisk" size={14} /> {group.matchers.length}</span>
        <span class={`gcount ${tabs ? '' : 'zero'}`} title={`${plural(tabs, 'open tab')} in this group`}><Icon name="tabs" size={14} /> {tabs}</span>
        <button class="icon quiet" aria-label={open ? 'Fold' : 'Unfold'} aria-expanded={open} onClick={() => setFolded(open)}><Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} /></button>
        <details class="menu">
          <summary aria-label="More"><Icon name="more" size={18} /></summary>
          <div class="menu-items">
            <button disabled={index === 0} onClick={() => onMove(-1)}>Move up</button>
            <button disabled={index === count - 1} onClick={() => onMove(1)}>Move down</button>
            <button class="danger" onClick={onDelete}>Delete group</button>
          </div>
        </details>
      </div>
      {picking && <Swatches value={group.color} onPick={c => (onChange({ ...group, color: c }), setPicking(false))} />}
      {open && (
        <div class="gcard-body">
          <PatternPills group={group} matches={matches} onChange={matchers => onChange({ ...group, matchers })} />
          <div class="chips-row">
            <Chip on={o.strict} onClick={() => setOpt({ strict: !o.strict })} title="Strict: remove tabs that no longer match">Strict</Chip>
            <Chip on={o.merge} onClick={() => setOpt({ merge: !o.merge })} title="Merge: keep a single instance of the group across windows">Merge</Chip>
            <Chip on={o.dedicatedWindow} onClick={() => setOpt({ dedicatedWindow: !o.dedicatedWindow })} title="Own window: keep this group in a window of its own">Own window</Chip>
          </div>
          <div class="sort-row">
            <span class="muted small">Sort tabs</span>
            <select aria-label="Sort tabs by" value={o.sort} onChange={e => setOpt({ sort: e.currentTarget.value as never })}>
              {sortModes.map(m => <option value={m}>{m === 'none' ? 'Do not sort' : `Sort by ${m}`}</option>)}
            </select>
            {o.sort !== 'none' && (
              <select aria-label="Direction" value={o.sortDirection} onChange={e => setOpt({ sortDirection: e.currentTarget.value as never })}>
                {sortDirections.map(d => <option value={d}>{d === 'asc' ? 'ascending' : 'descending'}</option>)}
              </select>
            )}
            {o.sort === 'regex' && <input type="text" class="grow" placeholder="regular expression on the URL" value={o.sortRegex} onInput={e => setOpt({ sortRegex: e.currentTarget.value })} />}
          </div>
          {o.sort !== 'none' && <div class="muted small">Applied when “Sort tabs in groups” is on (Tab groups, Behavior).</div>}
        </div>
      )}
    </article>
  )
}

export function Groups({ groups, set, enabled, search = '' }: { groups: GroupConfiguration[]; set: SetGroups; enabled: boolean; search?: string }) {
  const urls = useOpenTabUrls()
  const [probe, setProbe] = useState('')
  const dragFrom = useRef<number>()

  const compiled = useMemo(() => compileGroups(groups), [groups])
  const matches = useMemo(() => countMatches(compiled, urls), [compiled, urls])
  const match = probe.trim() ? findMatch(compiled, probe.trim()) : undefined

  const patch = (id: string, g: GroupConfiguration) => set(groups.map(x => (x.id === id ? g : x)))
  const move = (i: number, d: -1 | 1) => {
    const next = [...groups]
    ;[next[i], next[i + d]] = [next[i + d], next[i]]
    set(next, { immediate: true })
  }
  const reorder = (to: number) => {
    const from = dragFrom.current
    dragFrom.current = undefined
    if (from === undefined || from === to) return
    const next = [...groups]
    next.splice(to, 0, next.splice(from, 1)[0])
    set(next, { immediate: true })
  }
  const q = search.trim().toLowerCase()
  const shown = groups.map((g, i) => ({ g, i })).filter(({ g }) => !q || g.title.toLowerCase().includes(q) || g.matchers.some(m => m.toLowerCase().includes(q)))

  return (
    <>
      <div class="tester" role="search">
        <Icon name="flask" size={18} />
        <input type="text" aria-label="Test a URL" placeholder="https://github.com/madpin/gambiarra" value={probe} onInput={e => setProbe(e.currentTarget.value)} />
        {probe.trim() && (
          <span class="tester-result">
            {match ? <>→ <b class="tester-group" style={{ '--g': colorHex[match.group.color], '--g-on': colorOn[match.group.color] }}>{match.group.title || '(unnamed)'}</b> via <code>{match.pattern}</code></> : <span class="muted">No group matches</span>}
          </span>
        )}
      </div>
      {!enabled && <p class="notice warn">Auto-group is off, so these groups are not applied to your tabs yet.</p>}
      <p class="muted small">Groups are checked from first to last, the first match wins. Drag the handle to change the priority. New to patterns? See <button type="button" class="text-button" onClick={openPatternGuide}>How patterns work</button> below.</p>

      {!groups.length && (
        <div class="card empty">
          <b>No groups yet.</b>
          <div class="muted">A group is a color and a list of sites. Add one, use a preset below, or bring yours over from Auto-Group Tabs in Import &amp; export.</div>
          <div class="row"><button class="primary" onClick={() => set([newGroup()], { immediate: true })}>Add group</button><a class="button" href="#import">Import…</a></div>
        </div>
      )}
      <div class="gcards">
        {shown.map(({ g, i }) => (
          <GroupCard key={g.id} group={g} index={i} count={groups.length} matches={matches} forceOpen={!!q} onChange={x => patch(g.id, x)} onMove={d => move(i, d)} onDragStart={() => (dragFrom.current = i)} onDrop={() => reorder(i)} onDelete={() => set(groups.filter(x => x.id !== g.id), { immediate: true })} />
        ))}
      </div>
      {q && !shown.length && <p class="muted">No group or pattern matches “{search}”.</p>}

      <OpenTabSuggestions groups={groups} set={set} />
      <Presets groups={groups} set={set} />
      <PatternGuide />
    </>
  )
}
